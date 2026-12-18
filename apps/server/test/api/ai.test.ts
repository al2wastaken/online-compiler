import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CodeRunner } from '../../src/runner/code-runner';
import { emptyResult } from '../../src/runner/types';
import { demoScript, finish, parts, startFakeGemini, usage, type FakeGemini, type FakeScript } from '../ai/fake-gemini';
import { Browser, createTestApp, ORIGIN, registerVerified, type TestApp } from './helpers';

let t: TestApp;
let fake: FakeGemini;
let script: FakeScript = demoScript;
let ali: Browser;
let veli: Browser;
const runs: { stdin: string; files: string[] }[] = [];

const runner = {
  async run(_language: unknown, files: { name: string; content: string }[], stdin: string) {
    runs.push({ stdin, files: files.map((f) => f.content) });
    return { ...emptyResult(), exitCode: 0, stdout: 'tamam\n', durationMs: 40, images: ['iVBOR'] };
  },
} as unknown as CodeRunner;

const MAIN = 'import matplotlib.pyplot as plt\nx = [1, 2, 3]\nplt.plot(x, x)\nplt.legend()\nplt.show()\n';
const files = [{ name: 'main.py', content: MAIN }];

beforeAll(async () => {
  fake = await startFakeGemini((request, index) => script(request, index));
  t = await createTestApp(
    {
      GEMINI_API_KEY: 'test-anahtari',
      GEMINI_BASE_URL: fake.url,
      AI_MODELS: 'model-a|Model A|1|100|250000|200;model-b|Model B|0.5|100|250000|500',
      AI_RATE_LIMIT_PER_MINUTE: '100',
    },
    runner,
  );
  ali = await registerVerified(t, 'ali', 'ali@ornek.com');
  veli = await registerVerified(t, 'veli', 'veli@ornek.com');
});

afterAll(async () => {
  await t.close();
  await fake.close();
});

async function createWorkspace(b: Browser): Promise<number> {
  const response = await b.post('/api/workspaces', { name: 'Grafik', languageId: 1, activeFile: 'main.py', files });
  expect(response.statusCode).toBe(200);
  return response.json<{ id: number }>().id;
}

