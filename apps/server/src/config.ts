import { existsSync } from 'node:fs';
import { z } from 'zod';

/**
 * Sunucu ayarları ortam değişkenlerinden okunur ve başlangıçta doğrulanır (eski web.config appSettings'in karşılığı).
 * Geliştirmede çalışma klasöründe .env dosyası varsa yüklenir; sunucuda değerleri systemd EnvironmentFile verir.
 * Gizli değerler (anahtarlar, şifreler) yalnızca bu yollarla gelir, repoya yazılmaz.
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const int = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().default('postgres://oc:oc@localhost:5433/onlinecompiler'),

  // ---- Kod çalıştırma (runner) ----
  /** Boşsa dockerode varsayılanı: DOCKER_HOST veya işletim sisteminin yerel soketi. */
  DOCKER_HOST: z.string().optional(),
  /** Konteyner çalışma ortamı; sunucuda "runsc" (gVisor). Boşsa Docker'ın varsayılanı (runc). */
  RUNNER_RUNTIME: z.string().optional(),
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

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Geçersiz ayarlar:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}

export const config = parsed.data;
export type Config = typeof config;
