import type { FastifyBaseLogger } from 'fastify';
import type { ChatClient, ChatRequest } from './client';
import { emptyTokens, type AiModel, type AiTokens } from './models';

/** Gemini isteğindeki/cevabındaki bir parça (metin, düşünce, functionCall, functionResponse...). Aynen saklanır. */
export type GeminiPart = Record<string, unknown>;
export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}
export interface FunctionCall {
  name?: string;
  args?: Record<string, unknown>;
  id?: string;
}

/** Akışlı bir Gemini çağrısının sonucu. */
export interface GeminiResult {
  /**
   * Modelin cevabındaki parçalar, akıştaki küçük parçalar birleştirilmiş olarak. Araç çağrısı olan turlarda bu parçalar
   * (düşünce imzaları dahil) bir sonraki isteğe AYNEN geri gönderilmelidir.
   */
  parts: GeminiPart[];
  functionCalls: FunctionCall[];
  tokens: AiTokens;
  finishReason: string | null;
  /** Doluysa çağrı başarısız olmuştur. */
  error: string | null;
  /** Hata geçiciyse (yoğunluk, kota, zaman aşımı) başka bir modelle denenebilir. */
  retryable: boolean;
}

/**
 * Google Gemini API istemcisi (streamGenerateContent, Server-Sent Events). Resmî SDK yerine doğrudan fetch kullanılır:
 * modelin parçaları (thoughtSignature dahil) hiç dönüştürülmeden geri gönderilebilsin ve ek bağımlılık olmasın.
 *
 * - Cevap parça parça gelir; her metin parçası geldikçe onDelta çağrılır. Düşünme özeti parçaları "thought": true taşır.
 * - API anahtarı URL'ye değil "x-goog-api-key" başlığına yazılır (günlüklere düşmesin).
 * - Model seçimi ve yedek modele geçiş çağıranın (agent.ts) işidir. Bu sınıf istisna fırlatmaz.
 */
export class GeminiClient implements ChatClient {
  constructor(
    private readonly apiKey: string,
    private readonly timeoutSeconds: number,
    private readonly log: FastifyBaseLogger,
    /** Sonu "/" ile biten model adresi; testlerde sahte sunucu verilir. */
    private readonly baseUrl = 'https://generativelanguage.googleapis.com/v1beta/models/',
  ) {}

  /** Sağlayıcıdan bağımsız isteği Gemini isteğine çevirip gönderir (Gemma dahil). */
  stream(
    model: AiModel,
    request: ChatRequest,
    onDelta: (thought: boolean, text: string) => void,
    signal: AbortSignal,
  ): Promise<GeminiResult> {
    return this.streamRaw(model.apiId, buildGeminiRequest(model, request), onDelta, signal);
  }

