import type { FastifyBaseLogger } from 'fastify';
import { sql, type Kysely } from 'kysely';
import type { Config } from '../config';
import type { Database } from '../db/schema';

export interface CleanupResult {
  aiUsage: number;
  sessions: number;
  emailCodes: number;
  passwordCodes: number;
  activity: number;
}

/**
 * Süresi dolmuş veritabanı kayıtlarını temizler:
 * - ai_usage: AI_USAGE_RETENTION_DAYS gününden eski kullanım kayıtları (KVKK saklama süresi)
 * - daily_activity: ACTIVITY_RETENTION_DAYS gününden eski günlük kullanım ölçümleri
 * - sessions: SESSION_IDLE_DAYS boyunca kullanılmamış oturumlar
 * - email_codes / password_codes: süresi dolmuş doğrulama ve sıfırlama kodları
 */
export async function runCleanup(
  db: Kysely<Database>,
  retention: Pick<Config, 'AI_USAGE_RETENTION_DAYS' | 'ACTIVITY_RETENTION_DAYS' | 'SESSION_IDLE_DAYS'>,
): Promise<CleanupResult> {
  const aiRes = await db
    .deleteFrom('ai_usage')
    .where(sql<boolean>`created_at < now() - make_interval(days => ${retention.AI_USAGE_RETENTION_DAYS})`)
    .executeTakeFirst();

  const activityRes = await db
    .deleteFrom('daily_activity')
    .where(sql<boolean>`day < current_date - ${retention.ACTIVITY_RETENTION_DAYS}::int`)
    .executeTakeFirst();

  const sessionRes = await db
    .deleteFrom('sessions')
    .where(sql<boolean>`last_seen_at < now() - make_interval(days => ${retention.SESSION_IDLE_DAYS})`)
    .executeTakeFirst();

  const emailRes = await db
    .deleteFrom('email_codes')
    .where(sql<boolean>`expires_at < now()`)
    .executeTakeFirst();

  const passwordRes = await db
    .deleteFrom('password_codes')
    .where(sql<boolean>`expires_at < now()`)
    .where((eb) => eb.or([eb('token_expires_at', 'is', null), sql<boolean>`token_expires_at < now()`]))
    .executeTakeFirst();

  return {
    aiUsage: Number(aiRes.numDeletedRows),
    sessions: Number(sessionRes.numDeletedRows),
    emailCodes: Number(emailRes.numDeletedRows),
    passwordCodes: Number(passwordRes.numDeletedRows),
    activity: Number(activityRes.numDeletedRows),
  };
}

const INITIAL_DELAY_MS = 60_000;
const INTERVAL_MS = 6 * 60 * 60_000; // 6 saatte bir

/**
 * Periyodik temizlik görevini başlatır. Açılıştan kısa süre sonra bir kez çalışır, ardından 6 saatte bir tekrarlar.
 * Dönen işlev kapatma sırasında zamanlayıcıları durdurur.
 */
export function startCleanupJob(
  db: Kysely<Database>,
  config: Pick<Config, 'AI_USAGE_RETENTION_DAYS' | 'ACTIVITY_RETENTION_DAYS' | 'SESSION_IDLE_DAYS'>,
  log: FastifyBaseLogger,
): () => void {
  let stopped = false;
  let interval: NodeJS.Timeout | null = null;

  const tick = async () => {
    if (stopped) return;
    try {
      const res = await runCleanup(db, config);
      const total = res.aiUsage + res.sessions + res.emailCodes + res.passwordCodes + res.activity;
      if (total > 0) {
        log.info(res, 'Süresi dolmuş kayıtlar temizlendi');
      }
    } catch (error) {
      log.error({ err: error }, 'Periyodik temizlik başarısız');
    }
  };

  const initial = setTimeout(() => {
    void tick();
    if (!stopped) {
      interval = setInterval(() => void tick(), INTERVAL_MS);
      interval.unref();
    }
  }, INITIAL_DELAY_MS);
  initial.unref();

  return () => {
    stopped = true;
    clearTimeout(initial);
    if (interval) clearInterval(interval);
  };
}
