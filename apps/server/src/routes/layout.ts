import {
  layoutBytes,
  MAX_LAYOUT_BYTES,
  MAX_LAYOUT_PRESETS,
  MAX_PRESET_NAME_LENGTH,
  parseLayout,
  validatePresetName,
  type Layout,
} from '@oc/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { requireUser } from '../http/auth';
import { badRequest, conflict, isUniqueViolation, notFound } from '../http/errors';
import { LayoutRepository } from '../services/layouts';

const idParams = z.object({ id: z.coerce.number().int().positive() });
const BODY_LIMIT = 4 * MAX_LAYOUT_BYTES;

/** Gelen düzeni doğrular ve onarır; bozuksa veya çok büyükse 400. */
function readLayout(value: unknown): Layout {
  const layout = parseLayout(value);
  if (!layout) throw badRequest('Düzen geçersiz.');
  if (layoutBytes(layout) > MAX_LAYOUT_BYTES) throw badRequest('Düzen çok büyük.');
  return layout;
}

function readName(value: string): string {
  const error = validatePresetName(value);
  if (error) throw badRequest(error);
  return value.trim();
}

/**
 * IDE panel düzeni (giriş gerekli). Misafirin düzeni tarayıcıda kalır.
 *   GET    /api/layout                    { layout, presets }
 *   PUT    /api/layout                    açık düzeni kaydet
 *   DELETE /api/layout                    varsayılana dön
 *   POST   /api/layout/presets            düzeni adıyla kaydet (en fazla 10)
 *   PUT    /api/layout/presets/:id        adını / düzenini değiştir
 *   DELETE /api/layout/presets/:id
 *   POST   /api/layout/presets/import     misafirken kaydedilen düzenler (aynı adda olanlar ve sınırı aşanlar atlanır)
 */
export function layoutRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  const layouts = new LayoutRepository(ctx.db);
  const presetBody = z.object({ name: z.string().max(MAX_PRESET_NAME_LENGTH * 2), layout: z.unknown() });

  return async (app) => {
    app.get('/', async (request) => {
      const user = requireUser(request);
      return { layout: await layouts.current(user.id), presets: await layouts.presets(user.id) };
    });

    app.put('/', { bodyLimit: BODY_LIMIT, schema: { body: z.object({ layout: z.unknown() }) } }, async (request) => {
      const user = requireUser(request);
      const layout = readLayout(request.body.layout);
      await layouts.saveCurrent(user.id, layout);
      return { layout };
    });

    app.delete('/', async (request) => {
      const user = requireUser(request);
      await layouts.saveCurrent(user.id, null);
      return { ok: true };
    });

    app.post('/presets', { bodyLimit: BODY_LIMIT, schema: { body: presetBody } }, async (request) => {
      const user = requireUser(request);
      const name = readName(request.body.name);
      const layout = readLayout(request.body.layout);
      if ((await layouts.count(user.id)) >= MAX_LAYOUT_PRESETS) {
        throw badRequest(`En fazla ${MAX_LAYOUT_PRESETS} düzen kaydedebilirsiniz. Önce birini silin.`);
      }
      if (await layouts.nameTaken(user.id, name)) throw conflict('Bu adda bir düzen zaten var.', 'name_taken');
      try {
        return { preset: await layouts.create(user.id, name, layout) };
      } catch (error) {
        if (isUniqueViolation(error)) throw conflict('Bu adda bir düzen zaten var.', 'name_taken');
        throw error;
      }
    });

    app.put(
      '/presets/:id',
      {
        bodyLimit: BODY_LIMIT,
        schema: {
          params: idParams,
          body: z.object({ name: presetBody.shape.name.optional(), layout: z.unknown().optional() }),
        },
      },
      async (request) => {
        const user = requireUser(request);
        const id = request.params.id;
        const name = request.body.name === undefined ? undefined : readName(request.body.name);
        const layout = request.body.layout === undefined ? undefined : readLayout(request.body.layout);
        if (name !== undefined && (await layouts.nameTaken(user.id, name, id))) {
          throw conflict('Bu adda bir düzen zaten var.', 'name_taken');
        }
        try {
          if (!(await layouts.update(user.id, id, { name, layout }))) throw notFound('Düzen bulunamadı.');
        } catch (error) {
          if (isUniqueViolation(error)) throw conflict('Bu adda bir düzen zaten var.', 'name_taken');
          throw error;
        }
        return { ok: true };
      },
    );

    app.delete('/presets/:id', { schema: { params: idParams } }, async (request) => {
      const user = requireUser(request);
      if (!(await layouts.remove(user.id, request.params.id))) throw notFound('Düzen bulunamadı.');
      return { ok: true };
    });

    app.post(
      '/presets/import',
      {
        bodyLimit: BODY_LIMIT * MAX_LAYOUT_PRESETS,
        schema: { body: z.object({ presets: z.array(presetBody).max(MAX_LAYOUT_PRESETS) }) },
      },
      async (request) => {
        const user = requireUser(request);
        let room = MAX_LAYOUT_PRESETS - (await layouts.count(user.id));
        const added: string[] = [];
        const skipped: string[] = [];
        for (const item of request.body.presets) {
          const name = item.name.trim();
          const layout = parseLayout(item.layout);
          if (validatePresetName(name) || !layout || layoutBytes(layout) > MAX_LAYOUT_BYTES) continue; // bozuk: sessizce atla
          if (room <= 0 || (await layouts.nameTaken(user.id, name))) {
            skipped.push(name);
            continue;
          }
          try {
            await layouts.create(user.id, name, layout);
            added.push(name);
            room--;
          } catch (error) {
            if (!isUniqueViolation(error)) throw error;
            skipped.push(name);
          }
        }
        return { added, skipped, presets: await layouts.presets(user.id) };
      },
    );
  };
}
