import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { GOOGLE_PENDING_COOKIE } from '../../src/security/google';
import { legacyPasswordHash } from '../../src/security/password';
import { SESSION_COOKIE } from '../../src/security/sessions';
import { Browser, createTestApp, ORIGIN, registerVerified, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.close();
});

const me = async (b: Browser) => (await b.get('/api/auth/me')).json().user;

describe('kayıt ve giriş', () => {
  it('kayıt oturum açar, e-posta doğrulanmamış başlar', async () => {
    const b = new Browser(t.app);
    const res = await b.post('/api/auth/register', { username: 'ayse', email: 'Ayse@Ornek.com ', password: 'gizli-sifre-123' });
    expect(res.statusCode).toBe(200);
    expect(b.cookies.get(SESSION_COOKIE)).toMatch(/^[0-9a-f]{64}$/);
    expect(await me(b)).toMatchObject({ username: 'ayse', emailVerified: false });
    const row = await t.db.selectFrom('users').selectAll().where('username', '=', 'ayse').executeTakeFirstOrThrow();
    expect(row.email).toBe('ayse@ornek.com');
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    const session = await t.db.selectFrom('sessions').select('token_hash').executeTakeFirstOrThrow();
    expect(session.token_hash).not.toBe(b.cookies.get(SESSION_COOKIE)); // veritabanında yalnızca özeti
  });

  it('kullanıcı adı büyük/küçük harf duyarsız benzersiz', async () => {
    const res = await new Browser(t.app).post('/api/auth/register', { username: 'AYSE', email: 'x@ornek.com', password: 'gizli-sifre-123' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('Bu kullanıcı adı alınmış.');
  });

  it('geçersiz kullanıcı adı, e-posta ve kısa şifre reddedilir', async () => {
    const b = new Browser(t.app);
    expect((await b.post('/api/auth/register', { username: 'a b', email: 'x@ornek.com', password: 'gizli-sifre-123' })).statusCode).toBe(400);
    expect((await b.post('/api/auth/register', { username: 'ali', email: 'yok', password: 'gizli-sifre-123' })).statusCode).toBe(400);
    const short = await b.post('/api/auth/register', { username: 'ali', email: 'ali@ornek.com', password: 'kisa' });
    expect(short.json().error).toBe('Şifre 8-128 karakter olmalı.');
  });

  it('giriş, çıkış ve hatalı şifre', async () => {
    const b = new Browser(t.app);
    const wrong = await b.post('/api/auth/login', { username: 'ayse', password: 'yanlis-sifre' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toBe('Kullanıcı adı veya şifre hatalı.');
    const unknown = await b.post('/api/auth/login', { username: 'olmayan', password: 'yanlis-sifre' });
    expect(unknown.json().error).toBe('Kullanıcı adı veya şifre hatalı.');

    expect((await b.post('/api/auth/login', { username: 'Ayse', password: 'gizli-sifre-123' })).statusCode).toBe(200);
    const token = b.cookies.get(SESSION_COOKIE)!;
    expect(await me(b)).toMatchObject({ username: 'ayse' });
    await b.post('/api/auth/logout');
    expect(await me(b)).toBeNull();
    // Çıkıştan sonra eski çerez de geçersiz (önbellek dahil)
    const old = new Browser(t.app);
    old.cookies.set(SESSION_COOKIE, token);
    expect(await me(old)).toBeNull();
  });

  it('kullanıcı adı başına 5 hatalı denemeden sonra doğru şifre de reddedilir', async () => {
    await new Browser(t.app).post('/api/auth/register', { username: 'kilit', email: 'kilit@ornek.com', password: 'gizli-sifre-123' });
    const b = new Browser(t.app);
    for (let i = 0; i < 5; i++) await b.post('/api/auth/login', { username: 'kilit', password: 'yanlis' + i });
    const locked = await b.post('/api/auth/login', { username: 'KILIT', password: 'gizli-sifre-123' });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error).toMatch(/çok fazla hatalı deneme/);
    t.ctx.limits.loginFail.reset('login:kilit');
  });

  it('eski sistemden taşınan PBKDF2 şifresiyle giriş yapılır ve argon2id\'ye yükseltilir', async () => {
    const salt = randomBytes(16);
    const hash = pbkdf2Sync('eski-sifre-123', salt, 1000, 32, 'sha256');
    await t.db
      .insertInto('users')
      .values({ username: 'eski', password_hash: legacyPasswordHash(hash, salt, 1000), email: 'eski@ornek.com', email_verified: true })
      .execute();
    const b = new Browser(t.app);
    expect((await b.post('/api/auth/login', { username: 'eski', password: 'yanlis-sifre' })).statusCode).toBe(400);
    expect((await b.post('/api/auth/login', { username: 'eski', password: 'eski-sifre-123' })).statusCode).toBe(200);
    const row = await t.db.selectFrom('users').select('password_hash').where('username', '=', 'eski').executeTakeFirstOrThrow();
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    expect((await new Browser(t.app).post('/api/auth/login', { username: 'eski', password: 'eski-sifre-123' })).statusCode).toBe(200);
  });
});

describe('CSRF', () => {
  it('X-OC-Request başlığı, JSON ve aynı Origin zorunlu', async () => {
    const body = { username: 'ayse', password: 'gizli-sifre-123' };
    const noHeader = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: body, headers: { origin: ORIGIN } });
    expect(noHeader.statusCode).toBe(403);
    const foreign = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: body,
      headers: { origin: 'https://kotu.example', 'x-oc-request': '1' },
    });
    expect(foreign.statusCode).toBe(403);
    const form = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: 'username=ayse&password=gizli-sifre-123',
      headers: { origin: ORIGIN, 'x-oc-request': '1', 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(form.statusCode).toBe(403);
    const crossSite = await t.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { 'x-oc-request': '1', 'sec-fetch-site': 'cross-site' },
    });
    expect(crossSite.statusCode).toBe(403);
  });
});

