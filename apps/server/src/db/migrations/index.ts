import type { Migration, MigrationProvider } from 'kysely/migration';
import * as m0001 from './0001_init';

/**
 * Migration listesi. Dosyadan okumak yerine burada açıkça sıralanır; böylece derlenmiş (tek dosyalık) sunucuda da
 * çalışır. Yeni migration = yeni dosya + bu listeye bir satır. Uygulanmış bir migration asla değiştirilmez.
 */
const migrations: Record<string, Migration> = {
  '0001_init': m0001,
};

export const migrationProvider: MigrationProvider = {
  getMigrations: async () => migrations,
};
