import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

const python = (files = [{ name: 'main.py', content: 'print(1)' }]) => ({
  name: 'Deneme',
  languageId: 1,
  activeFile: 'main.py',
  files,
});

describe('diller ve tema', () => {
  it('diller örnekleriyle gelir, komutlar ve imajlar tarayıcıya gönderilmez', async () => {
    const res = await new Browser(t.app).get('/api/languages');
    expect(res.statusCode).toBe(200);
    const { languages } = res.json();
    expect(languages).toHaveLength(12);
    expect(languages[11]).toMatchObject({ id: 8, kind: 'notes', compiled: false });
    expect(languages[7]).toMatchObject({ id: 9, kind: 'sql', sqlDialect: 'postgres', fileName: 'main.sql' });
    expect(languages.filter((l: { kind: string }) => l.kind === 'sql').map((l: { sqlDialect: string }) => l.sqlDialect)).toEqual([
      'postgres',
      'mysql',
      'tsql',
      'sqlite',
    ]);
    expect(languages[0]).toMatchObject({ id: 1, fileName: 'main.py', compiled: false });
    expect(languages[0].examples.length).toBeGreaterThan(0);
    expect(res.body).not.toContain('docker_image');
    expect(res.body).not.toContain('onlinecompiler/');
  });

  it('tema kaydedilir, listede olmayan değer reddedilir', async () => {
    expect((await ali.put('/api/theme', { theme: 'dracula' })).statusCode).toBe(200);
    expect((await ali.get('/api/theme')).json().theme).toBe('dracula');
    expect((await ali.put('/api/theme', { theme: '<script>' })).statusCode).toBe(400);
    expect((await new Browser(t.app).put('/api/theme', { theme: 'nord' })).statusCode).toBe(401);
  });
});

