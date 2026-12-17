import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema';
import type { ChatBlock } from './jobs';

export interface ConversationSummary {
  id: number;
  title: string;
  workspaceId: number | null;
  workspaceName: string | null;
  updated: string;
  pinned: boolean;
}

/** Genel sohbette AI'ın create_workspace aracıyla önerdiği workspace (kullanıcı onay kartıyla oluşturur). */
export interface ProposedWorkspace {
  name: string;
  languageId: number;
  languageName: string;
  mainFile: string;
  files: { name: string; content: string }[];
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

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
  proposedWorkspace?: ProposedWorkspace | null;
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
    proposedWorkspace: null,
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
 * Giriş yapmış kullanıcının AI sohbetleri (ai_conversations, ai_messages).
 * Sahiplik doğrudan ai_conversations.user_id ile kontrol edilir; genel sohbetlerde workspace_id NULL'dır.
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

  /** Sohbetin bilgisi; sohbet yoksa veya kullanıcının değilse null. */
  async conversationInfo(userId: number, conversationId: number): Promise<{ id: number; workspaceId: number | null } | null> {
    const row = await this.db
      .selectFrom('ai_conversations')
      .select(['id', 'workspace_id'])
      .where('id', '=', String(conversationId))
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? { id: Number(row.id), workspaceId: row.workspace_id } : null;
  }

  async list(userId: number, workspaceId: number): Promise<ConversationSummary[]> {
    return (await this.listFiltered(userId, { scope: 'workspace', workspaceId, limit: 100 })).conversations;
  }

  /**
   * Sayfalı, aranabilir sohbet listesi.
   *   - scope='workspace': yalnızca verilen workspaceId.
   *   - scope='general': workspace'e bağlı olmayan genel sohbetler.
   *   - scope='all': kullanıcının tüm sohbetleri (genel sohbetler dahil).
   *   - q: başlıkta veya mesaj metninde büyük/küçük harf duyarsız arama (ILIKE).
   */
  async listFiltered(
    userId: number,
    options: { scope: 'workspace' | 'all' | 'general'; workspaceId?: number; q?: string; before?: Date; limit?: number },
  ): Promise<{ conversations: ConversationSummary[]; hasMore: boolean }> {
    const limit = Math.max(1, Math.min(options.limit ?? 40, 100));
    let query = this.db
      .selectFrom('ai_conversations as c')
      .leftJoin('workspaces as w', 'w.id', 'c.workspace_id')
      .select(['c.id', 'c.title', 'c.workspace_id', 'w.name as workspace_name', 'c.updated_at', 'c.pinned'])
      .where('c.user_id', '=', userId);

    if (options.scope === 'workspace' && options.workspaceId !== undefined) {
      query = query.where('c.workspace_id', '=', options.workspaceId);
    } else if (options.scope === 'general') {
      query = query.where('c.workspace_id', 'is', null);
    }

    const q = options.q?.trim();
    if (q) {
      const pattern = `%${escapeLike(q)}%`;
      query = query.where((eb) =>
        eb.or([
          sql<boolean>`c.title ILIKE ${pattern} ESCAPE '\\'`,
          eb.exists(
            eb
              .selectFrom('ai_messages as m')
              .select(sql.lit(1).as('one'))
              .whereRef('m.conversation_id', '=', 'c.id')
              .where(sql<boolean>`m.text ILIKE ${pattern} ESCAPE '\\'`),
          ),
        ]),
      );
    }
    if (options.before) {
      query = query.where('c.updated_at', '<', options.before);
    }

    const rows = await query
      .orderBy('c.pinned', 'desc')
      .orderBy('c.updated_at', 'desc')
      .orderBy('c.id', 'desc')
      .limit(limit + 1)
      .execute();

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      conversations: slice.map((r) => ({
        id: Number(r.id),
        title: r.title,
        workspaceId: r.workspace_id,
        workspaceName: r.workspace_name ?? null,
        updated: r.updated_at.toISOString(),
        pinned: r.pinned,
      })),
      hasMore,
    };
  }

  /** Sohbet başlığını ve/veya sabitleme durumunu günceller. */
  async update(userId: number, conversationId: number, patch: { title?: string; pinned?: boolean }): Promise<boolean> {
    const values: { title?: string; pinned?: boolean } = {};
    if (patch.title !== undefined) values.title = patch.title;
    if (patch.pinned !== undefined) values.pinned = patch.pinned;
    if (!Object.keys(values).length) return (await this.conversationInfo(userId, conversationId)) !== null;
    const result = await this.db
      .updateTable('ai_conversations')
      .set(values)
      .where('id', '=', String(conversationId))
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return result.numUpdatedRows > 0n;
  }

  /** Genel sohbeti kullanıcının bir workspace'ine bağlar (iki sahiplik de kontrol edilir). */
  async attachWorkspace(userId: number, conversationId: number, workspaceId: number): Promise<boolean> {
    if (!(await this.ownsWorkspace(userId, workspaceId))) return false;
    const result = await this.db
      .updateTable('ai_conversations')
      .set({ workspace_id: workspaceId, updated_at: new Date() })
      .where('id', '=', String(conversationId))
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return result.numUpdatedRows > 0n;
  }

  /** Belirtilen mesajı ve sonrasını siler (yeniden üret / son mesajı düzenle için). */
  async truncateFrom(userId: number, conversationId: number, fromMessageId: number): Promise<boolean> {
    if ((await this.conversationInfo(userId, conversationId)) === null) return false;
    await this.db
      .deleteFrom('ai_messages')
      .where('conversation_id', '=', String(conversationId))
      .where(sql<boolean>`id >= ${String(fromMessageId)}::bigint`)
      .execute();
    return true;
  }

  async create(userId: number, workspaceId: number | null, title: string): Promise<number> {
    const row = await this.db
      .insertInto('ai_conversations')
      .values({ user_id: userId, workspace_id: workspaceId, title })
      .returning('id')
      .executeTakeFirstOrThrow();
    return Number(row.id);
  }

  async delete(userId: number, conversationId: number): Promise<boolean> {
    const result = await this.db
      .deleteFrom('ai_conversations')
      .where('id', '=', String(conversationId))
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return result.numDeletedRows > 0n;
  }

  async messages(userId: number, conversationId: number): Promise<ChatMessage[]> {
    const rows = await this.db
      .selectFrom('ai_messages as m')
      .innerJoin('ai_conversations as c', 'c.id', 'm.conversation_id')
      .selectAll('m')
      .where('m.conversation_id', '=', String(conversationId))
      .where('c.user_id', '=', userId)
      .orderBy('m.id')
      .execute();
    return rows.map((r) => ({
      id: Number(r.id),
      role: r.role,
      text: r.text,
      thought: r.thoughts,
      steps: (r.steps as ChatBlock[] | null) ?? null,
      changes: (r.changes as FileChange[] | null) ?? null,
      proposedWorkspace: (r.proposed_workspace as ProposedWorkspace | null) ?? null,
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
          proposed_workspace: message.proposedWorkspace ? JSON.stringify(message.proposedWorkspace) : null,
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
        eb.selectFrom('ai_conversations').select('id').where('user_id', '=', userId),
      )
      .executeTakeFirst();
    return result.numUpdatedRows > 0n;
  }

  /** Misafirken tarayıcıda tutulan sohbetleri bir workspace'in altına aktarır. */
  async importConversations(
    userId: number,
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
            user_id: userId,
            workspace_id: workspaceId,
            title: item.title.slice(0, 100) || 'Sohbet', // sütun varchar(100)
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
