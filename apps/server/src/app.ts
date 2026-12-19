import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { MAX_DATABASE_BYTES } from '@oc/shared';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppContext } from './context';
import { registerAuth } from './http/auth';
import { registerCsrf } from './http/csrf';
import { HttpError } from './http/errors';
import { accountRoutes } from './routes/account';
import { aiRoutes } from './routes/ai';
import { authRoutes } from './routes/auth';
import { catalogRoutes } from './routes/catalog';
import { emailRoutes } from './routes/email';
import { googleRoutes } from './routes/google';
import { layoutRoutes } from './routes/layout';
import { passwordRoutes } from './routes/password';
import { shareRoutes } from './routes/shares';
import { terminalRoutes } from './routes/terminal';
import { workspaceRoutes } from './routes/workspaces';

/**
 * Fastify örneğini kurar. Ayrı tutuldu: testler aynı uygulamayı dinlemeden (app.inject ile) kullanır.
 * İstemci IP'si: sunucuda önde Caddy vardır ve Cloudflare'in CF-Connecting-IP başlığına yalnızca Cloudflare
 * adreslerinden gelirse güvenip X-Forwarded-For'a yazar; Node yalnızca Caddy'ye (TRUST_PROXY=loopback) güvenir.
 */
export function buildApp(ctx: AppContext): FastifyInstance {
  const app = Fastify({
    loggerInstance: ctx.log,
    trustProxy: ctx.config.TRUST_PROXY ?? false,
    bodyLimit: 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof HttpError) {
      return reply.status(error.status).send({ error: error.message, code: error.code });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.status(400).send({ error: 'Geçersiz istek.', code: 'validation' });
    }
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.status(error.statusCode).send({ error: 'Geçersiz istek.', code: error.code });
    }
    request.log.error({ err: error }, 'İşlenmeyen hata');
    return reply.status(500).send({ error: 'Sunucuda bir hata oluştu. Lütfen tekrar deneyin.', code: 'server_error' });
  });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    if (!reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
  });

  app.register(cookie);
  // SQL çalışma ortamlarının başlangıç mesajı veritabanını da taşır (en fazla 2 MB, base64 ile ~2.7 MB)
  app.register(websocket, { options: { maxPayload: Math.ceil(MAX_DATABASE_BYTES / 3) * 4 + 512 * 1024 } });
  app.after(() => {
    registerCsrf(app, ctx.config);
    registerAuth(app, ctx);
  });

  app.register(authRoutes(ctx), { prefix: '/api/auth' });
  app.register(googleRoutes(ctx), { prefix: '/api/auth/google' });
  app.register(emailRoutes(ctx), { prefix: '/api/email' });
  app.register(passwordRoutes(ctx), { prefix: '/api/password' });
  app.register(accountRoutes(ctx), { prefix: '/api/account' });
  app.register(workspaceRoutes(ctx), { prefix: '/api/workspaces' });
  app.register(shareRoutes(ctx), { prefix: '/api/shares' });
  app.register(layoutRoutes(ctx), { prefix: '/api/layout' });
  app.register(aiRoutes(ctx), { prefix: '/api/ai' });
  app.register(catalogRoutes(ctx), { prefix: '/api' });
  app.register(terminalRoutes(ctx), { prefix: '/ws' });

  return app;
}
