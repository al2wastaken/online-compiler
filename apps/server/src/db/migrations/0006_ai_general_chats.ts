import { sql, type Kysely } from 'kysely';

/**
 * Workspace'siz genel AI sohbetleri:
 *   - ai_conversations.user_id: sahiplik artık doğrudan kullanıcıda (workspace_id genel sohbetlerde NULL).
 *   - ai_messages.proposed_workspace: genel sohbette AI'ın create_workspace aracıyla önerdiği workspace kartı.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE ai_conversations ADD COLUMN user_id integer REFERENCES users (id) ON DELETE CASCADE;
    UPDATE ai_conversations c SET user_id = w.user_id FROM workspaces w WHERE w.id = c.workspace_id;
    ALTER TABLE ai_conversations
      ALTER COLUMN user_id SET NOT NULL,
      ALTER COLUMN workspace_id DROP NOT NULL;
    CREATE INDEX ix_ai_conversations_user ON ai_conversations (user_id, updated_at);
    ALTER TABLE ai_messages ADD COLUMN proposed_workspace jsonb;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE ai_messages DROP COLUMN IF EXISTS proposed_workspace;
    DROP INDEX IF EXISTS ix_ai_conversations_user;
    DELETE FROM ai_conversations WHERE workspace_id IS NULL;
    ALTER TABLE ai_conversations
      ALTER COLUMN workspace_id SET NOT NULL,
      DROP COLUMN IF EXISTS user_id;
  `.execute(db);
}
