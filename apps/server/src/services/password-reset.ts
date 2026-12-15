import type { AppContext } from '../context';
import { hashCode, newSalt, randomCode, randomToken, sha256Hex, verifyCode } from '../security/crypto';
import { hashPassword, passwordLengthError } from '../security/password';
import { minutesText } from '../security/rate-limiter';

export const CODE_MINUTES = 15;
export const TOKEN_MINUTES = 15;
export const MAX_ATTEMPTS = 5;

const GENERIC_ERROR = 'Kod hatalı veya süresi dolmuş. Gerekirse "Yeni kod iste" ile yeni kod isteyin.';
const DUMMY_SALT = Buffer.alloc(16);

/**
 * E-posta koduyla şifre sıfırlama ve değiştirme (giriş yapmış kullanıcı da aynı yoldan geçer; mevcut şifre yeterli
 * sayılmaz). Adımlar:
 *   1. Kod: hesabın DOĞRULANMIŞ adresine 6 haneli kod (15 dk, 5 deneme). Giriş yapılmamışsa adres kullanıcıdan
 *      alınır; adres kayıtlı olsun olmasın aynı cevap verilir, bekleme ve saatlik sınır da adres başına tutulur.
 *   2. Kod doğruysa silinir, yerine 32 baytlık jeton verilir (15 dk; veritabanında SHA-256 özeti).
 *   3. Yeni şifre jetonla yazılır; kullanıcının bütün oturumları kapatılır.
 * E-posta doğrulama kodlarından ayrı tablo kullanılır: biri diğerinin yerine geçemez.
 */
export class PasswordReset {
  constructor(private readonly ctx: AppContext) {}

  findByVerifiedEmail(email: string) {
    return this.ctx.db
      .selectFrom('users')
      .select(['id', 'username'])
      .where('email', '=', email)
      .where('email_verified', '=', true)
      .executeTakeFirst();
  }

  /**
   * Kod ister. userId verilirse (giriş yapılmış) doğrudan o kullanıcıya; verilmezse adres kayıtlı ve doğrulanmışsa
   * gönderilir, değilse hiçbir şey gönderilmez ama aynı cevap döner.
   */
  async requestCode(email: string, userId?: number): Promise<{ error: string | null; loggedOnly: boolean }> {
    const { mailer, limits, log } = this.ctx;
    if (!mailer.available) {
      log.error('Şifre sıfırlama kodu gönderilemedi: SMTP ayarlı değil.');
      return { error: 'E-posta gönderilemiyor: sunucuda e-posta ayarları yapılmamış. Lütfen site yöneticisine bildirin.', loggedOnly: false };
    }
    const wait = limits.emailWait.tryAcquire(`sifre:${email}`);
    if (wait) return { error: `Yeni kod istemek için ${Math.ceil(wait / 1000)} saniye bekleyin.`, loggedOnly: false };
    const retry = limits.emailSend.tryAcquire(`sifre:${email}`);
    if (retry) return { error: `Çok fazla kod istendi. ${minutesText(retry)} sonra tekrar deneyin.`, loggedOnly: false };

    const id = userId ?? (await this.findByVerifiedEmail(email))?.id;
    if (id === undefined) {
      log.info('Şifre sıfırlama kodu istendi ama adres kayıtlı/doğrulanmış değil; kod gönderilmedi.');
      return { error: null, loggedOnly: !mailer.configured };
    }
    return this.send(id, email);
  }

