import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { signIn } from '../http/auth';
import { badRequest, conflict, notFound, tooMany } from '../http/errors';
import {
  GOOGLE_COOKIE_PATH,
  GOOGLE_PENDING_COOKIE,
  GOOGLE_STATE_COOKIE,
  PENDING_LIFETIME_MS,
  safeReturnUrl,
  STATE_LIFETIME_MS,
} from '../security/google';
import { hashPassword, passwordLengthError } from '../security/password';
import { normalizeEmail, USERNAME_PATTERN, USERNAME_RULE, UserRepository } from '../services/users';

/**
 * "Google ile devam et" (ayrıntılar: security/google.ts).
 *   GET  /start[?returnUrl=/...]   → Google'a yönlendirir (giriş veya kayıt)
 *   GET  /start?mode=link          → Hesabım'dan: giriş yapmış kullanıcıya Google hesabı bağlar
 *   GET  /callback                 → Google'dan dönüş
 *   GET  /pending, POST /register  → hesabı olmayan Google kullanıcısı kullanıcı adı + şifre seçer
 * Google hesabı (sub) bir kullanıcıya bağlıysa o kullanıcıyla oturum açılır. Bağlı değilse otomatik bağlama
 * YAPILMAZ. Sonuçlar sayfalara ?google=<kod> ile bildirilir.
 */
