import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runCleanup } from '../../src/services/cleanup';
import { createTestApp, registerVerified, type TestApp } from './helpers';

describe('runCleanup', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('süresi dolmuş kayıtları siler, geçerlilere dokunmaz', async () => {
    await registerVerified(t, 'temizlik', 'temizlik@ornek.com');
    const user = await t.db.selectFrom('users').select('id').where('username', '=', 'temizlik').executeTakeFirstOrThrow();

    const now = Date.now();
    const oldAi = new Date(now - 95 * 86_400_000);
    const freshAi = new Date(now - 5 * 86_400_000);
    const oldSession = new Date(now - 10 * 86_400_000);
    const past = new Date(now - 60_000);
    const future = new Date(now + 600_000);

    await t.db
      .insertInto('ai_usage')
      .values([
        { user_id: user.id, ip: '127.0.0.1', status: 1, model: 'm', units: 10, created_at: oldAi },
        { user_id: user.id, ip: '127.0.0.1', status: 1, model: 'm', units: 20, created_at: freshAi },
      ])
      .execute();

    await t.db
      .insertInto('sessions')
      .values({ token_hash: 'a'.repeat(64), user_id: user.id, created_at: oldSession, last_seen_at: oldSession })
      .execute();

    await t.db
      .insertInto('email_codes')
      .values({
        user_id: user.id,
        email: 'temizlik@ornek.com',
        code_hash: Buffer.alloc(32),
        code_salt: Buffer.alloc(16),
        sent_at: past,
        expires_at: past,
      })
      .execute();

    // Kodu dolmuş ama sıfırlama jetonu hâlâ geçerli satır silinmemeli
    await t.db
      .insertInto('password_codes')
      .values({
        user_id: user.id,
        email: 'temizlik@ornek.com',
        code_hash: null,
        code_salt: null,
        sent_at: past,
        expires_at: past,
        token_hash: 'b'.repeat(64),
        token_expires_at: future,
      })
      .execute();

    await t.db
      .insertInto('daily_activity')
      .values([
        { day: new Date(now - 200 * 86_400_000).toISOString().slice(0, 10), visitor: 'g:eski', user_id: null, is_member: false, runs: 1 },
        { day: new Date(now - 10 * 86_400_000).toISOString().slice(0, 10), visitor: 'g:yeni', user_id: null, is_member: false, runs: 1 },
      ])
      .execute();

    const first = await runCleanup(t.db, { AI_USAGE_RETENTION_DAYS: 90, ACTIVITY_RETENTION_DAYS: 180, SESSION_IDLE_DAYS: 7 });
    expect(first).toEqual({ aiUsage: 1, sessions: 1, emailCodes: 1, passwordCodes: 0, activity: 1 });
    const activityRows = await t.db.selectFrom('daily_activity').select('visitor').execute();
    expect(activityRows.map((r) => r.visitor)).toEqual(['g:yeni']);

    // Kalan geçerli kayıtlar duruyor olmalı
    const aiRows = await t.db.selectFrom('ai_usage').selectAll().execute();
    expect(aiRows).toHaveLength(1);
    expect(aiRows[0]!.units).toBe(20);

    // Şimdi şifre jetonunu da eskitip tekrar çalıştır
    await t.db.updateTable('password_codes').set({ token_expires_at: past }).where('user_id', '=', user.id).execute();
    const second = await runCleanup(t.db, { AI_USAGE_RETENTION_DAYS: 90, ACTIVITY_RETENTION_DAYS: 180, SESSION_IDLE_DAYS: 7 });
    expect(second).toEqual({ aiUsage: 0, sessions: 0, emailCodes: 0, passwordCodes: 1, activity: 0 });
  });
});