describe('workspace API', () => {
  it('oluşturma, listeleme, güncelleme ve silme', async () => {
    const created = await ali.post('/api/workspaces', python());
    expect(created.statusCode).toBe(200);
    const { id } = created.json();

    const files = [
      { name: 'main.py', content: 'from util import f\nprint(f())' },
      { name: 'util.py', content: 'def f():\n    return 42' },
    ];
    const updated = await ali.put(`/api/workspaces/${id}`, {
      ...python(files),
      name: '  Proje\u0007 ',
      activeFile: 'util.py',
    });
    expect(updated.statusCode).toBe(200);

    const list = (await ali.get('/api/workspaces')).json().workspaces;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, name: 'Proje', languageId: 1, activeFile: 'util.py', files });

    expect((await ali.delete(`/api/workspaces/${id}`)).statusCode).toBe(200);
    expect((await ali.get('/api/workspaces')).json().workspaces).toHaveLength(0);
  });

  it('klasördeki dosyalar yollarıyla saklanır; çok derin ve geçersiz klasörler reddedilir', async () => {
    const files = [
      { name: 'main.py', content: 'from lib.util import f' },
      { name: 'lib/util.py', content: 'def f(): pass' },
      { name: 'lib/veri/a.csv', content: '1' },
    ];
    const { id } = (await ali.post('/api/workspaces', { ...python(files), activeFile: 'lib/util.py' })).json();
    const saved = (await ali.get('/api/workspaces')).json().workspaces.find((w: { id: number }) => w.id === id);
    expect(saved).toMatchObject({ activeFile: 'lib/util.py', files });
    const bad = async (name: string) =>
      (
        await ali.post(
          '/api/workspaces',
          python([
            { name: 'main.py', content: '' },
            { name, content: '' },
          ]),
        )
      ).statusCode;
    expect(await bad('a/b/c/d/x.py')).toBe(400);
    expect(await bad('lib/../x.py')).toBe(400);
    expect(await bad('lib.x/y.py')).toBe(400);
    await ali.delete(`/api/workspaces/${id}`);
  });

  it("başkasının workspace'i görülemez, değiştirilemez, silinemez", async () => {
    const { id } = (await ali.post('/api/workspaces', python())).json();
    expect((await veli.get('/api/workspaces')).json().workspaces).toHaveLength(0);
    expect((await veli.put(`/api/workspaces/${id}`, python())).statusCode).toBe(404);
    await veli.delete(`/api/workspaces/${id}`);
    expect((await ali.get('/api/workspaces')).json().workspaces).toHaveLength(1);
  });

  it('WorkspaceRules: dosya adı, uzantı, ana dosya ve dil kontrol edilir', async () => {
    const bad = async (body: object) => (await ali.post('/api/workspaces', body)).json().error as string;
    expect(
      await bad(
        python([
          { name: '../x.py', content: '' },
          { name: 'main.py', content: '' },
        ]),
      ),
    ).toBeTruthy();
    expect(await bad(python([{ name: 'main.exe', content: '' }]))).toBeTruthy();
    expect(await bad(python([{ name: 'util.py', content: '' }]))).toMatch(/Ana dosya/);
    expect(await bad({ ...python(), languageId: 999 })).toBe('Geçerli bir dil seçin.');
    expect(await bad({ ...python(), name: '   ' })).toMatch(/Çalışma ortamı adı/);
    // Aktif dosya listede yoksa ana dosya
    const { id } = (await ali.post('/api/workspaces', { ...python(), activeFile: 'yok.py' })).json();
    const ws = (await ali.get('/api/workspaces')).json().workspaces.find((w: { id: number }) => w.id === id);
    expect(ws.activeFile).toBe('main.py');
  });

  it('doğrulanmamış veya giriş yapmamış kullanıcı kullanamaz', async () => {
    expect((await new Browser(t.app).get('/api/workspaces')).statusCode).toBe(401);
    const b = new Browser(t.app);
    await b.post('/api/auth/register', { username: 'yeni', email: 'yeni@ornek.com', password: 'gizli-sifre-123' });
    const res = await b.post('/api/workspaces', python());
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('email_unverified');
  });

  it('kullanıcı başına en fazla 50 workspace', async () => {
    const b = await registerVerified(t, 'dolu', 'dolu@ornek.com');
    for (let i = 0; i < 50; i++) expect((await b.post('/api/workspaces', python())).statusCode).toBe(200);
    const res = await b.post('/api/workspaces', python());
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/En fazla 50/);
  });

  it('SQL çalışma ortamının veritabanı saklanır, okunur ve silinir; yalnızca sahibi erişir', async () => {
    const sql = { name: 'Veritabanı', languageId: 12, activeFile: 'main.sql', files: [{ name: 'main.sql', content: 'SELECT 1;' }] };
    const { id } = (await ali.post('/api/workspaces', sql)).json();
    expect((await ali.get(`/api/workspaces/${id}/database`)).json()).toEqual({ data: null });

    const db = Buffer.concat([Buffer.from('SQLite format 3\u0000'), Buffer.alloc(4080, 1)]).toString('base64');
    expect((await ali.put(`/api/workspaces/${id}/database`, { data: db })).statusCode).toBe(200);
    expect((await ali.get(`/api/workspaces/${id}/database`)).json()).toEqual({ data: db });

    // Başkası okuyamaz ve yazamaz
    expect((await veli.get(`/api/workspaces/${id}/database`)).statusCode).toBe(404);
    expect((await veli.put(`/api/workspaces/${id}/database`, { data: db })).statusCode).toBe(404);

    // SQLite olmayan dosya ve 2 MB'ı aşan veritabanı reddedilir
    const fake = Buffer.from('merhaba dünya, bu bir veritabanı değil').toString('base64');
    expect((await ali.put(`/api/workspaces/${id}/database`, { data: fake })).statusCode).toBe(400);
    const big = Buffer.concat([Buffer.from('SQLite format 3\u0000'), Buffer.alloc(2 * 1024 * 1024)]).toString('base64');
    expect((await ali.put(`/api/workspaces/${id}/database`, { data: big })).statusCode).toBe(400);

    // SQL olmayan çalışma ortamında veritabanı yok
    const { id: pyId } = (await ali.post('/api/workspaces', python())).json();
    expect((await ali.put(`/api/workspaces/${pyId}/database`, { data: db })).statusCode).toBe(400);

    expect((await ali.delete(`/api/workspaces/${id}/database`)).statusCode).toBe(200);
    expect((await ali.get(`/api/workspaces/${id}/database`)).json()).toEqual({ data: null });

    // Çalışma ortamı silinince veritabanı da silinir
    await ali.put(`/api/workspaces/${id}/database`, { data: db });
    expect((await ali.delete(`/api/workspaces/${id}`)).statusCode).toBe(200);
    const left = await t.ctx.db.selectFrom('workspace_databases').select('workspace_id').where('workspace_id', '=', id).execute();
    expect(left).toHaveLength(0);
    await ali.delete(`/api/workspaces/${pyId}`);
  });

  it("sağlık kontrolü veritabanını ve Docker'ı raporlar", async () => {
    t.ctx.runner = { checkDocker: async () => null } as unknown as typeof t.ctx.runner;
    const res = await new Browser(t.app).get('/api/health');
    expect(res.json()).toMatchObject({ database: 'ok', docker: 'ok' });
  });
});