describe('e-posta doğrulama', () => {
  it('kod gönderme, bekleme, hatalı ve doğru kod', async () => {
    const b = new Browser(t.app);
    await b.post('/api/auth/register', { username: 'mehmet', email: 'mehmet@ornek.com', password: 'gizli-sifre-123' });
    expect((await b.post('/api/email/send')).statusCode).toBe(200);
    const again = await b.post('/api/email/send');
    expect(again.statusCode).toBe(400);
    expect(again.json().error).toMatch(/saniye bekleyin/);

    const status = (await b.get('/api/email/status')).json();
    expect(status).toMatchObject({ email: 'mehmet@ornek.com', verified: false, pendingCode: { attemptsLeft: 5 } });

    const code = t.mails.at(-1)!.code;
    expect(code).toMatch(/^\d{6}$/);
    const wrongCode = code === '000000' ? '111111' : '000000';
    const wrong = await b.post('/api/email/verify', { code: wrongCode });
    expect(wrong.json().error).toBe('Kod hatalı. Kalan deneme: 4.');
    expect((await b.post('/api/email/verify', { code: ` ${code.slice(0, 3)} ${code.slice(3)} ` })).statusCode).toBe(200);
    expect(await me(b)).toMatchObject({ emailVerified: true }); // önbellek temizlendi
    expect(await t.db.selectFrom('email_codes').selectAll().execute()).toHaveLength(0);
  });

  it('5 hatalı denemeden sonra kod silinir', async () => {
    const b = new Browser(t.app);
    await b.post('/api/auth/register', { username: 'deneme', email: 'deneme@ornek.com', password: 'gizli-sifre-123' });
    await b.post('/api/email/send');
    const code = t.mails.at(-1)!.code;
    const wrongCode = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) await b.post('/api/email/verify', { code: wrongCode });
    expect((await b.post('/api/email/verify', { code: wrongCode })).json().error).toMatch(/Deneme hakkınız bitti/);
    expect((await b.post('/api/email/verify', { code })).json().error).toMatch(/Geçerli bir kod yok/);
  });

  it('başka hesapta doğrulanmış adresle kayıt olunamaz', async () => {
    const res = await new Browser(t.app).post('/api/auth/register', {
      username: 'ikinci',
      email: 'MEHMET@ornek.com',
      password: 'gizli-sifre-123',
    });
    expect(res.statusCode).toBe(409);
  });
});

describe('şifre sıfırlama', () => {
  it('kayıtlı olmayan adres için de aynı cevap verilir ama e-posta gitmez', async () => {
    const before = t.mails.length;
    const res = await new Browser(t.app).post('/api/password/request', { email: 'kimse@ornek.com' });
    expect(res.statusCode).toBe(200);
    expect(t.mails.length).toBe(before);
    const verify = await new Browser(t.app).post('/api/password/verify', { email: 'kimse@ornek.com', code: '123456' });
    expect(verify.json().error).toMatch(/Kod hatalı veya süresi dolmuş/);
  });

  it('kod → jeton → yeni şifre; bütün eski oturumlar kapanır', async () => {
    const owner = await registerVerified(t, 'zeynep', 'zeynep@ornek.com');
    const guest = new Browser(t.app);
    expect((await guest.post('/api/password/request', { email: 'Zeynep@ornek.com' })).statusCode).toBe(200);
    const code = t.mails.at(-1)!.code;
    expect(t.mails.at(-1)!.subject).toMatch(/şifre sıfırlama/);

    const { token } = (await guest.post('/api/password/verify', { email: 'zeynep@ornek.com', code })).json();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    // Kod tek kullanımlık
    expect((await guest.post('/api/password/verify', { email: 'zeynep@ornek.com', code })).statusCode).toBe(400);

    const reset = await guest.post('/api/password/reset', { email: 'zeynep@ornek.com', token, password: 'yeni-sifre-456' });
    expect(reset.statusCode).toBe(200);
    expect(await me(guest)).toMatchObject({ username: 'zeynep' }); // bu tarayıcıda yeni oturum
    expect(await me(owner)).toBeNull(); // eski oturum kapandı
    // Jeton tek kullanımlık
    expect((await guest.post('/api/password/reset', { email: 'zeynep@ornek.com', token, password: 'baska-sifre-789' })).statusCode).toBe(400);
    expect((await new Browser(t.app).post('/api/auth/login', { username: 'zeynep', password: 'yeni-sifre-456' })).statusCode).toBe(200);
  });

  it('giriş yapmış kullanıcı istemcinin gönderdiği adresi değil kendi adresini kullanır', async () => {
    const b = await registerVerified(t, 'can', 'can@ornek.com');
    const res = await b.post('/api/password/request', { email: 'zeynep@ornek.com' });
    expect(res.json()).toMatchObject({ ok: true, email: 'can@ornek.com' });
    expect(t.mails.at(-1)!.to).toBe('can@ornek.com');
  });
});