  async streamRaw(
    model: string,
    request: object,
    onDelta: (thought: boolean, text: string) => void,
    signal: AbortSignal,
  ): Promise<GeminiResult> {
    const result: GeminiResult = {
      parts: [],
      functionCalls: [],
      tokens: emptyTokens(),
      finishReason: null,
      error: null,
      retryable: false,
    };
    // Zaman aşımı: ilk cevaba kadar ve iki parça arasında en fazla timeoutSeconds
    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const armTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.timeoutSeconds * 1000);
    };
    const onCancel = () => controller.abort();
    signal.addEventListener('abort', onCancel);
    armTimer();

    try {
      const response = await fetch(`${this.baseUrl}${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const text = await response.text().catch(() => '');
        describeHttpError(response.status, text, result);
        // Sebebi günlüğe yaz (Google'ın mesajı; anahtar URL'de olmadığı için günlüğe düşmez)
        this.log.warn(`Gemini ${model} HTTP ${response.status}: ${text.slice(0, 400).replace(/\s+/g, ' ')}`);
        return result;
      }

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        armTimer();
        buffer += value;
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line.startsWith('data:')) continue;
          const error = readChunk(line.slice(5).trim(), result, onDelta);
          if (error) {
            result.error = error;
            result.retryable = true;
            controller.abort();
            return result;
          }
        }
      }
    } catch {
      result.retryable = true;
      result.error = signal.aborted
        ? 'Durduruldu.'
        : timedOut
          ? 'Yapay zekâ zamanında cevap vermedi.'
          : result.parts.length
            ? 'Yapay zekâ bağlantısı yarıda kesildi.'
            : 'Yapay zekâ servisine bağlanılamadı.';
      return result;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onCancel);
    }

    if (result.parts.length === 0) {
      result.error =
        result.finishReason === 'SAFETY' || result.finishReason === 'PROHIBITED_CONTENT'
          ? 'Yapay zekâ bu isteğe cevap vermedi (güvenlik filtresi).'
          : 'Yapay zekâ cevap üretmedi.';
    }
    return result;
  }
}

/**
 * Gemini isteği. Sohbetin bir kısmı başka sağlayıcının modelinden gelmiş olabilir:
 *   - Gemini'nin kendi mesajları (en az bir parçası imzalı) aynen gönderilir.
 *   - Hiç imza taşımayan model mesajı başka sağlayıcıdan (veya imzasız) gelmiştir: düşünce parçaları atılır, araç
 *     çağrılarına Google'ın başka modellerden aktarılan sohbetler için belgelediği "skip_thought_signature_validator"
 *     değeri eklenir (Gemini 3 o turdaki imzasız araç çağrılarını reddeder).
 *   - Gemma thinkingLevel ayarını desteklemez (400 döner); ona yalnızca includeThoughts gönderilir.
 */
export function buildGeminiRequest(model: AiModel, request: ChatRequest): object {
  const contents = request.contents.map((content) => {
    if (content.role !== 'model') return content;
    if (content.parts.some((p) => typeof p.thoughtSignature === 'string')) return content;
    const parts = content.parts
      .filter((p) => p.thought !== true)
      .map((p) => (p.functionCall ? { ...p, thoughtSignature: FOREIGN_SIGNATURE } : p));
    return { role: content.role, parts: parts.length ? parts : [{ text: '' }] };
  });
  return {
    systemInstruction: { parts: [{ text: request.systemInstruction }] },
    contents,
    tools: [{ functionDeclarations: request.tools }],
    generationConfig: {
      maxOutputTokens: request.maxOutputTokens,
      // Düşünme özeti arayüzde gösterilir
      thinkingConfig: model.supportsThinkingLevel
        ? { includeThoughts: true, thinkingLevel: request.thinkingLevel }
        : { includeThoughts: true },
    },
  };
}

const FOREIGN_SIGNATURE = 'skip_thought_signature_validator';

/** Akıştaki bir JSON parçasını sonuca ekler. Parçada hata varsa mesajını döndürür. */
function readChunk(json: string, result: GeminiResult, onDelta: (thought: boolean, text: string) => void): string | null {
  let chunk: Record<string, unknown>;
  try {
    chunk = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null; // bozuk satır: atla
  }
  if (!chunk || typeof chunk !== 'object') return null;

  const error = chunk.error as { message?: string } | undefined;
  if (error) return 'Yapay zekâ servisi hata verdi: ' + (error.message ?? 'bilinmeyen hata');

  // usageMetadata her parçada o ana kadarki toplamı verir; son gelen geçerlidir
  const usage = chunk.usageMetadata as Record<string, unknown> | undefined;
  if (usage) {
    result.tokens = {
      input: toInt(usage.promptTokenCount),
      cached: toInt(usage.cachedContentTokenCount),
      output: toInt(usage.candidatesTokenCount),
      thoughts: toInt(usage.thoughtsTokenCount),
    };
  }

  const candidate = (chunk.candidates as Record<string, unknown>[] | undefined)?.[0];
  if (!candidate) return null;
  if (typeof candidate.finishReason === 'string') result.finishReason = candidate.finishReason;
  const parts = (candidate.content as { parts?: unknown } | undefined)?.parts;
  if (!Array.isArray(parts)) return null;

  for (const item of parts) {
    if (!item || typeof item !== 'object') continue;
    const part = item as GeminiPart;
    const signature = typeof part.thoughtSignature === 'string' ? part.thoughtSignature : null;

    if (part.functionCall && typeof part.functionCall === 'object') {
      result.parts.push(part); // imzasıyla birlikte aynen saklanır
      result.functionCalls.push(part.functionCall as FunctionCall);
      continue;
    }

    const text = typeof part.text === 'string' ? part.text : null;
    if (text === null && signature === null) continue;
    const thought = part.thought === true;

    // Aynı türden art arda gelen metinler tek parçada birleşir (imzalı parça kapanmış sayılır)
    let last = result.parts.at(-1);
    const appendToLast =
      last !== undefined && typeof last.text === 'string' && last.thoughtSignature === undefined && (last.thought === true) === thought;
    if (appendToLast) {
      last!.text = (last!.text as string) + (text ?? '');
    } else {
      last = { text: text ?? '' };
      if (thought) last.thought = true;
      result.parts.push(last);
    }
    if (signature !== null) last!.thoughtSignature = signature;
    if (text) onDelta(thought, text);
  }
  return null;
}

function describeHttpError(status: number, responseText: string, result: GeminiResult): void {
  // 429: kota/dakika sınırı, 5xx: yoğunluk veya sunucu hatası, 404: model kaldırılmış
  result.retryable = status === 429 || status === 404 || status >= 500;
  if (status === 429) result.error = 'Bu modelin Gemini kullanım sınırı doldu.';
  else if (status >= 500) result.error = 'Bu model şu an çok yoğun.';
  else if (status === 404) result.error = 'Yapay zekâ modeli bulunamadı (AI_MODELS ayarını kontrol edin).';
  else if (status === 401 || status === 403 || responseText.includes('API_KEY'))
    result.error = 'Gemini API anahtarı geçersiz veya yetkisiz (GEMINI_API_KEY ayarı).';
  else result.error = `Yapay zekâ isteği reddedildi (HTTP ${status}).`;
}

const toInt = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0);
