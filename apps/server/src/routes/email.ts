import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { isDevelopment } from '../config';
import type { AppContext } from '../context';
import { requireUser } from '../http/auth';
import { badRequest, conflict, notFound } from '../http/errors';
import { SESSION_COOKIE } from '../security/sessions';
import { CODE_MINUTES, EmailVerification, MAX_ATTEMPTS } from '../services/email-verification';
import { normalizeEmail, UserRepository } from '../services/users';

/**
 * E-posta adresi belirleme ve doğrulama (eski EpostaDogrula.aspx). Doğrulanmış adres yalnızca hesap sayfasından,
 * şifreyle değiştirilir.
 */
export function emailRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const users = new UserRepository(ctx.db);
  const verification = new EmailVerification(ctx);

  return async (app) => {
    app.get('/status', async (request) => {
      const user = requireUser(request);
      const status = await users.emailStatus(user.id);
      if (!status) throw notFound();
      const pending = await verification.pendingCode(user.id);
      const codeActive =
        !!pending && pending.email === status.email && pending.expires_at.getTime() > Date.now() && pending.attempts < MAX_ATTEMPTS;
      return {
        email: status.email,
        verified: status.verified,
        googleEmail: status.googleEmail,
        codeMinutes: CODE_MINUTES,
        pendingCode: codeActive ? { sentAt: pending.sent_at.toISOString(), attemptsLeft: MAX_ATTEMPTS - pending.attempts } : null,
        // Geliştirmede SMTP yoksa kodun nereye gittiği anlaşılsın
        devLogOnly: !ctx.mailer.configured && isDevelopment(ctx.config),
      };
    });

    app.post('/send', async (request) => {
      const user = requireUser(request);
      const status = await users.emailStatus(user.id);
      if (!status?.email) throw badRequest('Önce bir e-posta adresi girin.');
      if (status.verified) throw badRequest('E-posta adresiniz zaten doğrulanmış.');
      const { error, loggedOnly } = await verification.sendCode(user.id, status.email);
      if (error) throw badRequest(error);
      return { ok: true, loggedOnly };
    });

    app.post('/verify', { schema: { body: z.object({ code: z.string().max(20) }) } }, async (request) => {
      const user = requireUser(request);
      const status = await users.emailStatus(user.id);
      if (!status?.email) throw badRequest('Önce bir e-posta adresi girin.');
      if (status.verified) return { ok: true };
      const error = await verification.checkCode(user.id, status.email, request.body.code);
      if (error) throw badRequest(error);
      ctx.sessions.invalidate(request.cookies[SESSION_COOKIE]);
      return { ok: true };
    });

    /** Adres belirleme / değiştirme (yalnızca adres henüz doğrulanmamışken). Kaydedilince kod gönderilir. */
    app.post('/address', { schema: { body: z.object({ email: z.string().max(300) }) } }, async (request) => {
      const user = requireUser(request);
      const status = await users.emailStatus(user.id);
      if (!status) throw notFound();
      if (status.verified) throw badRequest('Doğrulanmış adres yalnızca Hesabım sayfasından değiştirilebilir.');
      const email = normalizeEmail(request.body.email);
      if (!email) throw badRequest('Geçerli bir e-posta adresi girin (ör. ad@ornek.com).');
      if (email === status.email) throw badRequest('Bu adres zaten kayıtlı. Kodu girin veya "Yeni kod gönder"e basın.');
      if (await users.isVerifiedByOther(email, user.id)) throw conflict('Bu e-posta adresi başka bir hesapta kayıtlı.');
      await users.setUnverifiedEmail(user.id, email);
      const { error, loggedOnly } = await verification.sendCode(user.id, email);
      return { ok: true, sendError: error, loggedOnly };
    });
  };
}
