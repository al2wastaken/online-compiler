import nodemailer, { type Transporter } from 'nodemailer';
import type { FastifyBaseLogger } from 'fastify';
import { isDevelopment, type Config } from '../config';

/**
 * E-posta gönderimi (SMTP). Ayarlı değilse: geliştirmede kodlar günlüğe yazılır (deneyebilmek için), yayında
 * gönderim hata verir ve kullanıcıya anlaşılır bir mesaj gösterilir.
 */
export class Mailer {
  private readonly transporter: Transporter | null;

  constructor(
    private readonly config: Config,
    private readonly log: FastifyBaseLogger,
  ) {
    this.transporter =
      config.SMTP_HOST && config.SMTP_FROM
        ? nodemailer.createTransport({
            host: config.SMTP_HOST,
            port: config.SMTP_PORT,
            secure: config.SMTP_SECURE,
            ...(config.SMTP_USER ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD ?? '' } } : {}),
          })
        : null;
  }

  get configured(): boolean {
    return this.transporter !== null;
  }

  /** E-posta gönderilebilir mi (veya geliştirmede günlüğe yazılabilir mi)? */
  get available(): boolean {
    return this.configured || isDevelopment(this.config);
  }

  /**
   * Kod içeren postayı gönderir. SMTP yoksa (yalnızca geliştirmede) kodu günlüğe yazar ve true döner (loggedOnly).
   * Gönderim hatasında istisna fırlatır.
   */
  async sendCode(to: string, subject: string, body: string, code: string, purpose: string): Promise<{ loggedOnly: boolean }> {
    if (!this.transporter) {
      this.log.info(`[GELİŞTİRME] SMTP ayarlı değil. ${to} için ${purpose} kodu: ${code}`);
      return { loggedOnly: true };
    }
    await this.transporter.sendMail({
      from: this.config.SMTP_FROM,
      to,
      subject,
      text: `${body}\n\nOnline Compiler\n${new URL(this.config.PUBLIC_URL).origin}\n`,
    });
    return { loggedOnly: false };
  }
}
