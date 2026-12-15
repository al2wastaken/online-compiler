import type { FastifyBaseLogger } from 'fastify';
import { connectionError, readSse, streamController, type ChatClient, type ChatRequest, type ToolDeclaration } from './client';
import type { FunctionCall, GeminiContent, GeminiPart, GeminiResult } from './gemini';
import { emptyTokens, type AiModel } from './models';

/** OpenAI biçiminde bir mesaj (chat/completions). */
export interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

/**
 * OpenAI uyumlu /chat/completions uç noktası sunan sağlayıcılar (Groq, Cloudflare Workers AI) için istemci (akış SSE ile).
 *
 * - API anahtarı "Authorization: Bearer" başlığındadır, URL'de değil (günlüklere düşmez).
 * - İstek Gemini biçimindeki sohbetten çevrilir (toOpenAiMessages); cevap yine Gemini parçalarına çevrilir: düşünce
 *   metni {text, thought: true}, cevap {text}, araç çağrısı {functionCall: {name, args, id}}.
 * - Düşünce metni akışta "delta.reasoning" (Groq) veya "delta.reasoning_content" alanında gelir.
 * - Token sayıları son parçadaki "usage" veya "x_groq.usage" (Groq) alanından okunur.
 */
export class OpenAiCompatibleClient implements ChatClient {
  constructor(
    /** Hata mesajlarında ve günlükte görünen ad (ör. Groq). */
    private readonly name: string,
    /** Hata mesajında gösterilecek ayar adı (GROQ_API_KEY). */
    private readonly keySetting: string,
    private readonly apiKey: string,
    /** Sonu "/" ile biten adres, ör. https://api.groq.com/openai/v1/ */
    private readonly baseUrl: string,
    private readonly timeoutSeconds: number,
    private readonly log: FastifyBaseLogger,
  ) {}

