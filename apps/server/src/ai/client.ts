import type { GeminiContent, GeminiResult } from './gemini';
import type { AiModel } from './models';

/** Bir aracın tanımı (Gemini functionDeclarations biçiminde; OpenAI uyumlu istemci kendisi çevirir). */
export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: { type: 'OBJECT'; properties: Record<string, { type: 'STRING'; description: string }>; required: string[] };
}

/**
 * Sağlayıcıdan bağımsız model isteği. Sohbet içeride Gemini'nin biçiminde tutulur (contents / parts, functionCall,
 * functionResponse); Groq ve Cerebras istemcisi bunu OpenAI biçimine çevirir. Böylece bir turun ortasında başka
 * sağlayıcının modeline geçilebilir.
 */
export interface ChatRequest {
  systemInstruction: string;
  contents: GeminiContent[];
  tools: ToolDeclaration[];
  maxOutputTokens: number;
  /** low | medium | high */
  thinkingLevel: string;
}

/** Akışlı model çağrısı yapan istemci. İstisna fırlatmaz; hata GeminiResult.error içindedir. */
export interface ChatClient {
  stream(
    model: AiModel,
    request: ChatRequest,
    onDelta: (thought: boolean, text: string) => void,
    signal: AbortSignal,
  ): Promise<GeminiResult>;
}

/** Zaman aşımı + kullanıcının durdurması için ortak denetleyici (ilk cevaba kadar ve iki parça arasında). */
export function streamController(timeoutSeconds: number, signal: AbortSignal) {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutSeconds * 1000);
  };
  const onCancel = () => controller.abort();
  signal.addEventListener('abort', onCancel);
  arm();
  return {
    signal: controller.signal,
    arm,
    abort: () => controller.abort(),
    get timedOut() {
      return timedOut;
    },
    dispose() {
      clearTimeout(timer);
      signal.removeEventListener('abort', onCancel);
    },
  };
}

/** Bağlantı hatası (istisna) olduğunda kullanıcıya gösterilecek metin. */
export function connectionError(cancelled: boolean, timedOut: boolean, gotParts: boolean): string {
  if (cancelled) return 'Durduruldu.';
  if (timedOut) return 'Yapay zekâ zamanında cevap vermedi.';
  return gotParts ? 'Yapay zekâ bağlantısı yarıda kesildi.' : 'Yapay zekâ servisine bağlanılamadı.';
}

/** SSE gövdesini satır satır okur; her "data:" satırı için onData çağrılır. onData true dönerse okuma biter. */
export async function readSse(body: ReadableStream<Uint8Array>, onActivity: () => void, onData: (data: string) => boolean) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onActivity();
    buffer += value;
    let newline: number;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line.startsWith('data:') && onData(line.slice(5).trim())) {
        await reader.cancel().catch(() => undefined);
        return;
      }
    }
  }
}
