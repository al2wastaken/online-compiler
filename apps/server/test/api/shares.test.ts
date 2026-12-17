import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isShareCode, newShareCode } from '../../src/services/shares';
import { activityReport } from '../../src/stats';
import { Browser, createTestApp, registerVerified, type TestApp } from './helpers';

let t: TestApp;
let ali: Browser;
let veli: Browser;
beforeAll(async () => {
  t = await createTestApp();
  ali = await registerVerified(t, 'ali', 'ali@ornek.com');
  veli = await registerVerified(t, 'veli', 'veli@ornek.com');
});
afterAll(async () => {
  await t?.close();
});

const workspace = (content: string) => ({
  name: 'Paylaşılan',
  languageId: 1,
  activeFile: 'util.py',
  files: [
    { name: 'main.py', content },
    { name: 'util.py', content: 'def f():\n    return 42\n' },
  ],
});

describe('paylaşım kodu', () => {
  it('10 karakter, karışan harfler yok, her seferinde farklı', () => {
    const codes = new Set(Array.from({ length: 200 }, () => newShareCode()));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(isShareCode(code)).toBe(true);
    expect(isShareCode('../../etc')).toBe(false);
    expect(isShareCode('abcdefghi0')).toBe(false); // 0 alfabede yok
  });
});

describe('paylaşım API', () => {
  it('oluştur, misafir görüntüle, güncelle (kod aynı), kaldır', async () => {
    const { id } = (await ali.post('/api/workspaces', workspace('print(1)'))).json();
    expect((await ali.get(`/api/workspaces/${id}/share`)).json()).toEqual({ share: null });

    const created = await ali.post(`/api/workspaces/${id}/share`);
    expect(created.statusCode).toBe(200);
    const code: string = created.json().share.code;
    expect(isShareCode(code)).toBe(true);

    // Misafir görür; sahibinin kendi açması sayılmaz
    const guest = new Browser(t.app);
    const viewed = await guest.get(`/api/shares/${code}`);
    expect(viewed.statusCode).toBe(200);
    expect(viewed.json().share).toMatchObject({
      code,
      name: 'Paylaşılan',
      languageId: 1,
      languageName: 'Python 3.12',
      activeFile: 'util.py',
      files: [
        { name: 'main.py', content: 'print(1)' },
        { name: 'util.py', content: 'def f():\n    return 42\n' },
      ],
    });
    expect(viewed.body).not.toContain('ali'); // paylaşanın adı / e-postası gönderilmez
    await ali.get(`/api/shares/${code}`);
    expect((await guest.post(`/api/shares/${code}/copy`)).statusCode).toBe(200);
    expect((await ali.get(`/api/workspaces/${id}/share`)).json().share).toMatchObject({ code, views: 1, copies: 1 });

    // Workspace değişti: bağlantı eski kopyayı gösterir, "Güncelle" ile yenilenir, kod değişmez
    await ali.put(`/api/workspaces/${id}`, workspace('print(2)'));
    expect((await guest.get(`/api/shares/${code}`)).json().share.files[0].content).toBe('print(1)');
    expect((await ali.post(`/api/workspaces/${id}/share`)).json().share.code).toBe(code);
    expect((await guest.get(`/api/shares/${code}`)).json().share.files[0].content).toBe('print(2)');

    const report = await activityReport(t.db, 1);
    expect(report.shares).toEqual({ created: 1, active: 1, views: 3, copies: 1 });

    expect((await ali.delete(`/api/workspaces/${id}/share`)).statusCode).toBe(200);
    expect((await guest.get(`/api/shares/${code}`)).statusCode).toBe(404);
    expect((await guest.post(`/api/shares/${code}/copy`)).statusCode).toBe(404);
  });

  it('başkasının workspace\'i paylaşılamaz; misafir paylaşamaz; workspace silinince bağlantı da gider', async () => {
    const { id } = (await ali.post('/api/workspaces', workspace('print(3)'))).json();
    expect((await veli.post(`/api/workspaces/${id}/share`)).statusCode).toBe(404);
    expect((await new Browser(t.app).post(`/api/workspaces/${id}/share`)).statusCode).toBe(401);

    const { code } = (await ali.post(`/api/workspaces/${id}/share`)).json().share;
    // Başkası kaldıramaz
    await veli.delete(`/api/workspaces/${id}/share`);
    expect((await veli.get(`/api/shares/${code}`)).statusCode).toBe(200);

    await ali.delete(`/api/workspaces/${id}`);
    expect((await veli.get(`/api/shares/${code}`)).statusCode).toBe(404);
  });

  it('geçersiz kod 404, CSRF başlığı olmadan sayaç artmaz', async () => {
    const guest = new Browser(t.app);
    expect((await guest.get('/api/shares/yok')).statusCode).toBe(404);
    expect((await guest.get(`/api/shares/${newShareCode()}`)).statusCode).toBe(404);
    expect((await guest.send('POST', `/api/shares/${newShareCode()}/copy`, {})).statusCode).toBe(403);
  });

  it('verilerimi indir paylaşımları da içerir', async () => {
    const { id } = (await ali.post('/api/workspaces', workspace('print(4)'))).json();
    await ali.post(`/api/workspaces/${id}/share`);
    const data = (await ali.get('/api/account/export')).json();
    expect(data.shares.length).toBeGreaterThanOrEqual(1);
    expect(data.shares.at(-1)).toMatchObject({ workspace_id: id, name: 'Paylaşılan' });
  });
});
