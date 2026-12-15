import { existsSync } from 'node:fs';
import { z } from 'zod';

/**
 * Sunucu ayarları ortam değişkenlerinden okunur ve başlangıçta doğrulanır (eski web.config appSettings'in karşılığı).
 * Geliştirmede çalışma klasöründe .env dosyası varsa yüklenir; sunucuda değerleri systemd EnvironmentFile verir
 * (/etc/onlinecompiler/secrets.env). Gizli değerler (anahtarlar, şifreler) yalnızca bu yollarla gelir, repoya yazılmaz.
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const DEV_COOKIE_SECRET = 'gelistirme-icin-sabit-anahtar-yayinda-kullanmayin!!';

const int = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const optional = z
  .string()
  .optional()
  .transform((value) => (value && value.trim() ? value.trim() : undefined));
const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true' || value === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: int(8090),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Sitenin tarayıcıdaki adresi. CSRF kontrolü (Origin), Google dönüş adresi ve e-posta imzası bunu kullanır. */
  PUBLIC_URL: z.url().default('http://localhost:5173'),
  /** Önündeki vekil sunucu (Caddy). Örn. "loopback". Boşsa X-Forwarded-For okunmaz. */
  TRUST_PROXY: optional,
  /** Google girişindeki geçici çerezleri şifreler. En az 32 karakter; yayında mutlaka değiştirilmeli. */
  COOKIE_SECRET: z.string().min(32).default(DEV_COOKIE_SECRET),
  DATABASE_URL: z.string().default('postgres://oc:oc@localhost:5433/onlinecompiler'),

  // ---- Oturum ve hız sınırları ----
  /** Bu kadar gün kullanılmayan oturum kapanır. */
  SESSION_IDLE_DAYS: int(7),
  RATE_LIMIT_PER_MINUTE: int(10), // kod çalıştırma, kullanıcı/IP başına
  /** Aynı kullanıcı/IP'den aynı anda açık terminal oturumu. */
  MAX_SESSIONS_PER_CLIENT: int(1),
  LOGIN_LIMIT_PER_IP: int(30), // 5 dakikada
  LOGIN_FAIL_LIMIT_PER_USER: int(5), // LOGIN_LOCK_MINUTES içinde
  LOGIN_LOCK_MINUTES: int(15),
  REGISTER_LIMIT_PER_IP: int(20), // saatte
  EMAIL_SEND_LIMIT_PER_HOUR: int(5),

  // ---- Gizlilik metni (KVKK aydınlatma): veri sorumlusu ve saklama süreleri ----
  PRIVACY_OWNER: z.string().default('Online Compiler site yöneticisi'),
  PRIVACY_CONTACT: z.string().default('site yöneticisi'),
  AI_USAGE_RETENTION_DAYS: int(90),
  LOG_RETENTION_DAYS: int(30),

  // ---- Dış servisler (boşsa ilgili özellik kapalı) ----
  TURNSTILE_SITE_KEY: optional,
  TURNSTILE_SECRET: optional,
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  SMTP_HOST: optional,
  SMTP_PORT: int(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  SMTP_FROM: optional,

  // ---- Kod çalıştırma (runner) ----
  /** Boşsa dockerode varsayılanı: DOCKER_HOST veya işletim sisteminin yerel soketi. */
  DOCKER_HOST: optional,
  /** Konteyner çalışma ortamı; sunucuda "runsc" (gVisor). Boşsa Docker'ın varsayılanı (runc). */
  RUNNER_RUNTIME: optional,
  RUN_TIMEOUT_SECONDS: int(10),
  INTERACTIVE_TIMEOUT_SECONDS: int(60),
  COMPILE_TIMEOUT_SECONDS: int(30),
  MAX_OUTPUT_KB: int(64),
  MAX_CONCURRENT_RUNS: int(3),
  QUEUE_WAIT_SECONDS: int(20),
  RUN_MEMORY_MB: int(256),
  COMPILE_MEMORY_MB: int(512),
  RUN_CPUS: z.coerce.number().positive().default(0.5),
  RUN_PIDS_LIMIT: int(64),
  /** Her imaj için hazır bekletilen konteyner sayısı (0: havuz kapalı). */
  RUNNER_POOL_SIZE: z.coerce.number().int().min(0).default(1),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error('Geçersiz ayarlar:\n' + z.prettifyError(parsed.error));
  const config = parsed.data;
  if (config.NODE_ENV === 'production' && config.COOKIE_SECRET === DEV_COOKIE_SECRET) {
    throw new Error('Yayında COOKIE_SECRET ayarlanmalı (en az 32 karakter, rastgele).');
  }
  return config;
}

export const isDevelopment = (config: Config) => config.NODE_ENV !== 'production';
