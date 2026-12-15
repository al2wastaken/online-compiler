import { randomBytes } from 'node:crypto';

/**
 * Bir AI Chat cevabının görünen parçası. Türler:
 *   thought : modelin düşünme özeti (akarak büyür)
 *   text    : cevap metni, Markdown (akarak büyür)
 *   tool    : araç adımı (dosya yazıldı, program çalıştırıldı ...); detail çıktı/ayrıntı, status write|delete|run|ok|error
 *   info / error : bilgi ve hata satırları (model değişti, bütçe bitti ...)
 */
export interface ChatBlock {
  type: 'thought' | 'text' | 'tool' | 'info' | 'error';
  text: string;
  detail: string | null;
  status: string | null;
}

export type JobState = 'running' | 'done' | 'failed' | 'cancelled';

export interface JobSnapshot {
  state: JobState;
  /** Gönderilen blokların ilkinin indeksi: tarayıcı kendi listesini bu indeksten itibaren değiştirir. */
  offset: number;
  blocks: ChatBlock[];
  error?: string;
  result?: unknown;
}

/**
 * Arka planda süren bir AI Chat turu (kullanıcının bir mesajına verilen cevap). Bir tur birkaç Gemini çağrısı ve
 * program çalıştırması sürebildiği için tek HTTP isteğinde beklenmez: POST /api/ai/send turu başlatır, tarayıcı
 * GET /api/ai/jobs/:id/events (SSE) ile blokları canlı alır; bağlantı koparsa kaldığı yerden yeniden bağlanır.
 *
 * Turlar yalnızca bellekte tutulur; kalıcı kayıt tur bitince veritabanına yazılan mesajdır. Kimlik 128 bit
 * rastgeledir; giriş yapmış kullanıcının turunu başka bir hesap göremez.
 */
export class ChatJob {
  readonly id = randomBytes(16).toString('hex');
  readonly created = Date.now();
  state: JobState = 'running';
  /** "Durdur" dendi veya sunucu kapanıyor; agent bir sonraki fırsatta durur. */
  readonly abort = new AbortController();

  private readonly blocks: ChatBlock[] = [];
  /** Akan blok kapandı mı (araç adımı veya yeni model çağrısı gelince kapanır) */
  private lastClosed = true;
  private result: unknown = null;
  private error: string | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly userId: number | null,
    /** Giriş yapmamış kullanıcıda aynı anda tek tur sınırı için IP adresi. */
    readonly ownerIp: string,
  ) {}

  get cancelRequested(): boolean {
    return this.abort.signal.aborted;
  }

  requestCancel(): void {
    this.abort.abort();
  }

  /** Blok veya durum değişince çağrılır (SSE bağlantıları). Aboneliği kaldıran fonksiyonu döndürür. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /** Akan metni (düşünce veya cevap) son bloğa ekler; tür değiştiyse yeni blok açar. */
  appendDelta(type: 'thought' | 'text', text: string): void {
    const last = this.blocks.at(-1);
    if (!last || this.lastClosed || last.type !== type) {
      this.blocks.push({ type, text, detail: null, status: null });
      this.lastClosed = false;
    } else {
      last.text += text;
    }
    this.changed();
  }

  /** Kapalı bir blok ekler (araç adımı, bilgi, hata) ve indeksini döndürür. */
  addBlock(type: ChatBlock['type'], text: string, detail: string | null = null, status: string | null = null): number {
    this.blocks.push({ type, text, detail, status });
    this.lastClosed = true;
    this.changed();
    return this.blocks.length - 1;
  }

  /** Var olan bir bloğu günceller (ör. "çalıştırılıyor…" → "hatasız bitti"). */
  updateBlock(index: number, text: string, detail: string | null, status: string | null): void {
    const block = this.blocks[index];
    if (!block) return;
    Object.assign(block, { text, detail, status });
    this.changed();
  }

  /** Yeni bir model çağrısı başlarken akan blok kapanır (düşünceler karışmasın). */
  closeLast(): void {
    this.lastClosed = true;
  }

  /** Kaydedilecek adımlar: tüm bloklar. */
  steps(): ChatBlock[] {
    return this.blocks.map((b) => ({ ...b }));
  }

  finish(state: 'done' | 'cancelled', result: unknown): void {
    this.lastClosed = true;
    this.result = result;
    this.state = state;
    this.changed();
  }

  fail(error: string): void {
    this.error = error;
    this.state = 'failed';
    this.changed();
  }

  /**
   * since: tarayıcının elindeki blok sayısı. Son blok hâlâ büyüyor olabileceği için bir önceki bloktan itibaren
   * gönderilir ("offset" tarayıcıya nereden değiştireceğini söyler).
   */
  snapshot(since: number): JobSnapshot {
    const offset = Math.max(0, Math.min(since - 1, this.blocks.length));
    const snapshot: JobSnapshot = { state: this.state, offset, blocks: this.blocks.slice(offset).map((b) => ({ ...b })) };
    if (this.error !== null) snapshot.error = this.error;
    if (this.result !== null) snapshot.result = this.result;
    return snapshot;
  }

  get blockCount(): number {
    return this.blocks.length;
  }
}

/** Biten turun sonucu bu kadar süre sorgulanabilir; sonra silinir. */
const KEEP_MS = 15 * 60_000;

/** Süren ve yeni biten AI Chat turları (bellekte). */
export class ChatJobs {
  private readonly jobs = new Map<string, ChatJob>();

  /** Turu arka planda başlatır. work istisna fırlatırsa tur "failed" olur. */
  start(job: ChatJob, work: () => Promise<void>, onError: (error: unknown) => void): void {
    this.removeOld();
    this.jobs.set(job.id, job);
    void work().catch((error: unknown) => {
      onError(error);
      if (job.state === 'running') job.fail('Beklenmeyen bir sunucu hatası oluştu. Tekrar deneyin.');
    });
  }

  /** Turu bulur. Giriş yapmış kullanıcının turu yalnızca aynı hesaptan görülebilir. */
  find(id: string, userId: number | null): ChatJob | null {
    const job = this.jobs.get(id);
    return job && job.userId === userId ? job : null;
  }

  /** Aynı kullanıcının (giriş yoksa aynı IP'nin) süren bir turu var mı (aynı anda yalnızca bir tur). */
  hasRunning(userId: number | null, ip: string): boolean {
    for (const job of this.jobs.values()) {
      if (job.state === 'running' && job.userId === userId && (userId !== null || job.ownerIp === ip)) return true;
    }
    return false;
  }

  /** Sunucu kapanırken süren turları durdurur. */
  cancelAll(): void {
    for (const job of this.jobs.values()) if (job.state === 'running') job.requestCancel();
  }

  private removeOld(): void {
    const limit = Date.now() - KEEP_MS;
    for (const [id, job] of this.jobs) if (job.created < limit && job.state !== 'running') this.jobs.delete(id);
  }
}
