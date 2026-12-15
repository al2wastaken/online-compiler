import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CodeRunner } from '../../src/runner/code-runner';
import { emptyResult } from '../../src/runner/types';
import { parts, startFakeGemini, usage, type FakeGemini, type FakeScript } from '../ai/fake-gemini';
import { delta, groqUsage, startFakeOpenAi, type FakeOpenAi, type FakeOpenAiScript } from '../ai/fake-openai';
import { Browser, createTestApp, registerVerified, type TestApp } from './helpers';

// Groq ve Cloudflare Workers AI (OpenAI uyumlu) modelleriyle tur ve Groq'tan Gemini'ye yedek geçiş.

let t: TestApp;
let gemini: FakeGemini;
let groq: FakeOpenAi;
let geminiScript: FakeScript = () => ({ status: 500 });
let groqScript: FakeOpenAiScript = () => ({ status: 500 });
let ayse: Browser;

const runner = {
  async run() {
    return { ...emptyResult(), exitCode: 0, stdout: 'tamam\n', durationMs: 30 };
  },
} as unknown as CodeRunner;

const MAIN = 'print("merhaba")\n';
const files = [{ name: 'main.py', content: MAIN }];
const GROQ_MODEL = 'groq:openai/gpt-oss-120b';
const CF_MODEL = 'cloudflare:@cf/qwen/qwen3.8-27b';

beforeAll(async () => {
  gemini = await startFakeGemini((request, index) => geminiScript(request, index));
  groq = await startFakeOpenAi((request, index) => groqScript(request, index));
  t = await createTestApp(
    {
      GEMINI_API_KEY: 'gemini-anahtari',
      GEMINI_BASE_URL: gemini.url,
      GROQ_API_KEY: 'groq-anahtari',
      GROQ_BASE_URL: groq.url,
      // Cloudflare da aynı sahte OpenAI uyumlu sunucuya gider
      CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      CLOUDFLARE_API_TOKEN: 'cf-jetonu',
      CLOUDFLARE_BASE_URL: groq.url,
      AI_THINKING_LEVEL: 'high',
      AI_MODELS:
        `${GROQ_MODEL}|GPT-OSS 120B|1|100|250000|200;` +
        'gemma-4-31b-it|Gemma 4 31B|1|100|250000|200;' +
        `${CF_MODEL}|Qwen 3.8 27B|1|100|250000|200`,
      AI_RATE_LIMIT_PER_MINUTE: '100',
    },
    runner,
  );
  ayse = await registerVerified(t, 'ayse', 'ayse@ornek.com');
});

afterAll(async () => {
  await t.close();
  await gemini.close();
  await groq.close();
});