  /**
   * Kodu kontrol eder; doğruysa jeton döner. detailed = false (giriş yapılmamış) iken hatalar tek mesajla verilir:
   * kalan deneme sayısı gibi bilgiler adresin kayıtlı olup olmadığını ele vermesin.
   */
  async checkCode(email: string, input: string, detailed: boolean): Promise<{ token: string | null; error: string | null }> {
    const { db } = this.ctx;
    const fail = (message: string) => ({ token: null, error: detailed ? message : GENERIC_ERROR });
    const digits = input.replace(/\s/g, '');
    const user = await this.findByVerifiedEmail(email);
    const pending = user
      ? await db.selectFrom('password_codes').selectAll().where('user_id', '=', user.id).executeTakeFirst()
      : undefined;
    if (!user || !pending || !pending.code_hash || !pending.code_salt || pending.email !== email) {
      await hashCode(digits, DUMMY_SALT); // kayıtlı adresle aynı sürede cevap ver
      return fail('Geçerli bir kod yok. "Yeni kod iste" ile yeni kod isteyin.');
    }
    const remove = () => db.deleteFrom('password_codes').where('user_id', '=', user.id).execute();
    if (pending.expires_at.getTime() <= Date.now()) {
      await remove();
      return fail(`Kodun süresi doldu (${CODE_MINUTES} dakika). Yeni kod isteyin.`);
    }
    const attempt = await db
      .updateTable('password_codes')
      .set((eb) => ({ attempts: eb('attempts', '+', 1) }))
      .where('user_id', '=', user.id)
      .where('attempts', '<', MAX_ATTEMPTS)
      .where('code_hash', 'is not', null)
      .returning('attempts')
      .executeTakeFirst();
    if (!attempt) {
      await remove();
      return fail('Bu kod için çok fazla hatalı deneme yapıldı. Yeni kod isteyin.');
    }
    const correct = /^\d{6}$/.test(digits) && (await verifyCode(digits, pending.code_salt, pending.code_hash));
    if (!correct) {
      const left = MAX_ATTEMPTS - attempt.attempts;
      if (left <= 0) await remove();
      return fail(left <= 0 ? 'Kod hatalı. Deneme hakkınız bitti; yeni kod isteyin.' : `Kod hatalı. Kalan deneme: ${left}.`);
    }
    // Kod tek kullanımlık: yerine jeton (aynı anda iki doğru deneme yarışında yalnızca biri kazanır)
    const token = randomToken();
    const exchanged = await db
      .updateTable('password_codes')
      .set({
        code_hash: null,
        code_salt: null,
        token_hash: sha256Hex(token),
        token_expires_at: new Date(Date.now() + TOKEN_MINUTES * 60_000),
      })
      .where('user_id', '=', user.id)
      .where('code_hash', 'is not', null)
      .executeTakeFirst();
    if (Number(exchanged.numUpdatedRows) !== 1) return fail('Bu kod zaten kullanıldı. Yeni kod isteyin.');
    this.ctx.log.info(`Şifre sıfırlama kodu doğrulandı (kullanıcı ${user.id}).`);
    return { token, error: null };
  }

  /**
   * Yeni şifreyi jetonla yazar ve kullanıcının bütün oturumlarını kapatır (aynı işlemde).
   * Başarılıysa kullanıcıyı, değilse hata mesajını döndürür.
   */
  async reset(email: string, token: string, newPassword: string): Promise<{ user: { id: number; username: string } | null; error: string | null }> {
    const lengthError = passwordLengthError(newPassword);
    if (lengthError) return { user: null, error: lengthError };
    const expired = `Doğrulamanın süresi doldu (${TOKEN_MINUTES} dakika) veya geçersiz. Baştan yeni kod isteyin.`;
    const user = await this.findByVerifiedEmail(email);
    if (!user || !/^[0-9a-f]{64}$/.test(token)) return { user: null, error: expired };
    const passwordHash = await hashPassword(newPassword);
    const ok = await this.ctx.db.transaction().execute(async (trx) => {
      const used = await trx
        .deleteFrom('password_codes')
        .where('user_id', '=', user.id)
        .where('token_hash', '=', sha256Hex(token))
        .where('token_expires_at', '>', new Date())
        .executeTakeFirst();
      if (Number(used.numDeletedRows) !== 1) return false;
      await trx.updateTable('users').set({ password_hash: passwordHash }).where('id', '=', user.id).execute();
      await this.ctx.sessions.deleteAllForUser(user.id, trx);
      return true;
    });
    if (!ok) return { user: null, error: expired };
    this.ctx.limits.loginFail.reset(`login:${user.username.toLowerCase()}`);
    this.ctx.log.info(`Şifre e-posta koduyla değiştirildi; tüm oturumlar kapatıldı (kullanıcı ${user.id}).`);
    return { user, error: null };
  }

  private async send(userId: number, email: string): Promise<{ error: string | null; loggedOnly: boolean }> {
    const { db, mailer, limits, log } = this.ctx;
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
      token_hash: null,
      token_expires_at: null,
    };
    await db
      .insertInto('password_codes')
      .values({ user_id: userId, ...values })
      .onConflict((oc) => oc.column('user_id').doUpdateSet(values))
      .execute();
    try {
      const { loggedOnly } = await mailer.sendCode(
        email,
        `Online Compiler şifre sıfırlama kodunuz: ${code}`,
        'Merhaba,\n\nOnline Compiler hesabınızın şifresini değiştirmek için kodunuz:\n\n' +
          `    ${code}\n\n` +
          `Kod ${CODE_MINUTES} dakika geçerlidir ve yalnızca bir kez kullanılabilir. Kodu kimseyle paylaşmayın.\n` +
          'Şifreniz değişince hesabınızdaki bütün oturumlar kapatılır.\n\n' +
          'Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.',
        code,
        'şifre sıfırlama',
      );
      log.info(`Şifre sıfırlama kodu gönderildi (kullanıcı ${userId}).`);
      return { error: null, loggedOnly };
    } catch (error) {
      await db.deleteFrom('password_codes').where('user_id', '=', userId).execute();
      limits.emailWait.reset(`sifre:${email}`); // gönderilemedi: hemen tekrar denenebilsin
      log.error({ err: error }, `Şifre sıfırlama e-postası gönderilemedi (kullanıcı ${userId})`);
      return { error: 'E-posta gönderilemedi. Biraz sonra tekrar deneyin.', loggedOnly: false };
    }
  }
}
