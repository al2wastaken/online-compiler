import type { Kysely } from 'kysely';
import type { SourceFile } from '@oc/shared';
import type { Database } from '../db/schema';

export const MAX_WORKSPACES_PER_USER = 50;

export interface WorkspaceData {
  id: number;
  name: string;
  languageId: number;
  activeFile: string | null;
  updatedAt: string;
  files: SourceFile[];
}

export interface WorkspaceInput {
  name: string;
  languageId: number;
  activeFile: string;
  files: SourceFile[];
}

/** Kullanıcının bulut workspace'leri. Her sorgu user_id ile sınırlıdır: başkasının workspace'i görülemez/değiştirilemez. */
export class WorkspaceRepository {
  constructor(private readonly db: Kysely<Database>) {}

  async list(userId: number): Promise<WorkspaceData[]> {
    const workspaces = await this.db
      .selectFrom('workspaces')
      .select(['id', 'name', 'language_id', 'active_file', 'updated_at'])
      .where('user_id', '=', userId)
      .orderBy('id')
      .execute();
    if (workspaces.length === 0) return [];
    const files = await this.db
      .selectFrom('workspace_files')
      .select(['workspace_id', 'name', 'content'])
      .where(
        'workspace_id',
        'in',
        workspaces.map((w) => w.id),
      )
      .orderBy('workspace_id')
      .orderBy('sort_order')
      .execute();
    return workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      languageId: w.language_id,
      activeFile: w.active_file,
      updatedAt: w.updated_at.toISOString(),
      files: files.filter((f) => f.workspace_id === w.id).map((f) => ({ name: f.name, content: f.content })),
    }));
  }

  async get(userId: number, id: number): Promise<WorkspaceData | null> {
    return (await this.list(userId)).find((w) => w.id === id) ?? null;
  }

  /** Yeni workspace; sınır doluysa null. Sayım ve ekleme aynı işlemde, kullanıcı satırı kilitlenerek yapılır. */
  async create(userId: number, input: WorkspaceInput): Promise<number | null> {
    return this.db.transaction().execute(async (trx) => {
      await trx.selectFrom('users').select('id').where('id', '=', userId).forUpdate().executeTakeFirst();
      const { count } = await trx
        .selectFrom('workspaces')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('user_id', '=', userId)
        .executeTakeFirstOrThrow();
      if (Number(count) >= MAX_WORKSPACES_PER_USER) return null;
      const { id } = await trx
        .insertInto('workspaces')
        .values({ user_id: userId, name: input.name, language_id: input.languageId, active_file: input.activeFile })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.insertFiles(trx, id, input.files);
      return id;
    });
  }

  /** Workspace'i (dosyalarıyla) değiştirir. Bulunamazsa (veya başkasınınsa) false. */
  async update(userId: number, id: number, input: WorkspaceInput): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const result = await trx
        .updateTable('workspaces')
        .set({ name: input.name, language_id: input.languageId, active_file: input.activeFile, updated_at: new Date() })
        .where('id', '=', id)
        .where('user_id', '=', userId)
        .executeTakeFirst();
      if (Number(result.numUpdatedRows) !== 1) return false;
      await trx.deleteFrom('workspace_files').where('workspace_id', '=', id).execute();
      await this.insertFiles(trx, id, input.files);
      return true;
    });
  }

  async delete(userId: number, id: number): Promise<void> {
    await this.db.deleteFrom('workspaces').where('id', '=', id).where('user_id', '=', userId).execute();
  }

  private async insertFiles(trx: Kysely<Database>, workspaceId: number, files: readonly SourceFile[]): Promise<void> {
    if (files.length === 0) return;
    await trx
      .insertInto('workspace_files')
      .values(files.map((f, i) => ({ workspace_id: workspaceId, name: f.name, content: f.content, sort_order: i })))
      .execute();
  }
}
