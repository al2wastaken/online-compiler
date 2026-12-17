import { sql, type Kysely } from 'kysely';

/**
 * Paylaşım bağlantıları (/s/<code>). Workspace başına en fazla bir bağlantı; içerik paylaşıldığı (veya
 * "Güncelle" denildiği) andaki kopyadır, workspace sonra değişse de bağlantı aynı kalır. Workspace veya hesap
 * silinince bağlantı da silinir.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE shares (
      code          varchar(16)  PRIMARY KEY,                -- URL'deki rastgele kod
      workspace_id  integer      NOT NULL UNIQUE REFERENCES workspaces (id) ON DELETE CASCADE,
      user_id       integer      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      name          varchar(60)  NOT NULL,
      language_id   integer      NOT NULL REFERENCES languages (id),
      active_file   varchar(80),
      files         jsonb        NOT NULL,                   -- [{ name, content }]
      views         integer      NOT NULL DEFAULT 0,         -- bağlantının açılma sayısı (sahibi hariç)
      copies        integer      NOT NULL DEFAULT 0,         -- "Editörde aç" sayısı
      created_at    timestamptz  NOT NULL DEFAULT now(),
      updated_at    timestamptz  NOT NULL DEFAULT now()
    );
    CREATE INDEX ix_shares_user ON shares (user_id);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS shares`.execute(db);
}
