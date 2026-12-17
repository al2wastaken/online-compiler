import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { notFound } from '../http/errors';
import { isShareCode, ShareRepository } from '../services/shares';

const codeParams = z.object({ code: z.string().max(32) });

/**
 * Herkese açık paylaşım bağlantıları (giriş gerekmez).
 *   GET  /api/shares/:code        paylaşılan workspace (salt okunur kopya); görüntülenme sayılır
 *   POST /api/shares/:code/copy   "Editörde aç" sayacı (kopya tarayıcıda oluşturulur)
 */
export function shareRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const shares = new ShareRepository(ctx.db);
  const missing = () => notFound('Bu paylaşım bağlantısı bulunamadı. Kaldırılmış olabilir.');

  return async (app) => {
    app.get('/:code', { schema: { params: codeParams } }, async (request) => {
      if (!isShareCode(request.params.code)) throw missing();
      const share = await shares.view(request.params.code, request.user?.id ?? null);
      if (!share) throw missing();
      const language = await ctx.languages.getActive(share.languageId);
      return { share: { ...share, languageName: language?.name ?? null } };
    });

    app.post('/:code/copy', { schema: { params: codeParams } }, async (request) => {
      if (!isShareCode(request.params.code) || !(await shares.countCopy(request.params.code))) throw missing();
      return { ok: true };
    });
  };
}
