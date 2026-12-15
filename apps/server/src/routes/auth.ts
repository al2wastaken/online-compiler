import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { signIn, signOut } from '../http/auth';
import { badRequest, conflict, tooMany } from '../http/errors';
import { burnPasswordCheck, hashPassword, passwordLengthError, verifyPassword } from '../security/password';
import { minutesText } from '../security/rate-limiter';
import { normalizeEmail, USERNAME_PATTERN, USERNAME_RULE, UserRepository } from '../services/users';

const LOGIN_FAILED = 'Kullanıcı adı veya şifre hatalı.';

/** Kayıt, giriş, çıkış ve "ben kimim". */
export function authRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const users = new UserRepository(ctx.db);

  return async (app) => {
    app.get('/me', async (request) => ({
      user: request.user
        ? { id: request.user.id, username: request.user.username, emailVerified: request.user.emailVerified }
        : null,
      features: {
        google: ctx.google.enabled,
        turnstileSiteKey: ctx.turnstile.siteKey,
      },
    }));

    app.post(
      '/login',
      { schema: { body: z.object({ username: z.string().max(100), password: z.string().max(1000) }) } },
      async (request, reply) => {
        const username = request.body.username.trim();
        const ipWait = ctx.limits.login.tryAcquire(request.ip);
        if (ipWait) throw tooMany(`Çok fazla giriş denemesi. ${minutesText(ipWait)} sonra tekrar deneyin.`);

        // Kullanıcı adı başına yalnızca HATALI denemeler sayılır; sınır doluysa doğru şifre de kabul edilmez
        const failKey = `login:${username.toLowerCase()}`;
        const locked = ctx.limits.loginFail.isLimited(failKey);
        if (locked) throw tooMany(`Bu hesap için çok fazla hatalı deneme yapıldı. ${minutesText(locked)} sonra tekrar deneyin.`);

        const user = await users.findByUsername(username);
        if (!user) {
          await burnPasswordCheck(request.body.password);
          ctx.limits.loginFail.record(failKey);
          throw badRequest(LOGIN_FAILED, 'login_failed');
        }
        const check = await verifyPassword(user.password_hash, request.body.password);
        if (!check.valid) {
          ctx.limits.loginFail.record(failKey);
          throw badRequest(LOGIN_FAILED, 'login_failed');
        }
        ctx.limits.loginFail.reset(failKey);
        if (check.needsRehash) {
          // Eski sistemden taşınan PBKDF2 özeti argon2id'ye yükseltilir
          await users.setPasswordHash(user.id, await hashPassword(request.body.password));
          request.log.info(`Şifre özeti argon2id'ye yükseltildi (kullanıcı ${user.id}).`);
        }
        await signIn(ctx, reply, user.id);
        return { ok: true };
      },
    );

    app.post('/logout', async (request, reply) => {
      await signOut(ctx, request, reply);
      return { ok: true };
    });

    app.post(
      '/register',
      {
        schema: {
          body: z.object({
            username: z.string().max(100),
            email: z.string().max(300),
            password: z.string().max(1000),
            turnstileToken: z.string().max(4096).optional(),
          }),
        },
      },
      async (request, reply) => {
        const username = request.body.username.trim();
        if (!USERNAME_PATTERN.test(username)) throw badRequest(USERNAME_RULE);
        const email = normalizeEmail(request.body.email);
        if (!email) throw badRequest('Geçerli bir e-posta adresi girin (ör. ad@ornek.com).');
        const lengthError = passwordLengthError(request.body.password);
        if (lengthError) throw badRequest(lengthError);

        const captchaError = await ctx.turnstile.verify(request.body.turnstileToken, request.ip);
        if (captchaError) throw badRequest(captchaError, 'captcha');
        if (ctx.limits.register.tryAcquire(request.ip)) {
          throw tooMany('Bu adresten çok fazla kayıt denemesi yapıldı. Daha sonra tekrar deneyin.');
        }
        if (await users.isVerifiedByOther(email, 0)) {
          throw conflict('Bu e-posta adresi başka bir hesapta kayıtlı. Şifrenizi unuttuysanız "Şifremi unuttum"u kullanın.');
        }
        const userId = await users.create({
          username,
          passwordHash: await hashPassword(request.body.password),
          email,
          emailVerified: false,
        });
        if (userId === null) throw conflict('Bu kullanıcı adı alınmış.');
        request.log.info(`Yeni kullanıcı (kullanıcı ${userId}).`);
        await signIn(ctx, reply, userId);
        return { ok: true };
      },
    );
  };
}