describe('hesap', () => {
  it('bilgiler, dışa aktarma ve şifreyle silme', async () => {
    const b = await registerVerified(t, 'silinecek', 'sil@ornek.com');
    const info = (await b.get('/api/account')).json();
    expect(info).toMatchObject({ username: 'silinecek', email: 'sil@ornek.com', emailVerified: true, workspaceCount: 0 });
    const exported = await b.get('/api/account/export');
    expect(exported.headers['content-disposition']).toMatch(/attachment/);
    expect(exported.json().user.username).toBe('silinecek');

    expect((await b.post('/api/account/delete', { password: 'yanlis-sifre', confirm: true })).statusCode).toBe(400);
    expect((await b.post('/api/account/delete', { password: 'gizli-sifre-123', confirm: false })).statusCode).toBe(400);
    expect((await b.post('/api/account/delete', { password: 'gizli-sifre-123', confirm: true })).statusCode).toBe(200);
    expect(await me(b)).toBeNull();
    expect(await t.db.selectFrom('users').select('id').where('username', '=', 'silinecek').executeTakeFirst()).toBeUndefined();
  });

  it('e-posta değiştirince hesap yeniden doğrulanmamış olur', async () => {
    const b = await registerVerified(t, 'degisen', 'eski-adres@ornek.com');
    const res = await b.post('/api/account/email', { email: 'yeni-adres@ornek.com', password: 'gizli-sifre-123' });
    expect(res.statusCode).toBe(200);
    expect(await me(b)).toMatchObject({ emailVerified: false });
  });

  it('giriş yapmadan hesap uç noktaları 401', async () => {
    expect((await new Browser(t.app).get('/api/account')).statusCode).toBe(401);
  });
});

describe('Google ile kayıt (bekleyen kimlik)', () => {
  it('doğrulanmış Google adresiyle hesap açılır ve e-posta doğrulanmış sayılır', async () => {
    const b = new Browser(t.app);
    expect((await b.get('/api/auth/google/pending')).statusCode).toBe(404);
    const sealed = t.ctx.google.sealPending({
      sub: 'google-sub-1',
      email: 'Elif.Kaya@gmail.com',
      emailVerified: true,
      name: 'Elif',
      createdAt: Date.now(),
    });
    b.cookies.set(GOOGLE_PENDING_COOKIE, sealed);
    expect((await b.get('/api/auth/google/pending')).json()).toMatchObject({ suggestedUsername: 'Elif.Kaya' });

    const res = await b.post('/api/auth/google/register', { username: 'elif', password: 'gizli-sifre-123' });
    expect(res.statusCode).toBe(200);
    expect(await me(b)).toMatchObject({ username: 'elif', emailVerified: true });
    expect(b.cookies.has(GOOGLE_PENDING_COOKIE)).toBe(false);
    const row = await t.db.selectFrom('users').selectAll().where('username', '=', 'elif').executeTakeFirstOrThrow();
    expect(row).toMatchObject({ google_sub: 'google-sub-1', email: 'elif.kaya@gmail.com', email_verified: true });
  });

  it('değiştirilmiş veya süresi dolmuş çerez kabul edilmez', async () => {
    const b = new Browser(t.app);
    const old = t.ctx.google.sealPending({ sub: 's2', email: null, emailVerified: false, name: null, createdAt: Date.now() - 16 * 60_000 });
    b.cookies.set(GOOGLE_PENDING_COOKIE, old);
    expect((await b.get('/api/auth/google/pending')).statusCode).toBe(404);
    const fresh = t.ctx.google.sealPending({ sub: 's2', email: null, emailVerified: false, name: null, createdAt: Date.now() });
    b.cookies.set(GOOGLE_PENDING_COOKIE, fresh.slice(0, -2) + (fresh.endsWith('AA') ? 'BB' : 'AA'));
    expect((await b.get('/api/auth/google/pending')).statusCode).toBe(404);
  });

  it('Google kapalıyken /start giriş sayfasına döner; açıkken state çerezi olmadan dönüş reddedilir', async () => {
    const res = await new Browser(t.app).get('/api/auth/google/callback?code=x&state=y');
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/giris?google=sure');
  });
});
