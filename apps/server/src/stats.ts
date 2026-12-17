import { pathToFileURL } from 'node:url';
import { sql, type Kysely } from 'kysely';
import { createDb } from './db/client';
import type { Database } from './db/schema';
import { istanbulDay } from './services/activity';

/** Misafir / üye ayrımlı bir sayı. */
export interface Split {
  guest: number;
  member: number;
}

export interface DayRow {
  day: string;
  opened: Split;
  ran: Split;
  runs: number;
  aiMessages: number;
  signups: number;
}

export interface ActivityReport {
  from: string;
  to: string;
  /** Dönem boyunca tekil kişi sayıları (misafir IP özeti / üye kimliği). */
  opened: Split;
  ran: Split;
  usedAi: Split;
  /** En az iki farklı gün bir şey yapan kişiler. */
  returning: Split;
  runs: Split;
  aiMessages: Split;
  signups: number;
  signupsVerified: number;
  /** Paylaşım bağlantıları: dönemde oluşturulan; görüntülenme ve "Editörde aç" sayıları tüm zamanlar. */
  shares: { created: number; active: number; views: number; copies: number };
  days: DayRow[];
}

/** Son `days` günün (bugün dahil, Türkiye saatiyle) kullanım raporu. */
export async function activityReport(db: Kysely<Database>, days: number, now = new Date()): Promise<ActivityReport> {
  const to = istanbulDay(now);
  const from = istanbulDay(new Date(now.getTime() - (days - 1) * 86_400_000));

  const inRange = sql<boolean>`day BETWEEN ${from}::date AND ${to}::date`;

  const totals = await db
    .selectFrom('daily_activity')
    .where(inRange)
    .select([
      'is_member',
      sql<number>`count(DISTINCT visitor) FILTER (WHERE opens > 0)::int`.as('opened'),
      sql<number>`count(DISTINCT visitor) FILTER (WHERE runs > 0)::int`.as('ran'),
      sql<number>`count(DISTINCT visitor) FILTER (WHERE ai_messages > 0)::int`.as('used_ai'),
      sql<number>`coalesce(sum(runs), 0)::int`.as('runs'),
      sql<number>`coalesce(sum(ai_messages), 0)::int`.as('ai_messages'),
    ])
    .groupBy('is_member')
    .execute();

  const returning = await db
    .selectFrom(
      db
        .selectFrom('daily_activity')
        .where(inRange)
        .select(['visitor', 'is_member'])
        .groupBy(['visitor', 'is_member'])
        .having(sql<boolean>`count(DISTINCT day) >= 2`)
        .as('r'),
    )
    .select(['is_member', sql<number>`count(*)::int`.as('n')])
    .groupBy('is_member')
    .execute();

  const daily = await db
    .selectFrom('daily_activity')
    .where(inRange)
    .select([
      sql<string>`to_char(day, 'YYYY-MM-DD')`.as('day'),
      sql<number>`count(*) FILTER (WHERE opens > 0 AND NOT is_member)::int`.as('opened_g'),
      sql<number>`count(*) FILTER (WHERE opens > 0 AND is_member)::int`.as('opened_m'),
      sql<number>`count(*) FILTER (WHERE runs > 0 AND NOT is_member)::int`.as('ran_g'),
      sql<number>`count(*) FILTER (WHERE runs > 0 AND is_member)::int`.as('ran_m'),
      sql<number>`sum(runs)::int`.as('runs'),
      sql<number>`sum(ai_messages)::int`.as('ai_messages'),
    ])
    .groupBy('day')
    .execute();

  const signupRows = await db
    .selectFrom('users')
    .where(sql<boolean>`(created_at AT TIME ZONE 'Europe/Istanbul')::date BETWEEN ${from}::date AND ${to}::date`)
    .select([
      sql<string>`to_char((created_at AT TIME ZONE 'Europe/Istanbul')::date, 'YYYY-MM-DD')`.as('day'),
      sql<number>`count(*)::int`.as('n'),
      sql<number>`count(*) FILTER (WHERE email_verified OR google_sub IS NOT NULL)::int`.as('verified'),
    ])
    .groupBy('day')
    .execute();

  const shareRow = await db
    .selectFrom('shares')
    .select([
      sql<number>`count(*) FILTER (WHERE (created_at AT TIME ZONE 'Europe/Istanbul')::date BETWEEN ${from}::date AND ${to}::date)::int`.as('created'),
      sql<number>`count(*)::int`.as('active'),
      sql<number>`coalesce(sum(views), 0)::int`.as('views'),
      sql<number>`coalesce(sum(copies), 0)::int`.as('copies'),
    ])
    .executeTakeFirstOrThrow();

  const pick = <T extends { is_member: boolean }>(rows: T[], key: keyof T): Split => ({
    guest: Number(rows.find((r) => !r.is_member)?.[key] ?? 0),
    member: Number(rows.find((r) => r.is_member)?.[key] ?? 0),
  });

  const dayRows: DayRow[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = istanbulDay(new Date(now.getTime() - i * 86_400_000));
    const d = daily.find((r) => r.day === day);
    dayRows.push({
      day,
      opened: { guest: d?.opened_g ?? 0, member: d?.opened_m ?? 0 },
      ran: { guest: d?.ran_g ?? 0, member: d?.ran_m ?? 0 },
      runs: d?.runs ?? 0,
      aiMessages: d?.ai_messages ?? 0,
      signups: signupRows.find((r) => r.day === day)?.n ?? 0,
    });
  }

  return {
    from,
    to,
    opened: pick(totals, 'opened'),
    ran: pick(totals, 'ran'),
    usedAi: pick(totals, 'used_ai'),
    returning: pick(returning, 'n'),
    runs: pick(totals, 'runs'),
    aiMessages: pick(totals, 'ai_messages'),
    signups: signupRows.reduce((sum, r) => sum + r.n, 0),
    signupsVerified: signupRows.reduce((sum, r) => sum + r.verified, 0),
    shares: shareRow,
    days: dayRows,
  };
}

