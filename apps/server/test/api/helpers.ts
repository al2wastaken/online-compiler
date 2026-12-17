import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { sql, type Kysely } from 'kysely';
import pino from 'pino';
import pg from 'pg';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config';
import { createLimits, type AppContext } from '../../src/context';
import { createDb } from '../../src/db/client';
import { migrateToLatest } from '../../src/db/migrate';
import type { Database } from '../../src/db/schema';
import type { CodeRunner } from '../../src/runner/code-runner';
import { GoogleAuth } from '../../src/security/google';
import type { Mailer } from '../../src/security/mailer';
import { SessionStore } from '../../src/security/sessions';
import { Turnstile } from '../../src/security/turnstile';
import { ActivityTracker } from '../../src/services/activity';
import { LanguageRepository } from '../../src/services/languages';

export const ORIGIN = 'http://localhost:5173';
const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://oc:oc@localhost:5433/postgres';
const TEST_URL = process.env.TEST_DATABASE_URL ?? 'postgres://oc:oc@localhost:5433/onlinecompiler_test';

export interface SentMail {
  to: string;
  subject: string;
  code: string;
}

export interface TestApp {
  app: FastifyInstance;
  ctx: AppContext;
  db: Kysely<Database>;
  mails: SentMail[];
  close(): Promise<void>;
}

/** Boş bir test veritabanı (her dosyada şema sıfırlanır) üzerinde uygulamayı kurar. E-postalar mails dizisine düşer. */
export async function createTestApp(env: Record<string, string> = {}, runner?: CodeRunner): Promise<TestApp> {
  await ensureDatabase();
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_URL,
    PUBLIC_URL: ORIGIN,
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    ...env,
  });
  const db = createDb(config.DATABASE_URL, 4);
  await sql`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`.execute(db);
  await migrateToLatest(db);

  const log = pino({ level: 'silent' });
  const mails: SentMail[] = [];
  const mailer = {
    configured: true,
    available: true,
    async sendCode(to: string, subject: string, _body: string, code: string) {
      mails.push({ to, subject, code });
      return { loggedOnly: false };
    },
  } as unknown as Mailer;

  const ctx: AppContext = {
    config,
    db,
    runner: runner ?? ({} as CodeRunner), // çoğu API testi kod çalıştırmaz
    languages: new LanguageRepository(db),
    sessions: new SessionStore(db, config.SESSION_IDLE_DAYS),
    mailer,
    turnstile: new Turnstile(config, log),
    google: new GoogleAuth(config, log),
    limits: createLimits(config),
    activity: new ActivityTracker(db, config.COOKIE_SECRET, log),
    log,
  };
  const app = buildApp(ctx);
  await app.ready();
  return {
    app,
    ctx,
    db,
    mails,
    async close() {
      await app.close();
      await db.destroy();
    },
  };
}

async function ensureDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      'Test Postgres\'ine bağlanılamadı. Önce: docker compose -f docker-compose.dev.yml up -d',
      { cause: error },
    );
  }
  try {
    const name = new URL(TEST_URL).pathname.slice(1);
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${name.replace(/"/g, '')}"`);
  } finally {
    await client.end();
  }
}

/** Tarayıcı gibi davranan küçük istemci: çerezleri saklar, POST'lara CSRF başlıklarını ekler. */
export class Browser {
  readonly cookies = new Map<string, string>();

  constructor(private readonly app: FastifyInstance) {}

  get(url: string) {
    return this.send('GET', url);
  }

  post(url: string, body: unknown = {}, headers: Record<string, string> = {}) {
    return this.send('POST', url, body, { 'x-oc-request': '1', origin: ORIGIN, ...headers });
  }

  put(url: string, body: unknown = {}) {
    return this.send('PUT', url, body, { 'x-oc-request': '1', origin: ORIGIN });
  }

  delete(url: string) {
    return this.send('DELETE', url, undefined, { 'x-oc-request': '1', origin: ORIGIN });
  }

  async send(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await this.app.inject({
      method,
      url,
      headers: { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
      ...(body !== undefined ? { payload: body as object } : {}),
    });
    this.store(response);
    return response;
  }

  private store(response: LightMyRequestResponse): void {
    for (const cookie of response.cookies) {
      const expired = cookie.maxAge === 0 || (cookie.expires && cookie.expires.getTime() < Date.now()) || cookie.value === '';
      if (expired) this.cookies.delete(cookie.name);
      else this.cookies.set(cookie.name, cookie.value);
    }
  }
}

/** Kayıt + e-posta doğrulama: doğrulanmış kullanıcıyla oturum açmış bir tarayıcı döndürür. */
export async function registerVerified(t: TestApp, username: string, email: string, password = 'gizli-sifre-123') {
  const browser = new Browser(t.app);
  const reg = await browser.post('/api/auth/register', { username, email, password });
  if (reg.statusCode !== 200) throw new Error(`Kayıt başarısız: ${reg.body}`);
  await browser.post('/api/email/send');
  const code = t.mails.filter((m) => m.to === email).at(-1)!.code;
  const verify = await browser.post('/api/email/verify', { code });
  if (verify.statusCode !== 200) throw new Error(`Doğrulama başarısız: ${verify.body}`);
  return browser;
}
