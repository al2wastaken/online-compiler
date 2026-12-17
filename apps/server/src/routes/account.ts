import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { requireUser, signOut } from '../http/auth';
import { badRequest, conflict, notFound, tooMany } from '../http/errors';
import { verifyPassword } from '../security/password';
import { minutesText } from '../security/rate-limiter';
import { SESSION_COOKIE } from '../security/sessions';
import { normalizeEmail, UserRepository } from '../services/users';

/** Hesabım: bilgiler, e-posta değiştirme, Google bağlantısını kaldırma, veri dışa aktarma, hesap silme. */
export function accountRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const users = new UserRepository(ctx.db);

  /**
   * Şifreyi doğrular. Hatalı denemeler giriş sayfasıyla aynı "kullanıcı adı başına" sayaca yazılır; sınır doluysa
   * doğru şifre de kabul edilmez (açık bırakılmış bir oturumda şifre tahmin edilemesin).
   */
  async function checkPassword(request: FastifyRequest, password: string): Promise<void> {
    const user = requireUser(request);
    const key = `login:${user.username.toLowerCase()}`;
    const locked = ctx.limits.loginFail.isLimited(key);
    if (locked) throw tooMany(`Çok fazla hatalı şifre denemesi. ${minutesText(locked)} sonra tekrar deneyin.`);
    const row = await users.findById(user.id);
    if (row && (await verifyPassword(row.password_hash, password)).valid) return;
    ctx.limits.loginFail.record(key);
    throw badRequest('Şifre hatalı.', 'wrong_password');
  }

  return async (app) => {
    app.get('/', async (request) => {
      const user = requireUser(request);
      const info = await users.accountInfo(user.id);
      if (!info) throw notFound();
      return { ...info, googleAvailable: ctx.google.enabled || info.hasGoogle };
    });

    /** E-posta adresini değiştirir (şifre sorulur). Yeni adres doğrulanana kadar hesap doğrulanmamış sayılır. */
    app.post(
      '/email',
      { schema: { body: z.object({ email: z.string().max(300), password: z.string().max(1000) }) } },
      async (request) => {
        const user = requireUser(request);
        const email = normalizeEmail(request.body.email);
        if (!email) throw badRequest('Geçerli bir e-posta adresi girin (ör. ad@ornek.com).');
        await checkPassword(request, request.body.password);
        const status = await users.emailStatus(user.id);
        if (status?.verified && status.email === email) throw badRequest('Bu adres zaten hesabınızın doğrulanmış adresi.');
        if (await users.isVerifiedByOther(email, user.id)) throw conflict('Bu e-posta adresi başka bir hesapta kayıtlı.');
        await users.setUnverifiedEmail(user.id, email);
        ctx.sessions.invalidate(request.cookies[SESSION_COOKIE]);
        return { ok: true }; // kod e-posta doğrulama sayfasında gönderilir
      },
    );

    app.post('/google/unlink', { schema: { body: z.object({ password: z.string().max(1000) }) } }, async (request) => {
      const user = requireUser(request);
      await checkPassword(request, request.body.password);
      await users.unlinkGoogle(user.id);
      return { ok: true };
    });

    /** Kişisel verilerin JSON olarak indirilmesi. */
    app.get('/export', async (request, reply) => {
      const user = requireUser(request);
      const data = await users.exportData(user.id);
      const date = new Date().toISOString().slice(0, 10);
      reply.header('Content-Disposition', `attachment; filename="onlinecompiler-verilerim-${date}.json"`);
      return data;
    });

    app.post(
      '/delete',
      { schema: { body: z.object({ password: z.string().max(1000), confirm: z.literal(true) }) } },
      async (request, reply) => {
        const user = requireUser(request);
        await checkPassword(request, request.body.password);
        await ctx.db.transaction().execute(async (trx) => {
          await ctx.sessions.deleteAllForUser(user.id, trx);
          await trx.deleteFrom('users').where('id', '=', user.id).execute();
        });
        request.log.info(`Hesap silindi (kullanıcı ${user.id}).`);
        await signOut(ctx, request, reply);
        return { ok: true };
      },
    );
  };
}
