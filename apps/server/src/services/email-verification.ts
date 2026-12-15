import type { AppContext } from '../context';
import { hashCode, newSalt, randomCode, verifyCode } from '../security/crypto';
import { minutesText } from '../security/rate-limiter';
import { UserRepository } from './users';

export const CODE_MINUTES = 15;
export const MAX_ATTEMPTS = 5;
export const RESEND_SECONDS = 60;

/**
 * E-posta doğrulama.
 *  - 6 haneli kod e-postayla gönderilir; veritabanında PBKDF2 özeti durur. 15 dk geçerli, doğrulanınca silinir.
 *  - Bir kod için en fazla 5 deneme; sonra kod silinir.
 *  - Yeni kod en erken 60 sn sonra; ayrıca kullanıcı başına saatte EMAIL_SEND_LIMIT_PER_HOUR kod.
 *  - Google'ın "email_verified" dediği adres kodsuz doğrulanmış sayılır.
 */
export class EmailVerification {
  private readonly users: UserRepository;

  constructor(private readonly ctx: AppContext) {
    this.users = new UserRepository(ctx.db);
  }

  async pendingCode(userId: number) {
    return this.ctx.db.selectFrom('email_codes').selectAll().where('user_id', '=', userId).executeTakeFirst();
  }

  /** Kayıtlı adrese yeni kod gönderir. Hata yoksa error null. loggedOnly: SMTP yok, kod günlüğe yazıldı. */
  async sendCode(userId: number, email: string): Promise<{ error: string | null; loggedOnly: boolean }> {
    const { db, mailer, limits, log } = this.ctx;
    const previous = await this.pendingCode(userId);
    if (previous) {
      const wait = RESEND_SECONDS - (Date.now() - previous.sent_at.getTime()) / 1000;
      if (wait > 0) return { error: `Yeni kod istemek için ${Math.ceil(wait)} saniye bekleyin.`, loggedOnly: false };
    }
    if (!mailer.available) {
      log.error('E-posta doğrulama kodu gönderilemedi: SMTP ayarlı değil (SMTP_HOST, SMTP_FROM).');
      return {
        error: 'Doğrulama e-postası gönderilemiyor: sunucuda e-posta ayarları yapılmamış. Lütfen site yöneticisine bildirin.',
        loggedOnly: false,
      };
    }
    const retry = limits.emailSend.tryAcquire(`eposta:${userId}`);
    if (retry) return { error: `Çok fazla kod istendi. ${minutesText(retry)} sonra tekrar deneyin.`, loggedOnly: false };

    const code = randomCode();
    const salt = newSalt();
    const now = new Date();
    const values = {
      email,
      code_hash: await hashCode(code, salt),
      code_salt: salt,
      attempts: 0,
      sent_at: now,
      expires_at: new Date(now.getTime() + CODE_MINUTES * 60_000),
    };
    await db
      .insertInto('email_codes')
      .values({ user_id: userId, ...values })
      .onConflict((oc) => oc.column('user_id').doUpdateSet(values))
      .execute();

    try {
      const { loggedOnly } = await mailer.sendCode(
        email,
        `Online Compiler doğrulama kodunuz: ${code}`,
        'Merhaba,\n\nOnline Compiler hesabınızın e-posta adresini doğrulamak için kodunuz:\n\n' +
          `    ${code}\n\n` +
          `Kod ${CODE_MINUTES} dakika geçerlidir ve yalnızca bir kez kullanılabilir. Kodu kimseyle paylaşmayın.\n\n` +
          'Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; hesabınızda bir değişiklik yapılmaz.',
        code,
        'e-posta doğrulama',
      );
      log.info(`Doğrulama kodu gönderildi (kullanıcı ${userId}).`);
      return { error: null, loggedOnly };
    } catch (error) {
      // Gönderilemeyen kod beklemede kalmasın (hemen tekrar istenebilsin)
      await db.deleteFrom('email_codes').where('user_id', '=', userId).execute();
      log.error({ err: error }, `Doğrulama e-postası gönderilemedi (kullanıcı ${userId})`);
      return { error: 'Doğrulama e-postası gönderilemedi. Adresi kontrol edip biraz sonra tekrar deneyin.', loggedOnly: false };
    }
  }

  /** Girilen kodu kontrol eder. Doğruysa adres doğrulanır ve null döner; değilse hata mesajı. */
  async checkCode(userId: number, currentEmail: string, input: string): Promise<string | null> {
    const { db } = this.ctx;
    const pending = await this.pendingCode(userId);
    const remove = () => db.deleteFrom('email_codes').where('user_id', '=', userId).execute();
    if (!pending) return 'Geçerli bir kod yok. "Yeni kod gönder" ile yeni kod isteyin.';
    if (pending.email !== currentEmail) {
      await remove();
      return 'Bu kod önceki adresiniz içindi. Yeni kod isteyin.';
    }
    if (pending.expires_at.getTime() <= Date.now()) {
      await remove();
      return `Kodun süresi doldu (${CODE_MINUTES} dakika). "Yeni kod gönder" ile yeni kod isteyin.`;
    }
    // Önce deneme hakkı ayrılır, sonra kod kontrol edilir (aynı anda çok deneme yapılamasın)
    const attempt = await db
      .updateTable('email_codes')
      .set((eb) => ({ attempts: eb('attempts', '+', 1) }))
      .where('user_id', '=', userId)
      .where('attempts', '<', MAX_ATTEMPTS)
      .returning('attempts')
      .executeTakeFirst();
    if (!attempt) {
      await remove();
      return 'Bu kod için çok fazla hatalı deneme yapıldı. Yeni kod isteyin.';
    }
    const digits = input.replace(/\s/g, '');
    const correct = /^\d{6}$/.test(digits) && (await verifyCode(digits, pending.code_salt, pending.code_hash));
    if (!correct) {
      const left = MAX_ATTEMPTS - attempt.attempts;
      if (left <= 0) {
        await remove();
        return 'Kod hatalı. Deneme hakkınız bitti; yeni kod isteyin.';
      }
      return `Kod hatalı. Kalan deneme: ${left}.`;
    }
    if (!(await this.users.markVerified(userId, currentEmail))) {
      return 'Bu adres bu sırada başka bir hesapta doğrulandı. Farklı bir adres girin.';
    }
    this.ctx.log.info(`E-posta adresi doğrulandı (kullanıcı ${userId}).`);
    return null;
  }
}