async function send(message: string, model = GROQ_MODEL) {
  const created = await ayse.post('/api/workspaces', { name: 'Deneme', languageId: 1, activeFile: 'main.py', files });
  const sent = await ayse.post('/api/ai/send', {
    workspaceId: created.json<{ id: number }>().id,
    languageId: 1,
    activeFile: 'main.py',
    files,
    message,
    model,
  });
  expect(sent.statusCode).toBe(200);
  const { jobId } = sent.json<{ jobId: string }>();
  for (let i = 0; i < 200; i++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test: cevap yapısı esnek okunur
    const snapshot = (await ayse.get(`/api/ai/jobs/${jobId}?since=0`)).json<{ state: string; result?: any; blocks: any[] }>();
    if (snapshot.state !== 'running') return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('tur bitmedi');
}

/** Groq'un ilk cevabı: düşünce + argümanları parça parça gelen write_file çağrısı. */
const toolCallChunks = [
  delta({ role: 'assistant', reasoning: 'Kullanıcı selamı ' }),
  delta({ reasoning: 'değiştirmek istiyor.' }),
  delta({ tool_calls: [{ index: 0, id: 'call_g1', type: 'function', function: { name: 'write_file', arguments: '{"name":"main.py",' } }] }),
  delta({ tool_calls: [{ index: 0, function: { arguments: '"content":"print(\\"selam\\")\\n"}' } }] }, 'tool_calls'),
  groqUsage(900, 60, 20),
];

describe('AI Chat: Groq ve Cloudflare', () => {
  it('modeller sağlayıcı ve şirket bilgisiyle gelir', async () => {
    const quota = (await ayse.post('/api/ai/quota', {})).json();
    expect(quota.models).toEqual([
      { id: GROQ_MODEL, label: 'GPT-OSS 120B', weight: 1, provider: 'groq', owner: 'openai' },
      { id: 'gemma-4-31b-it', label: 'Gemma 4 31B', weight: 1, provider: 'gemini', owner: 'google' },
      { id: CF_MODEL, label: 'Qwen 3.8 27B', weight: 1, provider: 'cloudflare', owner: 'alibaba' },
    ]);
  });

  it('Cloudflare turu: jeton başlıkta, model adı @cf/ ile, Qwen\'e "xhigh" düşünme düzeyi', async () => {
    groq.requests.length = 0;
    groqScript = () => ({ chunks: [delta({ reasoning: 'Kısa cevap.' }), delta({ content: 'Merhaba!' }, 'stop'), groqUsage(500, 5)] });
    const done = await send('Selam', CF_MODEL);
    expect(done.state).toBe('done');
    expect(groq.requests).toHaveLength(1);
    const request = groq.requests[0]!;
    expect(request.authorization).toBe('Bearer cf-jetonu');
    expect(request.body).toMatchObject({ model: '@cf/qwen/qwen3.8-27b', reasoning_effort: 'xhigh' });
    // Groq'a özgü alanlar Cloudflare'e gönderilmez
    expect(request.body).not.toHaveProperty('reasoning_format');
    expect(request.body).not.toHaveProperty('parallel_tool_calls');
    expect(done.result).toMatchObject({ text: 'Merhaba!', thought: 'Kısa cevap.', modelLabel: 'Qwen 3.8 27B' });
  });

  it('Groq turu: düşünce akar, araç çağrısı birleştirilir, araç sonucu aynı kimlikle geri gider', async () => {
    groq.requests.length = 0;
    groqScript = (_request, index) =>
      index === 0
        ? { chunks: toolCallChunks }
        : { chunks: [delta({ content: 'main.py artık ' }), delta({ content: '"selam" yazdırıyor.' }), groqUsage(1000, 30)] };

    const done = await send('Selamı değiştir');
    expect(done.state).toBe('done');
    expect(groq.requests).toHaveLength(2);

    const [first, second] = groq.requests;
    expect(first!.authorization).toBe('Bearer groq-anahtari');
    expect(first!.body).toMatchObject({
      model: 'openai/gpt-oss-120b',
      stream: true,
      tool_choice: 'auto',
      reasoning_effort: 'high',
      parallel_tool_calls: false,
    });
    expect(first!.body.messages[0]).toMatchObject({ role: 'system' });
    expect(first!.body.messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('Selamı değiştir') });
    expect(first!.body.tools.map((x: { function: { name: string } }) => x.function.name)).toEqual(['write_file', 'delete_file', 'run_program']);
    expect(first!.body.tools[0].function.parameters).toMatchObject({ type: 'object', properties: { name: { type: 'string' } } });

    // İkinci istek: modelin araç çağrısı ve aracın sonucu (aynı kimlik); düşünce metni geri gönderilmez
    const messages = second!.body.messages;
    expect(messages.at(-2)).toMatchObject({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'call_g1', type: 'function', function: { name: 'write_file' } }],
    });
    expect(JSON.parse(messages.at(-2).tool_calls[0].function.arguments)).toEqual({ name: 'main.py', content: 'print("selam")\n' });
    expect(messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call_g1' });
    expect(JSON.parse(messages.at(-1).content)).toMatchObject({ ok: true });

    const result = done.result;
    expect(result.text).toBe('main.py artık "selam" yazdırıyor.');
    expect(result.thought).toBe('Kullanıcı selamı değiştirmek istiyor.');
    expect(result.modelLabel).toBe('GPT-OSS 120B');
    expect(result.changes).toEqual([expect.objectContaining({ name: 'main.py', status: 'modified', content: 'print("selam")\n' })]);
    expect(result.tokens).toMatchObject({ input: 1900, output: 70, thoughts: 20 });
  });

  it('Groq sınırı dolarsa Gemma ile devam edilir; Groq\'un araç çağrısı Gemini biçimine çevrilir', async () => {
    groq.requests.length = 0;
    gemini.requests.length = 0;
    groqScript = (_request, index) => (index === 0 ? { chunks: toolCallChunks } : { status: 429 });
    geminiScript = () => ({ chunks: [parts({ text: 'Tamamdır, değiştirdim.' }), usage(800, 10)] });

    const done = await send('Selamı değiştir');
    expect(done.state).toBe('done');
    // Groq: ilk adım + 429 + bir kez daha 429 (aynı model önce bir kez tekrar denenir)
    expect(groq.requests).toHaveLength(3);
    expect(gemini.requests).toHaveLength(1);

    const request = gemini.requests[0]!;
    expect(request.model).toBe('gemma-4-31b-it');
    // Gemma'ya thinkingLevel gönderilmez
    expect(request.body.generationConfig).toEqual({ maxOutputTokens: 16384, thinkingConfig: { includeThoughts: true } });
    const contents = request.body.contents;
    // Groq'un düşüncesi atılır; araç çağrısına başka modelden geldiğini belirten imza eklenir
    expect(contents.at(-2)).toEqual({
      role: 'model',
      parts: [
        {
          functionCall: { name: 'write_file', args: { name: 'main.py', content: 'print("selam")\n' }, id: 'call_g1' },
          thoughtSignature: 'skip_thought_signature_validator',
        },
      ],
    });
    expect(contents.at(-1)!.parts[0]).toMatchObject({ functionResponse: { name: 'write_file', id: 'call_g1', response: { ok: true } } });

    const result = done.result;
    expect(result.text).toBe('Tamamdır, değiştirdim.');
    expect(result.modelLabel).toBe('Gemma 4 31B');
    expect(result.changes).toHaveLength(1);
    const infos = done.blocks.filter((b) => b.type === 'info').map((b) => b.text);
    expect(infos.some((text: string) => text.includes('Groq kullanım sınırı doldu'))).toBe(true);
    expect(infos).toContain('Gemma 4 31B ile devam ediliyor.');
  });
});
