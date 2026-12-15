import { existsSync } from 'node:fs';
import { z } from 'zod';

/**
 * Sunucu ayarları ortam değişkenlerinden okunur ve başlangıçta doğrulanır (eski web.config appSettings'in karşılığı).
 * Geliştirmede apps/server/.env dosyası varsa yüklenir; sunucuda değerleri systemd EnvironmentFile verir.
 * Gizli değerler (anahtarlar, şifreler) yalnızca bu yollarla gelir, repoya yazılmaz.
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().default('postgres://oc:oc@localhost:5433/onlinecompiler'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Geçersiz ayarlar:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}

export const config = parsed.data;
export type Config = typeof config;
