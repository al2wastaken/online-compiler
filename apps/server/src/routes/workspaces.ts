import { MAX_DATABASE_BYTES, MAX_WORKSPACE_NAME_LENGTH, isSql, validateWorkspace } from '@oc/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { requireVerifiedUser } from '../http/auth';
import { badRequest, notFound, tooMany } from '../http/errors';
import { checkDatabase } from '../runner/code-runner';
import { ShareRepository } from '../services/shares';
import { MAX_WORKSPACES_PER_USER, WorkspaceRepository, type WorkspaceInput } from '../services/workspaces';

/** Dosya listesinin biçimi. Ayrıntılı kurallar (ad, uzantı, sayı, boyut) WorkspaceRules'tadır. */
export const filesSchema = z
  .array(z.object({ name: z.string().max(200), content: z.string().max(200_000) }))
  .max(100);

const workspaceBody = z.object({
  name: z.string().max(500),
  languageId: z.number().int(),
  activeFile: z.string().max(200).nullish(),
  files: filesSchema,
});

const idParams = z.object({ id: z.coerce.number().int().positive() });

/** Veritabanı dosyası base64 olarak gelir (en fazla MAX_DATABASE_BYTES). */
const databaseBody = z.object({ data: z.string().max(Math.ceil(MAX_DATABASE_BYTES / 3) * 4) });

/** Baştaki/sondaki boşlukları ve kontrol karakterlerini atar. Geçersizse null. */
function cleanName(name: string): string | null {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  return clean.length === 0 || clean.length > MAX_WORKSPACE_NAME_LENGTH ? null : clean;
}

/**
 * Giriş yapmış kullanıcının bulut workspace'leri (misafirde tarayıcıdaki localStorage kullanılır).
 *   GET /api/workspaces · POST /api/workspaces · PUT /api/workspaces/:id · DELETE /api/workspaces/:id
 *   Paylaşım bağlantısı: GET / POST (oluştur veya içeriği güncelle) / DELETE /api/workspaces/:id/share
 *   SQL çalışma ortamının veritabanı: GET / PUT / DELETE /api/workspaces/:id/database (base64 SQLite dosyası)
 */
export function workspaceRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const workspaces = new WorkspaceRepository(ctx.db);
  const shares = new ShareRepository(ctx.db);

  async function readInput(body: z.infer<typeof workspaceBody>): Promise<WorkspaceInput> {
    // Dil bilgisi yalnızca veritabanından gelir; tarayıcıdan sadece kimlik alınır
    const language = await ctx.languages.getActive(body.languageId);
    if (!language) throw badRequest('Geçerli bir dil seçin.');
    const name = cleanName(body.name);
    if (!name) throw badRequest(`Çalışma ortamı adı 1-${MAX_WORKSPACE_NAME_LENGTH} karakter olmalı.`);
    const error = validateWorkspace(language, body.files);
    if (error) throw badRequest(error);
    // Aktif dosya listede yoksa ana dosya kullanılır
    const activeFile = body.files.some((f) => f.name === body.activeFile) ? body.activeFile! : language.fileName;
    return { name, languageId: language.id, activeFile, files: body.files };
  }

  return async (app) => {
    app.get('/', async (request) => {
      const user = requireVerifiedUser(request);
      return { workspaces: await workspaces.list(user.id) };
    });

    app.post('/', { schema: { body: workspaceBody } }, async (request) => {
      const user = requireVerifiedUser(request);
      const id = await workspaces.create(user.id, await readInput(request.body));
      if (id === null) throw badRequest(`En fazla ${MAX_WORKSPACES_PER_USER} çalışma ortamı oluşturabilirsiniz.`, 'limit');
      return { id };
    });

    app.put('/:id', { schema: { params: idParams, body: workspaceBody } }, async (request) => {
      const user = requireVerifiedUser(request);
      const ok = await workspaces.update(user.id, request.params.id, await readInput(request.body));
      if (!ok) throw notFound('Çalışma ortamı bulunamadı (silinmiş olabilir).');
      return { id: request.params.id };
    });

    app.delete('/:id', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      await workspaces.delete(user.id, request.params.id); // zaten silinmişse de sonuç aynı
      return { ok: true };
    });

    app.get('/:id/database', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      if (!(await workspaces.get(user.id, request.params.id))) throw notFound('Çalışma ortamı bulunamadı (silinmiş olabilir).');
      const data = await workspaces.getDatabase(user.id, request.params.id);
      return { data: data ? data.toString('base64') : null };
    });

    app.put(
      '/:id/database',
      { schema: { params: idParams, body: databaseBody }, bodyLimit: Math.ceil(MAX_DATABASE_BYTES / 3) * 4 + 4096 },
      async (request) => {
        const user = requireVerifiedUser(request);
        const workspace = await workspaces.get(user.id, request.params.id);
        if (!workspace) throw notFound('Çalışma ortamı bulunamadı (silinmiş olabilir).');
        const language = await ctx.languages.getActive(workspace.languageId);
        if (!isSql(language)) throw badRequest('Bu çalışma ortamının veritabanı yok.');
        const data = Buffer.from(request.body.data, 'base64');
        const error = checkDatabase(data);
        if (error) throw badRequest(error);
        if (data.length === 0) await workspaces.deleteDatabase(user.id, request.params.id);
        else await workspaces.setDatabase(user.id, request.params.id, data);
        return { ok: true };
      },
    );

    app.delete('/:id/database', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      await workspaces.deleteDatabase(user.id, request.params.id);
      return { ok: true };
    });

    app.get('/:id/share', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      return { share: await shares.status(user.id, request.params.id) };
    });

    /** Sunucuda kayıtlı hâli paylaşılır (tarayıcı önce kaydeder); kurallar kaydederken zaten uygulanmıştır. */
    app.post('/:id/share', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      const wait = ctx.limits.shares.tryAcquire(`user:${user.id}`);
      if (wait) throw tooMany(`Çok sık paylaştınız. ${Math.ceil(wait / 60_000)} dakika sonra tekrar deneyin.`);
      const workspace = await workspaces.get(user.id, request.params.id);
      if (!workspace) throw notFound('Çalışma ortamı bulunamadı (silinmiş olabilir).');
      return { share: await shares.publish(user.id, workspace) };
    });

    app.delete('/:id/share', { schema: { params: idParams } }, async (request) => {
      const user = requireVerifiedUser(request);
      await shares.remove(user.id, request.params.id);
      return { ok: true };
    });
  };
}
