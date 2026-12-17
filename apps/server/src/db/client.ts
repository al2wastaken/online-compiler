import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';

/**
 * Veritabanı bağlantısı. Kysely her değeri parametre olarak bağlar; SQL metnine kullanıcı verisi eklenmez.
 * Ham SQL gerektiğinde de yalnızca `sql` şablonu kullanılır (değerler ${...} ile parametre olur).
 */
export function createDb(connectionString: string, max = 10): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max }) }),
  });
}
