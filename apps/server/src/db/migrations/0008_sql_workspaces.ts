import { sql, type Kysely } from 'kysely';

/**
 * SQL çalışma ortamları:
 *  - languages.kind artık 'sql' de olabilir; languages.sql_dialect lehçeyi tutar (postgres, mysql, tsql, sqlite).
 *  - workspace_databases: her SQL çalışma ortamının kalıcı veritabanı (SQLite dosyası, en fazla 2 MB). Çalışma ortamı
 *    silinince veritabanı da silinir. Misafirlerin veritabanı yalnızca tarayıcıda (IndexedDB) durur.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE languages DROP CONSTRAINT IF EXISTS languages_kind_check;
    ALTER TABLE languages ADD CONSTRAINT languages_kind_check CHECK (kind IN ('code', 'notes', 'sql'));
    ALTER TABLE languages
      ADD COLUMN sql_dialect varchar(10) NULL CHECK (sql_dialect IN ('postgres', 'mysql', 'tsql', 'sqlite'));

    CREATE TABLE workspace_databases (
      workspace_id integer PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
      data         bytea NOT NULL CHECK (octet_length(data) <= 2097152),
      updated_at   timestamptz NOT NULL DEFAULT now()
    );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    DROP TABLE IF EXISTS workspace_databases;
    DELETE FROM languages WHERE kind = 'sql';
    ALTER TABLE languages DROP COLUMN IF EXISTS sql_dialect;
    ALTER TABLE languages DROP CONSTRAINT IF EXISTS languages_kind_check;
    ALTER TABLE languages ADD CONSTRAINT languages_kind_check CHECK (kind IN ('code', 'notes'));
  `.execute(db);
}
