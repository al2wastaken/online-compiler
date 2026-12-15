import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Cloudflare Turnstile ("robot değilim"). Kayıt ve şifre sıfırlama formlarında toplu sahte hesap açmaya (ve bu
 * hesaplarla AI kotasını katlamaya) karşı kullanılır. Site anahtarı yoksa kapalıdır.
 */
export class Turnstile {
  constructor(
    private readonly config: Config,
    private readonly log: FastifyBaseLogger,
  ) {}

  get siteKey(): string | null {
    return this.config.TURNSTILE_SITE_KEY ?? null;
  }

  /** Tarayıcıdaki pencerenin ürettiği jetonu doğrular. Sorun yoksa null, varsa kullanıcıya gösterilecek mesaj. */
  async verify(token: string | undefined, ip: string): Promise<string | null> {
    if (!this.siteKey) return null;
    if (!this.config.TURNSTILE_SECRET) {
      this.log.error('Turnstile site anahtarı var ama TURNSTILE_SECRET yok.');
      return 'Doğrulama şu an yapılamıyor. Lütfen daha sonra tekrar deneyin.';
    }
    if (!token || token.length > 2048) return 'Lütfen "robot değilim" doğrulamasını tamamlayın.';
    try {
      const response = await fetch(VERIFY_URL, {
        method: 'POST',
        body: new URLSearchParams({ secret: this.config.TURNSTILE_SECRET, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(10_000),
      });
      const result = (await response.json()) as { success?: boolean };
      return result.success === true ? null : 'Doğrulama başarısız oldu veya süresi doldu. Lütfen tekrar deneyin.';
    } catch (error) {
      this.log.error({ err: error }, "Turnstile doğrulamasına ulaşılamadı");
      return 'Doğrulama şu an yapılamıyor. Lütfen birkaç saniye sonra tekrar deneyin.';
    }
  }
}
