import { isTheme, THEMES } from '@oc/shared';
import { statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { sql } from 'kysely';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context';
import { MAX_WORKSPACES_PER_USER } from '../services/workspaces';
import { aiEnabled, MAX_MESSAGE_LENGTH } from './ai';
import { requireUser } from '../http/auth';
import { badRequest } from '../http/errors';

const MIN_FREE_BYTES = 2 * 1024 ** 3; // 2 GB'tan az boş alan = uyarı
const HEALTH_CACHE_MS = 30_000;

/** Diller + örnekler, tema ve sağlık kontrolü. */
export function catalogRoutes(ctx: AppContext): FastifyPluginAsyncZod {
  let health: { at: number; ok: boolean; body: object } | null = null;

  async function checkHealth() {
    let database = 'ok';
    let docker = 'ok';
    let disk = 'ok';
    let diskFreeGb = -1;
    try {
      await sql`SELECT 1`.execute(ctx.db);
    } catch (error) {
      database = 'hata';
      ctx.log.error({ err: error }, 'Sağlık kontrolü: veritabanına ulaşılamadı');
    }
    const dockerError = await ctx.runner.checkDocker();
    if (dockerError) {
      docker = 'hata';
      ctx.log.error(`Sağlık kontrolü: Docker kullanılamıyor: ${dockerError}`);
    }
    try {
      const stats = await statfs(tmpdir());
      const free = stats.bavail * stats.bsize;
      diskFreeGb = Math.round((free / 1024 ** 3) * 10) / 10;
      if (free < MIN_FREE_BYTES) {
        disk = 'az';
        ctx.log.warn(`Sağlık kontrolü: diskte ${diskFreeGb} GB boş alan kaldı.`);
      }
    } catch {
      disk = 'bilinmiyor';
    }
    const ok = database === 'ok' && docker === 'ok' && disk !== 'az';
    return {
      ok,
      body: { status: ok ? 'ok' : 'hata', database, docker, disk, diskFreeGb, checkedAt: new Date().toISOString() },
    };
  }

  return async (app) => {
    /** Etkin diller ve örnekleri. Tarayıcı açılışta bir kez ister. */
    app.get('/languages', async (_request, reply) => {
      const languages = await ctx.languages.list();
      const examples = await ctx.db
        .selectFrom('examples')
        .select(['id', 'language_id', 'title', 'code', 'stdin', 'sample_database'])
        .orderBy('language_id')
        .orderBy('sort_order')
        .orderBy('id')
        .execute();
      reply.header('Cache-Control', 'public, max-age=300');
      return {
        languages: languages.map((l) => ({
          id: l.id,
          name: l.name,
          fileName: l.fileName,
          allowedExtensions: l.allowedExtensions,
          kind: l.kind ?? 'code',
          sqlDialect: l.sqlDialect ?? null,
          compiled: l.compileCommand !== null,
          examples: examples
            .filter((e) => e.language_id === l.id)
            .map((e) => ({
              id: e.id,
              title: e.title,
              code: e.code,
              stdin: e.stdin,
              sampleDatabase: e.sample_database,
            })),
        })),
        // Editörün durum çubuğu, workspace sınırı ve AI Chat için
        limits: {
          interactiveTimeoutSeconds: ctx.config.INTERACTIVE_TIMEOUT_SECONDS,
          maxWorkspaces: MAX_WORKSPACES_PER_USER,
          // AI Chat sekmesi yalnızca sunucuda Gemini anahtarı varsa gösterilir
          aiEnabled: aiEnabled(ctx.config),
          aiMaxMessage: MAX_MESSAGE_LENGTH,
        },
      };
    });

    /** Gizlilik ve koşullar metnindeki değişken bilgiler. */
    app.get('/site', async (_request, reply) => {
      reply.header('Cache-Control', 'public, max-age=300');
      return {
        privacyOwner: ctx.config.PRIVACY_OWNER,
        privacyContact: ctx.config.PRIVACY_CONTACT,
        aiRetentionDays: ctx.config.AI_USAGE_RETENTION_DAYS,
        activityRetentionDays: ctx.config.ACTIVITY_RETENTION_DAYS,
        logRetentionDays: ctx.config.LOG_RETENTION_DAYS,
        sessionIdleDays: ctx.config.SESSION_IDLE_DAYS,
      };
    });

    /**
     * Editör açıldı (kullanım ölçümü). Tarayıcı sayfa yüklenince bir kez gönderir; JS çalıştırmayan botlar
     * gelmediği için Cloudflare'in IP sayısından daha gerçekçidir. Kişi başına günde tek satır artar.
     */
    app.post('/visit', async (request) => {
      ctx.activity.record({ userId: request.user?.id ?? null, ip: request.ip }, 'opens');
      return { ok: true };
    });

    app.get('/theme', async (request) => {
      const user = requireUser(request);
      const row = await ctx.db.selectFrom('users').select('theme').where('id', '=', user.id).executeTakeFirst();
      return { theme: isTheme(row?.theme) ? row.theme : null, themes: THEMES };
    });

    app.put('/theme', { schema: { body: z.object({ theme: z.string().max(50) }) } }, async (request) => {
      const user = requireUser(request);
      if (!isTheme(request.body.theme)) throw badRequest('Geçersiz tema.');
      await ctx.db.updateTable('users').set({ theme: request.body.theme }).where('id', '=', user.id).execute();
      return { ok: true };
    });

    /** DB + Docker + disk. Sonuç 30 sn önbelleklenir (dışarıdan sık sorgulanınca Docker'ı yormasın). */
    app.get('/health', async (_request, reply) => {
      if (!health || Date.now() - health.at > HEALTH_CACHE_MS) health = { at: Date.now(), ...(await checkHealth()) };
      return reply.status(health.ok ? 200 : 503).send(health.body);
    });
  };
}