  async stream(
    model: AiModel,
    request: ChatRequest,
    onDelta: (thought: boolean, text: string) => void,
    signal: AbortSignal,
  ): Promise<GeminiResult> {
    const result: GeminiResult = { parts: [], functionCalls: [], tokens: emptyTokens(), finishReason: null, error: null, retryable: false };
    const calls = new Map<number, { id: string; name: string; arguments: string }>();
    const control = streamController(this.timeoutSeconds, signal);
    try {
      const response = await fetch(`${this.baseUrl}chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify(buildBody(model, request)),
        signal: control.signal,
      });
      if (!response.ok || !response.body) {
        const text = await response.text().catch(() => '');
        this.describeHttpError(response.status, text, result);
        this.log.warn(`${this.name} ${model.apiId} HTTP ${response.status}: ${text.slice(0, 400).replace(/\s+/g, ' ')}`);
        return result;
      }
      await readSse(response.body, control.arm, (data) => {
        if (data === '[DONE]') return true;
        const error = readChunk(data, result, calls, onDelta);
        if (error) {
          result.error = error;
          result.retryable = true;
          return true;
        }
        return false;
      });
      if (result.error) return result;
    } catch {
      result.retryable = true;
      result.error = connectionError(signal.aborted, control.timedOut, result.parts.length > 0);
      return result;
    } finally {
      control.dispose();
    }

    // Araç çağrıları akışta parça parça gelir (argümanlar JSON metni olarak); sonda birleştirilir
    for (const call of [...calls.entries()].sort(([a], [b]) => a - b).map(([, c]) => c)) {
      if (!call.name) continue;
      const functionCall: FunctionCall = { name: call.name, args: parseArguments(call.arguments), id: call.id || undefined };
      result.parts.push({ functionCall });
      result.functionCalls.push(functionCall);
    }
    if (result.parts.length === 0) result.error = 'Yapay zekâ cevap üretmedi.';
    return result;
  }

  private describeHttpError(status: number, text: string, result: GeminiResult): void {
    // 429: dakika/gün sınırı, 5xx: yoğunluk, 404: model kaldırılmış; bunlarda sıradaki modele geçilebilir
    // Cloudflare günlük neuron hakkı bitince hangi kodu döndüreceğini belgelemiyor; metinden de anlaşılır
    const quota = /neuron|daily free allocation|quota|rate.?limit/i.test(text);
    result.retryable = status === 429 || status === 404 || status >= 500 || quota;
    if (status === 429 || quota) result.error = `Bu modelin ${this.name} kullanım sınırı doldu.`;
    else if (status >= 500) result.error = 'Bu model şu an çok yoğun.';
    else if (status === 404 || /model_not_found|does not exist/i.test(text))
      result.error = `Yapay zekâ modeli ${this.name}'da bulunamadı (AI_MODELS ayarını kontrol edin).`;
    else if (status === 401 || status === 403)
      result.error = `${this.name} API anahtarı geçersiz veya yetkisiz (${this.keySetting} ayarı).`;
    else result.error = `Yapay zekâ isteği reddedildi (HTTP ${status}).`;
  }
}

/** İstek gövdesi. Düşünme ayarı yalnızca düşünen modellere gönderilir (Llama gibi modeller bilinmeyen alanı reddedebilir). */
export function buildBody(model: AiModel, request: ChatRequest): Record<string, unknown> {
  const id = model.apiId.toLowerCase();
  const body: Record<string, unknown> = {
    model: model.apiId,
    messages: toOpenAiMessages(request.systemInstruction, request.contents),
    tools: request.tools.map(toOpenAiTool),
    tool_choice: 'auto',
    stream: true,
    max_completion_tokens: request.maxOutputTokens,
  };
  const reasoning = /gpt-oss|qwen/.test(id);
  if (reasoning) {
    // Cloudflare'deki Qwen "high" yerine "xhigh" kabul eder (low/medium/xhigh)
    body.reasoning_effort =
      model.provider === 'cloudflare' && id.includes('qwen') && request.thinkingLevel === 'high' ? 'xhigh' : request.thinkingLevel;
    // Groq'taki Qwen'de düşünce ayrı alanda gelsin (araç kullanırken "raw" kabul edilmez). gpt-oss zaten ayrı alanda verir.
    if (model.provider === 'groq' && id.includes('qwen')) body.reasoning_format = 'parsed';
  }
  // Groq'ta gpt-oss aynı anda birden fazla araç çağıramaz
  if (model.provider === 'groq' && id.includes('gpt-oss')) body.parallel_tool_calls = false;
  return body;
}

function toOpenAiTool(tool: ToolDeclaration) {
  const properties: Record<string, { type: 'string'; description: string }> = {};
  for (const [key, value] of Object.entries(tool.parameters.properties)) {
    properties[key] = { type: 'string', description: value.description };
  }
  return {
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: { type: 'object', properties, required: tool.parameters.required } },
  };
}

/**
 * Gemini biçimindeki sohbeti OpenAI mesajlarına çevirir.
 *   model: metin parçaları → assistant.content, functionCall → assistant.tool_calls (düşünceler gönderilmez)
 *   user:  metin → user mesajı, functionResponse → her biri ayrı "tool" mesajı
 * Gemini'nin araç çağrılarında kimlik olmayabilir: sırayla "call_N" verilir ve cevaplar sırayla eşleştirilir.
 */
export function toOpenAiMessages(system: string, contents: readonly GeminiContent[]): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [{ role: 'system', content: system }];
  let counter = 0;
  let waiting: { id: string; name: string }[] = [];
  for (const content of contents) {
    if (content.role === 'model') {
      const text = content.parts
        .filter((p) => p.thought !== true && typeof p.text === 'string')
        .map((p) => p.text as string)
        .join('');
      const toolCalls: NonNullable<OpenAiMessage['tool_calls']> = [];
      waiting = [];
      for (const part of content.parts) {
        const call = part.functionCall as FunctionCall | undefined;
        if (!call || typeof call !== 'object') continue;
        const id = typeof call.id === 'string' && call.id ? call.id : `call_${++counter}`;
        const name = call.name ?? '';
        toolCalls.push({ id, type: 'function', function: { name, arguments: JSON.stringify(call.args ?? {}) } });
        waiting.push({ id, name });
      }
      const message: OpenAiMessage = { role: 'assistant', content: text || null };
      if (toolCalls.length) message.tool_calls = toolCalls;
      if (text || toolCalls.length) messages.push(message);
      continue;
    }
    const texts: string[] = [];
    for (const part of content.parts) {
      const response = part.functionResponse as { id?: unknown; name?: unknown; response?: unknown } | undefined;
      if (response && typeof response === 'object') {
        // Kimlikle, yoksa aynı adlı ilk bekleyen çağrıyla eşleştir
        let index = waiting.findIndex((w) => w.id === response.id);
        if (index < 0) index = waiting.findIndex((w) => w.name === response.name);
        if (index < 0) index = 0;
        const id = waiting[index]?.id ?? `call_${++counter}`;
        if (index < waiting.length) waiting.splice(index, 1);
        messages.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(response.response ?? {}) });
      } else if (typeof part.text === 'string') {
        texts.push(part.text);
      }
    }
    if (texts.length) messages.push({ role: 'user', content: texts.join('\n\n') });
  }
  return messages;
}