export function googleRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const users = new UserRepository(ctx.db);
  const secure = new URL(ctx.config.PUBLIC_URL).protocol === 'https:';
  // Lax: Google'dan dönen üst seviye GET yönlendirmesinde çerez gönderilir, başka sitelerin POST'larında gönderilmez
  const cookieOptions = (maxAgeMs: number) => ({
    path: GOOGLE_COOKIE_PATH,
    httpOnly: true,
    secure,
    sameSite: 'lax' as const,
    maxAge: Math.floor(maxAgeMs / 1000),
  });

  return async (app) => {
    app.get(
      '/start',
      { schema: { querystring: z.object({ mode: z.enum(['login', 'link']).optional(), returnUrl: z.string().max(1000).optional() }) } },
      async (request, reply) => {
        if (!ctx.google.enabled) return reply.redirect('/giris');
        const link = request.query.mode === 'link';
        if (link && !request.user) return reply.redirect('/giris?returnUrl=%2Fhesap');
        try {
          const { url, cookie } = await ctx.google.start(
            link ? 'link' : 'login',
            link ? request.user!.id : 0,
            safeReturnUrl(request.query.returnUrl),
          );
          reply.setCookie(GOOGLE_STATE_COOKIE, cookie, cookieOptions(STATE_LIFETIME_MS));
          return reply.redirect(url);
        } catch (error) {
          request.log.error({ err: error }, "Google'ın OpenID ayarları alınamadı");
          return reply.redirect(link ? '/hesap?google=hata' : '/giris?google=hata');
        }
      },
    );

    app.get('/callback', async (request, reply) => {
      const login = ctx.google.readRequest(request.cookies[GOOGLE_STATE_COOKIE]);
      reply.clearCookie(GOOGLE_STATE_COOKIE, { path: GOOGLE_COOKIE_PATH }); // her istek bir kez kullanılır
      const query = new URLSearchParams(request.url.split('?')[1] ?? '');
      if (!login) return reply.redirect('/giris?google=sure');
      const back = (code: string) => reply.redirect(`${login.mode === 'link' ? '/hesap' : '/giris'}?google=${code}`);
      if (query.get('error')) return back('iptal'); // kullanıcı Google'da vazgeçti
      if (ctx.limits.login.tryAcquire(request.ip)) return back('cok');

      const google = await ctx.google.finish(query.toString(), login);
      if (!google) return back('hata');
      const existing = await users.findByGoogleSub(google.sub);
      const googleEmail = google.emailVerified ? normalizeEmail(google.email) : null;

      if (login.mode === 'link') {
        // Bağlamayı başlatan kullanıcı hâlâ aynı oturumda olmalı
        if (!request.user || request.user.id !== login.linkUserId) return reply.redirect('/giris?google=sure');
        if (existing) return back(existing.id === request.user.id ? 'zaten' : 'baskasi');
        if (!(await users.linkGoogle(request.user.id, google.sub, google.email))) return back('zaten');
        if (googleEmail) await users.acceptGoogleEmail(request.user.id, googleEmail);
        request.log.info(`Google hesabı bağlandı (kullanıcı ${request.user.id}).`);
        return back('baglandi');
      }

      if (existing) {
        if (googleEmail) await users.acceptGoogleEmail(existing.id, googleEmail);
        await signIn(ctx, reply, existing.id);
        return reply.redirect(login.returnUrl ?? '/');
      }
      if (!google.emailVerified) return back('dogrulanmamis');
      // Hesap yok: kullanıcı adı ve şifre seçilene kadar doğrulanmış kimlik şifreli çerezde bekler
      reply.setCookie(GOOGLE_PENDING_COOKIE, ctx.google.sealPending(google), cookieOptions(PENDING_LIFETIME_MS));
      return reply.redirect('/google-kayit');
    });

    app.get('/pending', async (request) => {
      const pending = ctx.google.readPending(request.cookies[GOOGLE_PENDING_COOKIE]);
      if (!pending) throw notFound('Google ile giriş isteğinin süresi doldu. Lütfen tekrar deneyin.');
      return { email: pending.email, name: pending.name, suggestedUsername: await suggestUsername(pending.email) };
    });

    app.post(
      '/register',
      {
        schema: {
          body: z.object({ username: z.string().max(100), password: z.string().max(1000), turnstileToken: z.string().max(4096).optional() }),
        },
      },
      async (request, reply) => {
        const pending = ctx.google.readPending(request.cookies[GOOGLE_PENDING_COOKIE]);
        if (!pending) throw notFound('Google ile giriş isteğinin süresi doldu. Lütfen tekrar deneyin.');
        const username = request.body.username.trim();
        if (!USERNAME_PATTERN.test(username)) throw badRequest(USERNAME_RULE);
        const lengthError = passwordLengthError(request.body.password);
        if (lengthError) throw badRequest(lengthError);
        const captchaError = await ctx.turnstile.verify(request.body.turnstileToken, request.ip);
        if (captchaError) throw badRequest(captchaError, 'captcha');
        if (ctx.limits.register.tryAcquire(request.ip)) {
          throw tooMany('Bu adresten çok fazla kayıt denemesi yapıldı. Daha sonra tekrar deneyin.');
        }
        const clear = () => reply.clearCookie(GOOGLE_PENDING_COOKIE, { path: GOOGLE_COOKIE_PATH });
        if (await users.findByGoogleSub(pending.sub)) {
          clear();
          throw conflict('Bu Google hesabı zaten bir kullanıcıya bağlı. Giriş sayfasından "Google ile devam et" ile giriş yapın.');
        }
        // Google'ın doğruladığı adres hesabın doğrulanmış e-postası olur
        const email = pending.emailVerified ? normalizeEmail(pending.email) : null;
        if (email && (await users.isVerifiedByOther(email, 0))) {
          throw conflict(
            'Bu Google hesabının e-posta adresi başka bir hesapta kayıtlı. O hesapla kullanıcı adı ve şifrenizle giriş ' +
              'yapıp Hesabım sayfasından Google hesabınızı bağlayın.',
          );
        }
        const userId = await users.create({
          username,
          passwordHash: await hashPassword(request.body.password),
          email,
          emailVerified: email !== null,
          googleSub: pending.sub,
          googleEmail: pending.email,
        });
        if (userId === null) throw conflict('Bu kullanıcı adı alınmış.');
        clear();
        request.log.info(`Google ile yeni kullanıcı (kullanıcı ${userId}).`);
        await signIn(ctx, reply, userId);
        return { ok: true };
      },
    );
  };

  /** E-postanın @ öncesinden kurallara uyan, alınmamış bir kullanıcı adı önerir (kullanıcı değiştirebilir). */
  async function suggestUsername(email: string | null): Promise<string> {
    const base = (email ?? '').split('@')[0]!.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 26);
    if (base.length < 3) return '';
    if (!(await users.usernameExists(base))) return base;
    for (let i = 2; i < 100; i++) {
      const candidate = `${base}${i}`;
      if (!(await users.usernameExists(candidate))) return candidate;
    }
    return '';
  }
}
