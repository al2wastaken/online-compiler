import { sql, type Kysely } from 'kysely';

/**
 * Dil türü: 'code' (çalıştırılan diller) veya 'notes' (düz metin not workspace'i; imajı ve komutu yoktur, hiç
 * çalıştırılmaz). Not "dili" seed ile eklenir.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE languages
      ADD COLUMN kind varchar(10) NOT NULL DEFAULT 'code' CHECK (kind IN ('code', 'notes'));
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DELETE FROM languages WHERE kind = 'notes';
    ALTER TABLE languages DROP COLUMN IF EXISTS kind;
  `.execute(db);
}
