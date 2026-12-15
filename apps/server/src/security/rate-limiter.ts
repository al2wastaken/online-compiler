/**
 * Basit "kayan pencere" hız sınırlayıcı: bir anahtar (IP, kullanıcı adı, e-posta) için belirli bir süre içinde en fazla
 * N isteğe izin verir. Bellekte tutulur (tek sunucu süreci).
 */
export class RateLimiter {
  private readonly history = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {}

  /** Yer varsa isteği kaydeder ve 0 döner; doluysa kaç ms sonra tekrar denenebileceğini döner. */
  tryAcquire(key: string): number {
    const times = this.prune(key, Date.now());
    if (times.length >= this.maxRequests) return this.retryAfter(times);
    times.push(Date.now());
    this.history.set(key, times);
    this.cleanup();
    return 0;
  }

  /**
   * Kaydetmeden kontrol eder: sınır doluysa beklenecek süre (ms), değilse 0. Yalnızca başarısız denemelerin
   * sayıldığı durumlar içindir (önce isLimited, deneme başarısız olursa record).
   */
  isLimited(key: string): number {
    const times = this.prune(key, Date.now());
    return times.length >= this.maxRequests ? this.retryAfter(times) : 0;
  }

  record(key: string): void {
    const times = this.prune(key, Date.now());
    times.push(Date.now());
    this.history.set(key, times);
    this.cleanup();
  }

  reset(key: string): void {
    this.history.delete(key);
  }

  private prune(key: string, now: number): number[] {
    const times = this.history.get(key) ?? [];
    while (times.length > 0 && now - times[0]! >= this.windowMs) times.shift();
    return times;
  }

  private retryAfter(times: number[]): number {
    return Math.max(1, this.windowMs - (Date.now() - times[0]!));
  }

  /** Harita sınırsız büyümesin: ara sıra süresi geçmiş anahtarları at. */
  private cleanup(): void {
    if (this.history.size <= 1000) return;
    const now = Date.now();
    for (const [key, times] of this.history) {
      if (times.length === 0 || now - times[times.length - 1]! >= this.windowMs) this.history.delete(key);
    }
  }
}

/** "3 dakika" gibi kullanıcıya gösterilecek bekleme süresi. */
export function minutesText(ms: number): string {
  return `${Math.ceil(ms / 60_000)} dakika`;
}
