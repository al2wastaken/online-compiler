import type { FastifyInstance } from 'fastify';
import type { Config } from '../config';
import { forbidden } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF koruması (eski WorkspaceHandler.IsTrustedPost): durum değiştiren her /api isteği
 *   - "X-OC-Request: 1" başlığı taşımalı (başka bir site bu başlığı CORS ön kontrolü olmadan ekleyemez; CORS açık değil),
 *   - gövdesi varsa JSON olmalı (form gönderimleri reddedilir; Fastify zaten yalnızca JSON ayrıştırır),
 *   - Origin başlığı varsa sitenin kendi adresi olmalı; yoksa Sec-Fetch-Site "cross-site" olmamalı.
 * Oturum çerezi ayrıca SameSite=Lax'tır.
 */
export function registerCsrf(app: FastifyInstance, config: Config): void {
  const allowedOrigins = new Set([new URL(config.PUBLIC_URL).origin]);
  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method) || !request.url.startsWith('/api/')) return;
    if (request.headers['x-oc-request'] !== '1') throw forbidden('İstek reddedildi.', 'csrf');
    const contentType = request.headers['content-type'];
    const hasBody = Number(request.headers['content-length'] ?? 0) > 0 || request.headers['transfer-encoding'] !== undefined;
    if (hasBody && !contentType?.toLowerCase().startsWith('application/json')) throw forbidden('İstek reddedildi.', 'csrf');
    const origin = request.headers.origin;
    if (origin !== undefined) {
      if (!allowedOrigins.has(origin)) throw forbidden('İstek reddedildi.', 'csrf');
    } else if (request.headers['sec-fetch-site'] === 'cross-site') {
      throw forbidden('İstek reddedildi.', 'csrf');
    }
  });
}