/** Akıştaki bir JSON parçasını sonuca ekler. Parçada hata varsa mesajını döndürür. */
function readChunk(
  json: string,
  result: GeminiResult,
  calls: Map<number, { id: string; name: string; arguments: string }>,
  onDelta: (thought: boolean, text: string) => void,
): string | null {
  let chunk: Record<string, unknown>;
  try {
    chunk = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!chunk || typeof chunk !== 'object') return null;
  const error = chunk.error as { message?: string } | undefined;
  if (error) return 'Yapay zekâ servisi hata verdi: ' + (error.message ?? 'bilinmeyen hata');

  const usage = (chunk.usage ?? (chunk.x_groq as { usage?: unknown } | undefined)?.usage) as Record<string, unknown> | undefined;
  if (usage && typeof usage === 'object') {
    const reasoning = toInt((usage.completion_tokens_details as Record<string, unknown> | undefined)?.reasoning_tokens);
    result.tokens = {
      input: toInt(usage.prompt_tokens),
      cached: toInt((usage.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens),
      output: Math.max(0, toInt(usage.completion_tokens) - reasoning),
      thoughts: reasoning,
    };
  }

  const choice = (chunk.choices as Record<string, unknown>[] | undefined)?.[0];
  if (!choice) return null;
  if (typeof choice.finish_reason === 'string') result.finishReason = choice.finish_reason === 'length' ? 'MAX_TOKENS' : choice.finish_reason;
  const delta = choice.delta as Record<string, unknown> | undefined;
  if (!delta) return null;

  const thought = typeof delta.reasoning === 'string' ? delta.reasoning : typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
  if (thought) appendText(result, true, thought, onDelta);
  if (typeof delta.content === 'string' && delta.content) appendText(result, false, delta.content, onDelta);

  if (Array.isArray(delta.tool_calls)) {
    for (const item of delta.tool_calls as Record<string, unknown>[]) {
      const index = typeof item.index === 'number' ? item.index : calls.size;
      const call = calls.get(index) ?? { id: '', name: '', arguments: '' };
      const fn = item.function as { name?: unknown; arguments?: unknown } | undefined;
      if (typeof item.id === 'string' && item.id) call.id = item.id;
      if (typeof fn?.name === 'string') call.name += fn.name;
      if (typeof fn?.arguments === 'string') call.arguments += fn.arguments;
      calls.set(index, call);
    }
  }
  return null;
}

/** Aynı türden art arda gelen metinler tek parçada birleşir. */
function appendText(result: GeminiResult, thought: boolean, text: string, onDelta: (thought: boolean, text: string) => void) {
  const last: GeminiPart | undefined = result.parts.at(-1);
  if (last && typeof last.text === 'string' && (last.thought === true) === thought) last.text += text;
  else result.parts.push(thought ? { text, thought: true } : { text });
  onDelta(thought, text);
}

function parseArguments(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const toInt = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0);
