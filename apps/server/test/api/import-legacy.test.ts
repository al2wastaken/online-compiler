import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importLegacyData } from '../../src/db/import-legacy';
import { Browser, createTestApp, type TestApp } from './helpers';

describe('importLegacyData', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('SQL Server dışa aktarımını taşır, eski PBKDF2 şifresiyle girişte argon2id yükseltir ve sayaçları düzeltir', async () => {
    const salt = randomBytes(16);
    const hash = pbkdf2Sync('eski-sifre-123', salt, 100_000, 32, 'sha256');
    const now = new Date().toISOString();

    const counts = await importLegacyData(t.db, {
      version: 1,
      languages: [{ id: 99, name: 'Python 3.12' }],
      users: [
        {
          id: 42,
          username: 'eskiKullanici',
          passwordHashBase64: hash.toString('base64'),
          passwordSaltBase64: salt.toString('base64'),
          iterations: 100_000,
          email: 'Eski@Ornek.COM',
          emailVerified: true,
          googleSub: null,
          googleEmail: null,
          theme: 'monokai',
          createdAt: now,
        },
      ],
      workspaces: [
        {
          id: 10,
          userId: 42,
          languageId: 99, // ada göre 1'e (Python 3.12) eşlenmeli
          name: 'Taşınan Proje',
          activeFile: 'main.py',
          createdAt: now,
          updatedAt: now,
        },
      ],
      workspaceFiles: [
        {
          id: 50,
          workspaceId: 10,
          name: 'main.py',
          content: 'print("merhaba")',
          sortOrder: 0,
        },
      ],
      aiConversations: [
        {
          id: '7',
          workspaceId: 10,
          title: 'İlk sohbet',
          createdAt: now,
          updatedAt: now,
        },
      ],
      aiMessages: [
        {
          id: '100',
          conversationId: '7',
          role: 'user',
          text: 'Bunu açıkla',
          thoughts: null,
          steps: null,
          changes: null,
          applied: null,
          model: null,
          inputTokens: null,
          outputTokens: null,
          thoughtTokens: null,
          units: null,
          createdAt: now,
        },
        {
          id: '101',
          conversationId: '7',
          role: 'model',
          text: 'Merhaba yazdırır.',
          thoughts: 'Kısa bir print çağrısı.',
          steps: JSON.stringify([{ kind: 'run', ok: true }]),
          changes: null,
          applied: false,
          model: 'gemini-3.8-flash',
          inputTokens: 10,
          outputTokens: 20,
          thoughtTokens: 5,
          units: 35,
          createdAt: now,
        },
      ],
      aiUsage: [
        {
          id: '500',
          userId: 42,
          ip: '127.0.0.1',
          fingerprint: null,
          deviceKey: null,
          status: 1,
          model: 'gemini-3.8-flash',
          units: 35,
          inputTokens: 10,
          cachedTokens: 0,
          outputTokens: 20,
          thoughtTokens: 5,
          createdAt: now,
        },
      ],
    });

    expect(counts).toEqual({
      users: 1,
      workspaces: 1,
      workspaceFiles: 1,
      aiConversations: 1,
      aiMessages: 2,
      aiUsage: 1,
    });

    // Dil eşleşmesi kontrolü
    const ws = await t.db.selectFrom('workspaces').selectAll().where('id', '=', 10).executeTakeFirstOrThrow();
    expect(ws.language_id).toBe(1);

    // Eski PBKDF2 şifresiyle giriş yapılabilmeli ve hash argon2id'ye yükseltilmeli
    const browser = new Browser(t.app);
    const login = await browser.post('/api/auth/login', { username: 'eskikullanici', password: 'eski-sifre-123' });
    expect(login.statusCode).toBe(200);

    const updatedUser = await t.db.selectFrom('users').select(['email', 'password_hash', 'theme']).where('id', '=', 42).executeTakeFirstOrThrow();
    expect(updatedUser.email).toBe('eski@ornek.com');
    expect(updatedUser.theme).toBe('monokai');
    expect(updatedUser.password_hash.startsWith('$argon2id$')).toBe(true);

    // Dolu veritabanına --force olmadan ikinci aktarım reddedilmeli
    await expect(importLegacyData(t.db, { version: 1 })).rejects.toThrow(/zaten kullanıcı var/);

    // Yeni kayıt eklenince IDENTITY çakışması olmamalı (id > 42)
    const reg = await new Browser(t.app).post('/api/auth/register', {
      username: 'yeniKullanici',
      email: 'yeni@ornek.com',
      password: 'yeni-sifre-123',
    });
    expect(reg.statusCode).toBe(200);
    const created = await t.db.selectFrom('users').select('id').where('username', '=', 'yeniKullanici').executeTakeFirstOrThrow();
    expect(created.id).toBeGreaterThan(42);
  });
});
