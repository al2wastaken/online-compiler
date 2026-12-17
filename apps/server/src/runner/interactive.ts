import type { Duplex } from 'node:stream';
import { normalizeNewLines } from './archive';

export interface InteractiveHandlers {
  onStdout(text: string): void;
  onStderr(text: string): void;
  /** "Sırada bekleniyor…", "Derleniyor…", "Çalışıyor" gibi durum metinleri. */
  onStatus(text: string): void;
  onCompileFinished(output: string, failed: boolean): void;
}

/**
 * Terminal oturumu ile runner arasındaki köprü. Kullanıcının yazdıkları write() ile programın stdin'ine gider;
 * program henüz başlamadıysa sıraya alınır. end() stdin'i kapatır (EOF, Ctrl+D), stop() programı durdurur.
 */
export class InteractiveSession {
  private stream: Duplex | null = null;
  private readonly pending: string[] = [];
  private ended = false;
  private eofSupported = true;
  private stopListener: (() => void) | null = null;
  stopRequested = false;

  constructor(readonly handlers: InteractiveHandlers) {}

  write(text: string): void {
    if (this.ended) return;
    if (this.stream) this.stream.write(Buffer.from(normalizeNewLines(text), 'utf8'));
    else this.pending.push(text);
  }

  /** stdin'i kapatır: program EOF alır. */
  end(): void {
    if (this.ended) return;
    this.ended = true;
    // Windows'ta Docker'a named pipe ile bağlanılıyorsa yarım kapatma desteklenmez; bağlantıyı kapatmak çıktıyı da
    // keserdi. Bu durumda EOF gönderilmez (yalnızca geliştirme ortamını etkiler; sunucu Unix soketi kullanır).
    if (this.stream && this.eofSupported) this.stream.end();
  }

  stop(): void {
    this.stopRequested = true;
    this.stopListener?.();
  }

  /** @internal Runner program başlayınca çağırır. */
  attach(stream: Duplex, eofSupported: boolean, onStop: () => void): void {
    this.stream = stream;
    this.eofSupported = eofSupported;
    this.stopListener = onStop;
    for (const text of this.pending.splice(0)) stream.write(Buffer.from(normalizeNewLines(text), 'utf8'));
    if (this.ended && eofSupported) stream.end();
  }

  /** @internal Program bitince çağrılır. */
  detach(): void {
    this.stream = null;
    this.stopListener = null;
    this.ended = true;
  }

  /** @internal Durdurma isteğini dinleyen (derleme sırasında konteyneri öldürmek için). */
  onStop(listener: (() => void) | null): void {
    this.stopListener = listener;
  }
}
