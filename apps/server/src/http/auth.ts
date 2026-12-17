import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../context';
import { SESSION_COOKIE, type SessionUser } from '../security/sessions';
import { forbidden, unauthorized } from './errors';

declare module 'fastify' {
  interface FastifyRequest {
    /** Oturum çerezinden çözülen kullanıcı; giriş yapılmamışsa null. */
    user: SessionUser | null;
  }
}

/**
 * Her istekte oturum çerezini okur ve request.user'ı doldurur. Veritabanına ulaşılamazsa çerez silinmez,
 * kullanıcı misafir sayılır (geçici bir arıza oturumları kapatmasın).
 */
export function registerAuth(app: FastifyInstance, ctx: AppContext): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    try {
      request.user = await ctx.sessions.validate(token);
    } catch (error) {
      request.log.error({ err: error }, 'Oturum doğrulanamadı (veritabanı)');
    }
  });
}

export function sessionCookieOptions(ctx: AppContext) {
  return {
    path: '/',
    httpOnly: true,
    secure: new URL(ctx.config.PUBLIC_URL).protocol === 'https:',
    sameSite: 'lax' as const,
    maxAge: ctx.config.SESSION_IDLE_DAYS * 86_400,
  };
}

/** Yeni oturum açar ve çerezini yazar (giriş, kayıt, şifre değişikliği sonrası). */
export async function signIn(ctx: AppContext, reply: FastifyReply, userId: number): Promise<void> {
  const token = await ctx.sessions.create(userId);
  reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(ctx));
}

export async function signOut(ctx: AppContext, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = request.cookies[SESSION_COOKIE];
  if (token) await ctx.sessions.delete(token);
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Giriş zorunlu. */
export function requireUser(request: FastifyRequest): SessionUser {
  if (!request.user) throw unauthorized();
  return request.user;
}

/**
 * Giriş + doğrulanmış e-posta zorunlu (eski Global.asax yönlendirmesinin karşılığı). Tarayıcı 403 email_unverified
 * görünce e-posta doğrulama sayfasına gider.
 */
export function requireVerifiedUser(request: FastifyRequest): SessionUser {
  const user = requireUser(request);
  if (!user.emailVerified) throw forbidden('Devam etmek için e-posta adresinizi doğrulayın.', 'email_unverified');
  return user;
}