/** Tur bitene kadar bekler ve son durumu döndürür. */
async function waitJob(b: Browser, jobId: string) {
  for (let i = 0; i < 200; i++) {
    const snapshot = (await b.get(`/api/ai/jobs/${jobId}?since=0`)).json<{
      state: string;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test: cevap yapısı esnek okunur
      result?: any;
      blocks: unknown[];
    }>();
    if (snapshot.state !== 'running') return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('tur bitmedi');
}

describe('AI Chat', () => {
  it("dil listesi AI Chat'in açık olduğunu söyler; bütçe ve modeller gelir", async () => {
    const languages = (await ali.get('/api/languages')).json<{ limits: { aiEnabled: boolean } }>();
    expect(languages.limits.aiEnabled).toBe(true);
    const quota = (await ali.post('/api/ai/quota', {})).json();
    expect(quota).toMatchObject({ loggedIn: true, used: 0, budget: 80_000, message: null });
    expect(quota.models.map((m: { id: string }) => m.id)).toEqual(['model-a', 'model-b']);
  });

  it('tur: düşünce, write_file, run_program, cevap; imza geri gönderilir; sohbet ve kullanım kaydedilir', async () => {
    script = demoScript;
    fake.requests.length = 0;
    const workspaceId = await createWorkspace(ali);
    const sent = await ali.post('/api/ai/send', {
      workspaceId,
      languageId: 1,
      activeFile: 'main.py',
      files,
      message: 'Grafiğe bir eğri daha ekle',
      model: 'model-a',
    });
    expect(sent.statusCode).toBe(200);
    const { jobId, conversationId } = sent.json<{ jobId: string; conversationId: number }>();
    expect(conversationId).toBeGreaterThan(0);

    const done = await waitJob(ali, jobId);
    expect(done.state).toBe('done');
    // Anahtar başlıkta gider; üç çağrı yapılır, ikincisinde ilk cevabın imzası aynen vardır
    expect(fake.requests).toHaveLength(3);
    expect(fake.requests.every((r) => r.apiKey === 'test-anahtari' && r.model === 'model-a')).toBe(true);
    const second = fake.requests[1]!.body.contents;
    const modelParts = second.find((c) => c.role === 'model')!.parts;
    // Düşünce metni birleşik tek parça; imza functionCall parçasında
    expect(modelParts).toEqual([
      { text: expect.stringContaining('yeni bir eğri'), thought: true },
      expect.objectContaining({
        functionCall: expect.objectContaining({ name: 'write_file' }),
        thoughtSignature: 'imza-1',
      }),
    ]);
    expect(second.at(-1)!.parts[0]).toMatchObject({ functionResponse: { name: 'write_file', response: { ok: true } } });

    // Program, agent'ın değiştirdiği kopyayla çalışır
    expect(runs.at(-1)!.files[0]).toContain('x * x / 10');

    const result = done.result;
    expect(result.text).toContain('Ne değişti?');
    expect(result.thought).toContain('yeni bir eğri');
    expect(result.changes).toEqual([
      expect.objectContaining({
        name: 'main.py',
        status: 'modified',
        before: MAIN,
        content: expect.stringContaining('x * x / 10'),
      }),
    ]);
    const tools = result.steps.filter((s: { type: string }) => s.type === 'tool');
    expect(tools.map((s: { text: string }) => s.text)).toEqual([
      'Değiştirildi: main.py (7 satır)',
      'Program hatasız bitti (0,0 sn)',
    ]);
    expect(result.tokens).toMatchObject({ input: 4000, output: 220, thoughts: 40 });
    expect(result.quota.used).toBeGreaterThan(0);

    // Sohbet listesi ve mesajlar; uygulandı bilgisi
    const list = (await ali.get(`/api/ai/workspaces/${workspaceId}/conversations`)).json();
    expect(list.conversations).toEqual([
      expect.objectContaining({ id: conversationId, title: 'Grafiğe bir eğri daha ekle' }),
    ]);
    const messages = (await ali.get(`/api/ai/conversations/${conversationId}/messages`)).json().messages;
    expect(messages.map((m: { role: string }) => m.role)).toEqual(['user', 'model']);
    expect((await ali.put(`/api/ai/messages/${messages[1].id}/applied`, { applied: true })).statusCode).toBe(200);
    const again = (await ali.get(`/api/ai/conversations/${conversationId}/messages`)).json().messages;
    expect(again[1].applied).toBe(true);

    // Başka kullanıcı ne sohbeti ne turu görebilir
    expect((await veli.get(`/api/ai/conversations/${conversationId}/messages`)).statusCode).toBe(404);
    expect((await veli.get(`/api/ai/workspaces/${workspaceId}/conversations`)).statusCode).toBe(404);
    expect((await veli.put(`/api/ai/messages/${messages[1].id}/applied`, { applied: false })).statusCode).toBe(404);
    expect((await veli.delete(`/api/ai/conversations/${conversationId}`)).statusCode).toBe(404);
    expect((await veli.get(`/api/ai/jobs/${jobId}`)).statusCode).toBe(404);

    // İkinci mesaj aynı sohbete gider ve geçmiş bağlama girer (önerinin uygulandığı notuyla)
    fake.requests.length = 0;
    script = () => ({ chunks: [parts({ text: 'Tamam.' }), usage(100, 5)] });
    const next = await ali.post('/api/ai/send', {
      workspaceId,
      conversationId,
      languageId: 1,
      files,
      message: 'Teşekkürler',
    });
    await waitJob(ali, next.json().jobId);
    const contents = fake.requests[0]!.body.contents;
    expect(contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(contents[1]!.parts[0]!.text).toContain('the user APPLIED them');

    expect((await ali.delete(`/api/ai/conversations/${conversationId}`)).statusCode).toBe(200);
    expect((await ali.get(`/api/ai/conversations/${conversationId}/messages`)).statusCode).toBe(404);
  });

  it('seçilen model hata verirse bir kez daha denenir, sonra sıradaki modele geçilir', async () => {
    fake.requests.length = 0;
    script = (request) =>
      request.model === 'model-a' ? { status: 503 } : { chunks: [parts({ text: 'B cevapladı.' }), usage(50, 5)] };
    const workspaceId = await createWorkspace(ali);
    const sent = await ali.post('/api/ai/send', {
      workspaceId,
      languageId: 1,
      files,
      message: 'Merhaba',
      model: 'model-a',
    });
    const done = await waitJob(ali, sent.json().jobId);
    expect(fake.requests.map((r) => r.model)).toEqual(['model-a', 'model-a', 'model-b']);
    expect(done.result.text).toBe('B cevapladı.');
    expect(done.result.modelLabel).toBe('Model B');
    const infos = done.result.steps
      .filter((s: { type: string }) => s.type === 'info')
      .map((s: { text: string }) => s.text);
    expect(infos.at(-1)).toBe('Model B ile devam ediliyor.');
  });

  it('misafir: parmak izi zorunlu, geçmiş istekle gelir, kullanım IP/parmak izi/cihazla kaydedilir', async () => {
    const guest = new Browser(t.app);
    const noPrint = await guest.post('/api/ai/send', { languageId: 1, files, message: 'Merhaba' });
    expect(noPrint.statusCode).toBe(400);

    fake.requests.length = 0;
    script = () => ({ chunks: [parts({ text: 'Merhaba misafir.' }), usage(80, 5)] });
    const sent = await guest.post('/api/ai/send', {
      languageId: 1,
      files,
      message: 'Yeni soru',
      fingerprint: 'v=1|tz=Europe/Istanbul',
      history: [
        { role: 'user', text: 'Eski soru' },
        { role: 'model', text: 'Eski cevap', applied: false, changes: [{ name: 'main.py', status: 'modified' }] },
      ],
    });
    expect(sent.statusCode).toBe(200);
    expect(sent.json().conversationId).toBeNull();
    expect(guest.cookies.get('oc_ai_device')).toMatch(/^[0-9a-f]{32}$/);
    const done = await waitJob(guest, sent.json().jobId);
    expect(done.result.text).toBe('Merhaba misafir.');
    expect(done.result.quota).toMatchObject({ loggedIn: false, budget: 15_000 });
    expect(fake.requests[0]!.body.contents[1]!.parts[0]!.text).toContain('the user did NOT apply them');

    const row = await t.db.selectFrom('ai_usage').selectAll().where('user_id', 'is', null).executeTakeFirstOrThrow();
    expect(row.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(row.device_key).toBe(guest.cookies.get('oc_ai_device'));
    expect(row.units).toBeGreaterThan(0);

    // Giriş yapmış kullanıcının turunu misafir göremez
    expect((await guest.get('/api/ai/workspaces/1/conversations')).statusCode).toBe(401);
  });

  it("not workspace'i: run_program aracı verilmez, talimat notlara göre; son not silinemez", async () => {
    script = (_request, index) =>
      index === 0
        ? {
            chunks: [
              parts({ functionCall: { name: 'delete_file', args: { name: 'Ders notları.txt' } } }),
              usage(10, 5),
            ],
          }
        : { chunks: [parts({ text: 'Notların özeti: türev.' }), finish(), usage(10, 5)] };
    fake.requests.length = 0;
    const noteFiles = [{ name: 'Ders notları.txt', content: 'Türev: anlık değişim.' }];
    const created = await ali.post('/api/workspaces', {
      name: 'Notlarım',
      languageId: 8,
      activeFile: 'Ders notları.txt',
      files: noteFiles,
    });
    expect(created.statusCode).toBe(200);
    const sent = await ali.post('/api/ai/send', {
      workspaceId: created.json<{ id: number }>().id,
      languageId: 8,
      activeFile: 'Ders notları.txt',
      files: noteFiles,
      message: 'Özetle',
      model: 'model-a',
    });
    expect(sent.statusCode).toBe(200);
    const done = await waitJob(ali, sent.json<{ jobId: string }>().jobId);
    expect(done.state).toBe('done');
    const first = fake.requests[0]!.body as unknown as {
      tools: { functionDeclarations: { name: string }[] }[];
      systemInstruction: { parts: { text: string }[] };
    };
    const names = first.tools.flatMap((t) => t.functionDeclarations.map((d) => d.name));
    expect(names).toEqual(['write_file', 'delete_file']);
    expect(first.systemInstruction.parts[0]!.text).toContain('NOTES workspace');
    // Tek not silinemez: araç hatası modele döner, değişiklik önerilmez
    expect(fake.requests[1]!.body.contents.at(-1)!.parts[0]).toMatchObject({
      functionResponse: { name: 'delete_file', response: { ok: false, error: 'En az bir not olmalı.' } },
    });
    expect(done.result.changes ?? []).toEqual([]);
    script = demoScript;
  });

  it('bütçe bitince yeni mesaj reddedilir', async () => {
    const b = await registerVerified(t, 'cimri', 'cimri@ornek.com');
    const workspaceId = await createWorkspace(b);
    const user = await t.db.selectFrom('users').select('id').where('username', '=', 'cimri').executeTakeFirstOrThrow();
    await t.db
      .insertInto('ai_usage')
      .values({ user_id: user.id, ip: '127.0.0.1', status: 1, model: 'model-a', units: 80_000 })
      .execute();
    const sent = await b.post('/api/ai/send', { workspaceId, languageId: 1, files, message: 'Merhaba' });
    expect(sent.statusCode).toBe(429);
    expect(sent.json().error).toContain('bütçenizi kullandınız');
    expect((await b.post('/api/ai/quota', {})).json()).toMatchObject({ percentUsed: 100, message: expect.any(String) });
  });

  it('SSE akışı blokları canlı gönderir ve tur bitince kapanır', async () => {
    script = demoScript;
    const workspaceId = await createWorkspace(ali);
    const sent = await ali.post('/api/ai/send', { workspaceId, languageId: 1, files, message: 'Akış denemesi' });
    const { jobId } = sent.json<{ jobId: string }>();

    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = t.app.server.address() as AddressInfo;
    const cookie = [...ali.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const response = await fetch(`http://127.0.0.1:${port}/api/ai/jobs/${jobId}/events?since=0`, {
      headers: { cookie, origin: ORIGIN },
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const text = await response.text(); // tur bitince sunucu akışı kapatır
    const events = text
      .split('\n\n')
      .filter((e) => e.startsWith('data: '))
      .map((e) => JSON.parse(e.slice(6)) as { state: string; offset: number; blocks: { type: string }[] });
    expect(events.length).toBeGreaterThan(1);
    expect(events.at(-1)!.state).toBe('done');
    // Bloklar parça parça gelir; kaldığı yerden (offset) devam eder
    const blocks: { type: string }[] = [];
    for (const event of events) blocks.splice(event.offset, blocks.length - event.offset, ...event.blocks);
    expect(blocks.map((b) => b.type)).toEqual(['thought', 'tool', 'tool', 'text']);
  });

  it('misafir bütçesi dolunca guest_budget kodu ve bütçe sayıları döner', async () => {
    const guest = new Browser(t.app);
    const firstQuota = await guest.post('/api/ai/quota', { fingerprint: 'fp-misafir-1' });
    expect(firstQuota.statusCode).toBe(200);
    const q0 = firstQuota.json<{ guestBudget: number; userBudget: number; code: string | null }>();
    expect(q0.guestBudget).toBeGreaterThan(0);
    expect(q0.userBudget).toBeGreaterThan(q0.guestBudget);
    expect(q0.code).toBeNull();

    await t.db
      .insertInto('ai_usage')
      .values({ user_id: null, ip: '127.0.0.1', status: 1, model: 'model-a', units: q0.guestBudget })
      .execute();

    const exhaustedQuota = (await guest.post('/api/ai/quota', { fingerprint: 'fp-misafir-1' })).json<{
      code: string;
      resetSeconds: number;
      message: string;
    }>();
    expect(exhaustedQuota.code).toBe('guest_budget');
    expect(exhaustedQuota.resetSeconds).toBeGreaterThan(0);
    expect(exhaustedQuota.message).toContain('deneme bütçesi bitti');

    const sent = await guest.post('/api/ai/send', {
      languageId: 1,
      files,
      message: 'Merhaba',
      fingerprint: 'fp-misafir-1',
    });
    expect(sent.statusCode).toBe(429);
    expect(sent.json<{ code: string }>().code).toBe('guest_budget');
  });

  it('misafir sohbet geçmişi hesaba aktarılan workspace altına kaydedilir ve sahiplik denetlenir', async () => {
    const workspaceId = await createWorkspace(ali);
    const imported = await ali.post(`/api/ai/workspaces/${workspaceId}/conversations/import`, {
      conversations: [
        {
          title: 'Misafir sorusu',
          messages: [
            { role: 'user', text: 'Bu kod neden hata veriyor?' },
            { role: 'model', text: 'Sözdizimi hatası var.', thought: 'Satır 1 kontrol edildi.' },
          ],
        },
        { title: 'Boş sohbet', messages: [] },
      ],
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toEqual({ imported: 1 });

    const list = (await ali.get(`/api/ai/workspaces/${workspaceId}/conversations`)).json<{
      conversations: { id: number; title: string }[];
    }>();
    expect(list.conversations).toHaveLength(1);
    expect(list.conversations[0]!.title).toBe('Misafir sorusu');

    const msgs = (await ali.get(`/api/ai/conversations/${list.conversations[0]!.id}/messages`)).json<{
      messages: { role: string; text: string; thought: string | null }[];
    }>();
    expect(msgs.messages).toHaveLength(2);
    expect(msgs.messages[1]).toMatchObject({
      role: 'model',
      text: 'Sözdizimi hatası var.',
      thought: 'Satır 1 kontrol edildi.',
    });

    // Başka kullanıcı başkasının workspace'ine aktaramaz
    const forbidden = await veli.post(`/api/ai/workspaces/${workspaceId}/conversations/import`, {
      conversations: [{ title: 'X', messages: [{ role: 'user', text: 'hi' }] }],
    });
    expect(forbidden.statusCode).toBe(404);
  });

  it('sohbet listesi: kapsam (workspace/all), başlık+mesaj araması, sabitleme, yeniden adlandırma ve kesme', async () => {
    const ws1 = await createWorkspace(ali);
    const ws2 = await createWorkspace(ali);

    await ali.post(`/api/ai/workspaces/${ws1}/conversations/import`, {
      conversations: [
        {
          title: 'İlk sohbet',
          messages: [
            { role: 'user', text: 'Sıralama algoritması nedir?' },
            { role: 'model', text: 'QuickSort hızlıdır.' },
          ],
        },
        {
          title: 'İkinci sohbet',
          messages: [{ role: 'user', text: 'Matplotlib grafiği çiz.' }],
        },
      ],
    });
    await ali.post(`/api/ai/workspaces/${ws2}/conversations/import`, {
      conversations: [{ title: 'Diğer workspace sohbeti', messages: [{ role: 'user', text: 'Merhaba dünya' }] }],
    });

    // Kapsam: workspace vs all
    const onlyWs1 = (await ali.get(`/api/ai/conversations?scope=workspace&workspaceId=${ws1}`)).json<{
      conversations: { id: number; title: string; workspaceId: number; pinned: boolean }[];
    }>();
    expect(onlyWs1.conversations).toHaveLength(2);
    expect(onlyWs1.conversations.every((c) => c.workspaceId === ws1)).toBe(true);

    const allRes = (await ali.get('/api/ai/conversations?scope=all')).json<{
      conversations: { id: number; title: string; workspaceId: number; workspaceName: string; pinned: boolean }[];
    }>();
    expect(allRes.conversations.length).toBeGreaterThanOrEqual(3);
    expect(allRes.conversations.some((c) => c.workspaceId === ws2)).toBe(true);

    // Mesaj metninde arama (başlıkta yok, mesajda "QuickSort" var)
    const searched = (await ali.get('/api/ai/conversations?scope=all&q=quicksort')).json<{
      conversations: { id: number; title: string }[];
    }>();
    expect(searched.conversations).toHaveLength(1);
    expect(searched.conversations[0]!.title).toBe('İlk sohbet');

    // Yeniden adlandırma ve sabitleme
    const targetId = searched.conversations[0]!.id;
    expect(
      (await ali.put(`/api/ai/conversations/${targetId}`, { title: 'Sabitli Sohbet', pinned: true })).statusCode,
    ).toBe(200);
    // Başka kullanıcı değiştiremez
    expect((await veli.put(`/api/ai/conversations/${targetId}`, { pinned: false })).statusCode).toBe(404);

    const afterPin = (await ali.get(`/api/ai/conversations?scope=workspace&workspaceId=${ws1}`)).json<{
      conversations: { id: number; title: string; pinned: boolean }[];
    }>();
    expect(afterPin.conversations[0]).toMatchObject({ id: targetId, title: 'Sabitli Sohbet', pinned: true });

    // Başlık sütun sınırını (100) aşamaz: 400, 500 değil
    expect((await ali.put(`/api/ai/conversations/${targetId}`, { title: 'x'.repeat(101) })).statusCode).toBe(400);
    expect((await ali.put(`/api/ai/conversations/${targetId}`, { title: 'x'.repeat(100) })).statusCode).toBe(200);

    // Mesaj kesme (truncate)
    const msgsBefore = (await ali.get(`/api/ai/conversations/${targetId}/messages`)).json<{
      messages: { id: number; role: string }[];
    }>();
    expect(msgsBefore.messages).toHaveLength(2);
    const secondId = msgsBefore.messages[1]!.id;
    expect((await ali.post(`/api/ai/conversations/${targetId}/truncate`, { fromMessageId: secondId })).statusCode).toBe(
      200,
    );
    expect(
      (await veli.post(`/api/ai/conversations/${targetId}/truncate`, { fromMessageId: secondId })).statusCode,
    ).toBe(404);

    const msgsAfter = (await ali.get(`/api/ai/conversations/${targetId}/messages`)).json<{
      messages: { id: number; role: string }[];
    }>();
    expect(msgsAfter.messages).toHaveLength(1);
    expect(msgsAfter.messages[0]!.role).toBe('user');
  });

  it('genel sohbet (workspace yok): create_workspace önerisi, geçersiz dosya reddi, workspace bağlama ve misafir akışı', async () => {
    let callNum = 0;
    script = () => {
      callNum++;
      if (callNum === 1) {
        // 1. adımda geçersiz dosya adıyla çağırır → sunucu reddeder
        return {
          chunks: [
            parts({
              functionCall: {
                name: 'create_workspace',
                args: {
                  name: 'Tahmin',
                  language: 'Python',
                  main_file: 'main.py',
                  files: JSON.stringify([{ name: '../kotu.py', content: 'print(1)' }]),
                },
              },
            }),
            usage(40, 20),
          ],
        };
      }
      if (callNum === 2) {
        // 2. adımda geçerli Python projesiyle tekrar çağırır
        return {
          chunks: [
            parts({
              functionCall: {
                name: 'create_workspace',
                args: {
                  name: 'Sayı Tahmin',
                  language: 'Python',
                  main_file: 'main.py',
                  files: JSON.stringify([{ name: 'main.py', content: 'print("Tahmin oyunu")\n' }]),
                },
              },
            }),
            usage(50, 25),
          ],
        };
      }
      return { chunks: [parts({ text: 'Sayı tahmin oyunu için workspace önerisini hazırladım.' }), usage(30, 15)] };
    };

    const sent = await ali.post('/api/ai/send', { message: 'Python ile sayı tahmin oyunu yapalım' });
    expect(sent.statusCode).toBe(200);
    const { jobId, conversationId } = sent.json<{ jobId: string; conversationId: number }>();
    expect(conversationId).toBeGreaterThan(0);

    const done = await waitJob(ali, jobId);
    expect(done.state).toBe('done');
    expect(done.result.proposedWorkspace).toMatchObject({
      name: 'Sayı Tahmin',
      languageId: 1,
      mainFile: 'main.py',
      files: [{ name: 'main.py', content: 'print("Tahmin oyunu")\n' }],
    });

    // Genel sohbet listesinde görünür
    const generalList = (await ali.get('/api/ai/conversations?scope=general')).json<{
      conversations: { id: number; workspaceId: number | null }[];
    }>();
    expect(generalList.conversations.some((c) => c.id === conversationId && c.workspaceId === null)).toBe(true);

    // Başkasının workspace'ine veya başkasının sohbetine bağlama → 404
    const aliWs = await createWorkspace(ali);
    const veliWs = await createWorkspace(veli);
    expect(
      (await ali.put(`/api/ai/conversations/${conversationId}/workspace`, { workspaceId: veliWs })).statusCode,
    ).toBe(404);
    expect(
      (await veli.put(`/api/ai/conversations/${conversationId}/workspace`, { workspaceId: veliWs })).statusCode,
    ).toBe(404);

    // Kendi workspace'ine bağlama → 200 ve artık workspace sohbeti
    expect(
      (await ali.put(`/api/ai/conversations/${conversationId}/workspace`, { workspaceId: aliWs })).statusCode,
    ).toBe(200);
    const wsConvs = (await ali.get(`/api/ai/conversations?scope=workspace&workspaceId=${aliWs}`)).json<{
      conversations: { id: number }[];
    }>();
    expect(wsConvs.conversations.some((c) => c.id === conversationId)).toBe(true);

    // Misafir genel sohbet (workspace yok). Önceki testler aynı IP'nin (127.0.0.1) bütçesini doldurdu; temizle.
    await t.db.deleteFrom('ai_usage').execute();
    script = () => ({ chunks: [parts({ text: 'Python öğrenmeye döngülerden başlayabilirsin.' }), usage(20, 10)] });
    const guest = new Browser(t.app);
    const guestSent = await guest.post('/api/ai/send', {
      message: 'Python nasıl öğrenilir?',
      fingerprint: 'fp-genel-misafir',
    });
    expect(guestSent.statusCode).toBe(200);
    const guestJob = await waitJob(guest, guestSent.json<{ jobId: string }>().jobId);
    expect(guestJob.state).toBe('done');
    expect(guestJob.result.text).toContain('döngülerden');
  });
});
