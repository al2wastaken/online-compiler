import type { Kysely } from 'kysely';
import type { Database } from '../db/schema';
import type { ChatBlock } from './jobs';

/** Önerilen bir dosya değişikliği (agent'ın workspace kopyası ile ilk hal arasındaki fark). */
export interface FileChange {
  name: string;
  /** Silinen dosyada null. */
  content: string | null;
  status: 'added' | 'modified' | 'deleted';
  before: string;
}

export interface ChatMessage {
  id: number | null;
  role: 'user' | 'model';
  text: string;
  thought: string | null;
  steps: ChatBlock[] | null;
  /** Geçmişte (bağlama giren notta) yalnızca name ve status kullanılır. */
  changes: Pick<FileChange, 'name' | 'status'>[] | FileChange[] | null;
  applied: boolean | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  units: number;
  date: Date | null;
}

export function userMessage(text: string): ChatMessage {
  return {
    id: null,
    role: 'user',
    text,
    thought: null,
    steps: null,
    changes: null,
    applied: null,
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    units: 0,
    date: new Date(),
  };
}

/**
 * Giriş yapmış kullanıcının AI sohbetleri (ai_conversations, ai_messages). Her sohbet bir workspace'e aittir;
 * sahiplik her sorguda workspaces.user_id ile kontrol edilir.
 */
export class ConversationRepository {
  constructor(private readonly db: Kysely<Database>) {}

  async ownsWorkspace(userId: number, workspaceId: number): Promise<boolean> {
    const row = await this.db
      .selectFrom('workspaces')
      .select('id')
      .where('id', '=', workspaceId)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return !!row;
  }

  /** Sohbetin workspace'i; sohbet yoksa veya kullanıcının değilse null. */
  async workspaceOf(userId: number, conversationId: number): Promise<number | null> {
    const row = await this.db
      .selectFrom('ai_conversations as c')
      .innerJoin('workspaces as w', 'w.id', 'c.workspace_id')
      .select('c.workspace_id')
      .where('c.id', '=', String(conversationId))
      .where('w.user_id', '=', userId)
      .executeTakeFirst();
    return row?.workspace_id ?? null;
  }

  async list(userId: number, workspaceId: number): Promise<{ id: number; title: string; updated: string }[]> {
    const rows = await this.db
      .selectFrom('ai_conversations as c')
      .innerJoin('workspaces as w', 'w.id', 'c.workspace_id')
      .select(['c.id', 'c.title', 'c.updated_at'])
      .where('c.workspace_id', '=', workspaceId)
      .where('w.user_id', '=', userId)
      .orderBy('c.updated_at', 'desc')
      .limit(100)
      .execute();
    return rows.map((r) => ({ id: Number(r.id), title: r.title, updated: r.updated_at.toISOString() }));
  }

  async create(workspaceId: number, title: string): Promise<number> {
    const row = await this.db
      .insertInto('ai_conversations')
      .values({ workspace_id: workspaceId, title })
      .returning('id')
      .executeTakeFirstOrThrow();
    return Number(row.id);
  }

  async delete(userId: number, conversationId: number): Promise<boolean> {
    const result = await this.db
      .deleteFrom('ai_conversations')
      .where('id', '=', String(conversationId))
      .where('workspace_id', 'in', (eb) => eb.selectFrom('workspaces').select('workspaces.id').where('workspaces.user_id', '=', userId))
      .executeTakeFirst();
    return result.numDeletedRows > 0n;
  }

  async messages(userId: number, conversationId: number): Promise<ChatMessage[]> {
    const rows = await this.db
      .selectFrom('ai_messages as m')
      .innerJoin('ai_conversations as c', 'c.id', 'm.conversation_id')
      .innerJoin('workspaces as w', 'w.id', 'c.workspace_id')
      .selectAll('m')
      .where('m.conversation_id', '=', String(conversationId))
      .where('w.user_id', '=', userId)
      .orderBy('m.id')
      .execute();
    return rows.map((r) => ({
      id: Number(r.id),
      role: r.role,
      text: r.text,
      thought: r.thoughts,
      steps: (r.steps as ChatBlock[] | null) ?? null,
      changes: (r.changes as FileChange[] | null) ?? null,
      applied: r.applied,
      model: r.model,
      inputTokens: r.input_tokens ?? 0,
      outputTokens: r.output_tokens ?? 0,
      thoughtTokens: r.thought_tokens ?? 0,
      units: r.units ?? 0,
      date: r.created_at,
    }));
  }

  /** Mesajı ekler, sohbetin güncellenme zamanını yeniler ve mesajın kimliğini döndürür. */
  async addMessage(conversationId: number, message: ChatMessage): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto('ai_messages')
        .values({
          conversation_id: String(conversationId),
          role: message.role,
          text: message.text,
          thoughts: message.thought,
          steps: message.steps ? JSON.stringify(message.steps) : null,
          changes: message.changes && message.changes.length ? JSON.stringify(message.changes) : null,
          model: message.model,
          input_tokens: message.inputTokens || null,
          output_tokens: message.outputTokens || null,
          thought_tokens: message.thoughtTokens || null,
          units: message.units || null,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .updateTable('ai_conversations')
        .set({ updated_at: new Date() })
        .where('id', '=', String(conversationId))
        .execute();
      return Number(row.id);
    });
  }

  async setApplied(userId: number, messageId: number, applied: boolean): Promise<boolean> {
    const result = await this.db
      .updateTable('ai_messages')
      .set({ applied })
      .where('id', '=', String(messageId))
      .where('role', '=', 'model')
      .where('conversation_id', 'in', (eb) =>
        eb
          .selectFrom('ai_conversations as c')
          .innerJoin('workspaces as w', 'w.id', 'c.workspace_id')
          .select('c.id')
          .where('w.user_id', '=', userId),
      )
      .executeTakeFirst();
    return result.numUpdatedRows > 0n;
  }

  /** Misafirken tarayıcıda tutulan sohbetleri bir workspace'in altına aktarır. */
  async importConversations(
    workspaceId: number,
    items: {
      title: string;
      updated?: Date;
      messages: { role: 'user' | 'model'; text: string; thought?: string | null; applied?: boolean | null; date?: Date }[];
    }[],
  ): Promise<number> {
    let imported = 0;
    await this.db.transaction().execute(async (trx) => {
      for (const item of items) {
        if (!item.messages.length) continue;
        const conv = await trx
          .insertInto('ai_conversations')
          .values({
            workspace_id: workspaceId,
            title: item.title.slice(0, 120) || 'Sohbet',
            updated_at: item.updated ?? new Date(),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        for (const msg of item.messages) {
          await trx
            .insertInto('ai_messages')
            .values({
              conversation_id: String(conv.id),
              role: msg.role,
              text: msg.text,
              thoughts: msg.role === 'model' ? (msg.thought ?? null) : null,
              applied: msg.role === 'model' ? (msg.applied ?? null) : null,
              created_at: msg.date ?? item.updated ?? new Date(),
            })
            .execute();
        }
        imported++;
      }
    });
    return imported;
  }
}
