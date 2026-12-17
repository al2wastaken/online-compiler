import { sql, type Kysely } from 'kysely';

/**
 * AI Chat sohbet sabitleme (ai_conversations.pinned). Sabitlenen sohbetler listenin en üstünde durur.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE ai_conversations ADD COLUMN pinned boolean NOT NULL DEFAULT false;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE ai_conversations DROP COLUMN IF EXISTS pinned;
  `.execute(db);
}
