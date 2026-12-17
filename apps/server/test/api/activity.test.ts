import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activityReport, formatReport } from '../../src/stats';
import { Browser, createTestApp, registerVerified, type TestApp } from './helpers';

describe('kullanım ölçümü', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('misafir ve üyeyi gün başına tek satırda sayar, IP saklamaz', async () => {
    const guest = new Browser(t.app);
    for (let i = 0; i < 3; i++) expect((await guest.post('/api/visit')).statusCode).toBe(200);
    // CSRF başlığı olmadan sayılmaz
    expect((await guest.send('POST', '/api/visit', {})).statusCode).toBe(403);

    const member = await registerVerified(t, 'olcum', 'olcum@ornek.com');
    expect((await member.post('/api/visit')).statusCode).toBe(200);
    const user = await t.db.selectFrom('users').select('id').where('username', '=', 'olcum').executeTakeFirstOrThrow();

    await t.ctx.activity.recordNow({ userId: null, ip: '127.0.0.1' }, 'runs');
    await t.ctx.activity.recordNow({ userId: null, ip: '10.0.0.9' }, 'opens');
    await t.ctx.activity.recordNow({ userId: null, ip: '10.0.0.9' }, 'runs');
    await t.ctx.activity.recordNow({ userId: user.id, ip: '127.0.0.1' }, 'ai_messages');
    // Bir önceki gün de gelen misafir (geri dönen)
    await t.ctx.activity.recordNow({ userId: null, ip: '10.0.0.9' }, 'runs', new Date(Date.now() - 86_400_000));

    // record() beklenmez; kayıtların yazılması için kısa bekle
    await new Promise((resolve) => setTimeout(resolve, 100));
    const rows = await t.db.selectFrom('daily_activity').selectAll().execute();
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row.visitor).not.toContain('127.0.0.1');

    const report = await activityReport(t.db, 7);
    expect(report.opened).toEqual({ guest: 2, member: 1 });
    expect(report.ran).toEqual({ guest: 2, member: 0 });
    expect(report.usedAi).toEqual({ guest: 0, member: 1 });
    expect(report.runs).toEqual({ guest: 3, member: 0 });
    expect(report.returning).toEqual({ guest: 1, member: 0 });
    expect(report.signups).toBe(1);
    expect(report.days).toHaveLength(7);
    expect(report.days.at(-1)!.opened).toEqual({ guest: 2, member: 1 });
    expect(formatReport(report)).toContain('Kod çalıştıran kişi   : misafir 2, üye 0 (editörü açan misafirlere oranı: %100)');
  });
});
