import type { FastifyBaseLogger } from 'fastify';
import type { Kysely } from 'kysely';
import type { Config } from './config';
import type { Database } from './db/schema';
import type { CodeRunner } from './runner/code-runner';
import type { GoogleAuth } from './security/google';
import type { Mailer } from './security/mailer';
import { RateLimiter } from './security/rate-limiter';
import type { SessionStore } from './security/sessions';
import type { Turnstile } from './security/turnstile';
import type { ActivityTracker } from './services/activity';
import type { LanguageRepository } from './services/languages';

/** Sunucunun paylaşılan parçaları. Bir kez oluşturulur ve route'lara verilir. */
export interface AppContext {
  config: Config;
  db: Kysely<Database>;
  runner: CodeRunner;
  languages: LanguageRepository;
  sessions: SessionStore;
  mailer: Mailer;
  turnstile: Turnstile;
  google: GoogleAuth;
  limits: Limits;
  /** Günlük kullanım ölçümü (misafir / üye açılış, çalıştırma, AI mesajı). */
  activity: ActivityTracker;
  log: FastifyBaseLogger;
}

export interface Limits {
  /** Kod çalıştırma: kullanıcı/IP başına dakikada. */
  runs: RateLimiter;
  /** IP başına 5 dakikada giriş denemesi (IP paylaşılabildiği için çok düşük tutulmaz). */
  login: RateLimiter;
  /** Kullanıcı adı başına hatalı giriş; dolunca hesap LOGIN_LOCK_MINUTES kilitli. */
  loginFail: RateLimiter;
  /** IP başına saatte yeni hesap. */
  register: RateLimiter;
  /** Kullanıcı / adres başına saatte e-posta. */
  emailSend: RateLimiter;
  /** Aynı adrese yeni kod için bekleme (60 sn). */
  emailWait: RateLimiter;
  /** Kullanıcı başına saatte paylaşım bağlantısı oluşturma / güncelleme. */
  shares: RateLimiter;
}

export function createLimits(config: Config): Limits {
  const minute = 60_000;
  return {
    runs: new RateLimiter(config.RATE_LIMIT_PER_MINUTE, minute),
    login: new RateLimiter(config.LOGIN_LIMIT_PER_IP, 5 * minute),
    loginFail: new RateLimiter(config.LOGIN_FAIL_LIMIT_PER_USER, config.LOGIN_LOCK_MINUTES * minute),
    register: new RateLimiter(config.REGISTER_LIMIT_PER_IP, 60 * minute),
    emailSend: new RateLimiter(config.EMAIL_SEND_LIMIT_PER_HOUR, 60 * minute),
    emailWait: new RateLimiter(1, minute),
    shares: new RateLimiter(30, 60 * minute),
  };
}
