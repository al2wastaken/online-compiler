import type { Kysely } from 'kysely';
import { Migrator } from 'kysely/migration';
import { pathToFileURL } from 'node:url';
import { createDb } from './client';
import { migrationProvider } from './migrations';
import type { Database } from './schema';
import { seed } from './seed';

/** Bekleyen migration'ları uygular, ardından başlangıç verilerini yazar. Hata olursa fırlatır. */
export async function migrateToLatest(db: Kysely<Database>): Promise<string[]> {
  const migrator = new Migrator({ db, provider: migrationProvider });
  const { error, results } = await migrator.migrateToLatest();
  const applied = (results ?? []).filter((r) => r.status === 'Success').map((r) => r.migrationName);
  const failed = (results ?? []).find((r) => r.status === 'Error');
  if (error || failed) {
    throw new Error(`Migration başarısız: ${failed?.migrationName ?? ''}`, { cause: error });
  }
  await seed(db);
  return applied;
}

// Komut satırından: pnpm --filter @oc/server db:migrate
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { loadConfig } = await import('../config');
  const db = createDb(loadConfig().DATABASE_URL, 1);
  try {
    const applied = await migrateToLatest(db);
    console.log(applied.length ? `Uygulandı: ${applied.join(', ')}` : 'Şema güncel.');
    console.log('Diller ve örnekler yazıldı.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}
