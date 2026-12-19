import { sql, type Kysely } from 'kysely';

/**
 * examples.sample_database: örnek, hazır bir veritabanıyla açılır (web'deki static/samples/<ad>.db). Yalnızca SQL
 * örneklerinde doludur; diğerlerinde NULL.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE examples ADD COLUMN sample_database varchar(30) NULL`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE examples DROP COLUMN IF EXISTS sample_database`.execute(db);
}
