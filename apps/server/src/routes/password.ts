import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { signIn } from '../http/auth';
import { badRequest, forbidden, tooMany } from '../http/errors';
import { minutesText } from '../security/rate-limiter';
import { PasswordReset } from '../services/password-reset';
import { normalizeEmail, UserRepository } from '../services/users';

const INVALID_EMAIL = 'Geçerli bir e-posta adresi girin (ör. ad@ornek.com).';

/**
 * Şifre sıfırlama ("Şifremi unuttum") ve şifre değiştirme (giriş yapmış kullanıcı): üç adım, bkz.
 * services/password-reset.ts. Giriş yapılmışsa adres her istekte hesaptan okunur, istemcinin gönderdiği adres
 * kullanılmaz. Misafir akışında Turnstile + IP sınırı (giriş sayacıyla aynı) uygulanır.
 */
export function passwordRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const reset = new PasswordReset(ctx);
  const users = new UserRepository(ctx.db);

  /** Kodun gideceği/gittiği adres. Giriş yapılmışsa hesabın doğrulanmış adresi. */
  async function resolveEmail(request: FastifyRequest, bodyEmail: string | undefined): Promise<string> {
    if (request.user) {
      const status = await users.emailStatus(request.user.id);
      if (!status?.email || !status.verified) {
        throw forbidden('Şifre değiştirmek için önce e-posta adresinizi doğrulayın (Hesabım → E-posta adresi).', 'email_unverified');
      }
      return status.email;
    }
    const email = normalizeEmail(bodyEmail);
    if (!email) throw badRequest(INVALID_EMAIL);
    return email;
  }

  function limitIp(request: FastifyRequest): void {
    const wait = ctx.limits.login.tryAcquire(request.ip);
    if (wait) throw tooMany(`Çok fazla deneme. ${minutesText(wait)} sonra tekrar deneyin.`);
  }

  return async (app) => {
    app.post(
      '/request',
      { schema: { body: z.object({ email: z.string().max(300).optional(), turnstileToken: z.string().max(4096).optional() }) } },
      async (request) => {
        const email = await resolveEmail(request, request.body.email);
        if (!request.user) {
          const captchaError = await ctx.turnstile.verify(request.body.turnstileToken, request.ip);
          if (captchaError) throw badRequest(captchaError, 'captcha');
          limitIp(request);
        }
        const { error, loggedOnly } = await reset.requestCode(email, request.user?.id);
        if (error) throw badRequest(error);
        return { ok: true, loggedOnly, email: request.user ? email : undefined };
      },
    );

    app.post(
      '/verify',
      { schema: { body: z.object({ email: z.string().max(300).optional(), code: z.string().max(20) }) } },
      async (request) => {
        const email = await resolveEmail(request, request.body.email);
        if (!request.user) limitIp(request);
        const { token, error } = await reset.checkCode(email, request.body.code, !!request.user);
        if (!token) throw badRequest(error ?? 'Kod hatalı.');
        return { token };
      },
    );

    app.post(
      '/reset',
      {
        schema: {
          body: z.object({ email: z.string().max(300).optional(), token: z.string().max(100), password: z.string().max(1000) }),
        },
      },
      async (request, reply) => {
        const email = await resolveEmail(request, request.body.email);
        const result = await reset.reset(email, request.body.token, request.body.password);
        if (!result.user) throw badRequest(result.error ?? 'Şifre değiştirilemedi.');
        // Bütün oturumlar kapandı; bu tarayıcıda yeni oturum
        await signIn(ctx, reply, result.user.id);
        return { ok: true };
      },
    );
  };
}
