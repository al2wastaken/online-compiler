import pino from 'pino';
import { buildApp } from './app';
import { loadConfig } from './config';
import { createLimits, type AppContext } from './context';
import { createDb } from './db/client';
import { migrateToLatest } from './db/migrate';
import { CodeRunner } from './runner/code-runner';
import { settingsFromConfig } from './runner/types';
import { GoogleAuth } from './security/google';
import { Mailer } from './security/mailer';
import { SessionStore } from './security/sessions';
import { Turnstile } from './security/turnstile';
import { ActivityTracker } from './services/activity';
import { startCleanupJob } from './services/cleanup';
import { LanguageRepository } from './services/languages';

/** Sunucunun giriş noktası: ayarlar → veritabanı (migration) → runner → HTTP. */
const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });
const db = createDb(config.DATABASE_URL);
const applied = await migrateToLatest(db);
if (applied.length) log.info(`Migration uygulandı: ${applied.join(', ')}`);

const runner = new CodeRunner(settingsFromConfig(config));
const ctx: AppContext = {
  config,
  db,
  runner,
  languages: new LanguageRepository(db),
  sessions: new SessionStore(db, config.SESSION_IDLE_DAYS),
  mailer: new Mailer(config, log),
  turnstile: new Turnstile(config, log),
  google: new GoogleAuth(config, log),
  limits: createLimits(config),
  activity: new ActivityTracker(db, config.COOKIE_SECRET, log),
  log,
};

const app = buildApp(ctx);
const stopCleanup = startCleanupJob(db, config, log);

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  log.info(`${signal} alındı, kapatılıyor.`);
  stopCleanup();
  await app.close();
  await runner.close();
  await db.destroy();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.HOST, port: config.PORT });
