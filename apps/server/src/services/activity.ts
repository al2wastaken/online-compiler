import { createHmac } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema';

export type ActivityKind = 'opens' | 'runs' | 'ai_messages';

export interface ActivityActor {
  userId: number | null;
  ip: string;
}

/**
 * Günlük kullanım ölçümü (daily_activity). Kişi ve gün başına tek satır tutulur, her olayda ilgili sayaç artar.
 * Misafir IP'si yazılmaz: COOKIE_SECRET anahtarlı HMAC özeti kullanılır. Kayıt hatası isteği asla bozmaz;
 * yalnızca günlüğe yazılır.
 */
export class ActivityTracker {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly secret: string,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Olayı arka planda kaydeder (beklenmez). */
  record(actor: ActivityActor, kind: ActivityKind): void {
    this.recordNow(actor, kind).catch((error: unknown) => {
      this.log.warn({ err: error }, 'Kullanım ölçümü kaydedilemedi');
    });
  }

  async recordNow(actor: ActivityActor, kind: ActivityKind, now = new Date()): Promise<void> {
    const visitor = actor.userId !== null ? `u:${actor.userId}` : `g:${this.guestKey(actor.ip)}`;
    await this.db
      .insertInto('daily_activity')
      .values({
        day: istanbulDay(now),
        visitor,
        user_id: actor.userId,
        is_member: actor.userId !== null,
        [kind]: 1,
      })
      .onConflict((oc) => oc.columns(['day', 'visitor']).doUpdateSet({ [kind]: sql`daily_activity.${sql.ref(kind)} + 1` }))
      .execute();
  }

  /** IP'nin geri çevrilemez kısa özeti (aynı IP her gün aynı özeti verir; 30 günlük tekil sayım için). */
  private guestKey(ip: string): string {
    return createHmac('sha256', this.secret).update(`visitor:${ip}`).digest('base64url').slice(0, 32);
  }
}

/** Türkiye saatine göre gün ('YYYY-MM-DD'). */
export function istanbulDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(date);
}