/** Raporu terminal için düz metne çevirir. */
export function formatReport(r: ActivityReport): string {
  const split = (s: Split) => `misafir ${s.guest}, üye ${s.member}`;
  const share = (part: number, whole: number, of: string) =>
    whole > 0 ? ` (${of}: %${Math.round((part / whole) * 100)})` : '';
  const lines = [
    `Kullanım raporu: ${r.from} → ${r.to} (Türkiye saati)`,
    '',
    `Editörü açan kişi     : ${split(r.opened)}`,
    `Kod çalıştıran kişi   : ${split(r.ran)}${share(r.ran.guest, r.opened.guest, 'editörü açan misafirlere oranı')}`,
    `AI kullanan kişi      : ${split(r.usedAi)}`,
    `Birden çok gün gelen  : ${split(r.returning)}`,
    `Çalıştırma sayısı     : ${split(r.runs)}`,
    `AI mesajı             : ${split(r.aiMessages)}`,
    `Yeni hesap            : ${r.signups} (doğrulanmış veya Google: ${r.signupsVerified})`,
    `Paylaşım bağlantısı   : dönemde ${r.shares.created} yeni, toplam ${r.shares.active} açık; ` +
      `tüm zamanlarda ${r.shares.views} görüntülenme, ${r.shares.copies} kez editörde açıldı`,
    '',
    'Gün          Açan (m/ü)   Çalıştıran (m/ü)   Çalıştırma   AI   Yeni hesap',
  ];
  for (const d of r.days) {
    lines.push(
      [
        d.day.padEnd(12),
        `${d.opened.guest}/${d.opened.member}`.padStart(10),
        `${d.ran.guest}/${d.ran.member}`.padStart(18),
        String(d.runs).padStart(12),
        String(d.aiMessages).padStart(5),
        String(d.signups).padStart(12),
      ].join(' '),
    );
  }
  lines.push('', 'm: misafir (IP özeti), ü: üye. Aynı IP\'yi paylaşan misafirler tek kişi sayılır.');
  return lines.join('\n');
}

// Komut satırından: pnpm --filter @oc/server stats [gün=30]
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const days = Number(process.argv[2] ?? 30);
  if (!Number.isInteger(days) || days < 1 || days > 400) {
    console.error('Gün sayısı 1 ile 400 arasında bir tam sayı olmalı.');
    process.exit(1);
  }
  const { loadConfig } = await import('./config');
  const db = createDb(loadConfig().DATABASE_URL, 1);
  try {
    console.log(formatReport(await activityReport(db, days)));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}
