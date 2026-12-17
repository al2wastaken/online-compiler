import { randomBytes } from 'node:crypto';
import type { SourceFile } from '@oc/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema';
import type { WorkspaceData } from './workspaces';

const CODE_LENGTH = 10;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karışan l, o, I, O, 0, 1 yok

/** URL için rastgele kod (~58 bit; tahmin edilemez). */
export function newShareCode(): string {
  const bytes = randomBytes(CODE_LENGTH * 2);
  let code = '';
  for (let i = 0; code.length < CODE_LENGTH && i < bytes.length; i++) {
    const byte = bytes[i]!;
    // Modülo yanlılığı olmasın: alfabenin katından büyük baytlar atlanır
    if (byte < 256 - (256 % ALPHABET.length)) code += ALPHABET[byte % ALPHABET.length];
  }
  return code.length === CODE_LENGTH ? code : newShareCode();
}

export function isShareCode(code: string): boolean {
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c));
}

export interface ShareStatus {
  code: string;
  updatedAt: string;
  views: number;
  copies: number;
}

export interface SharedWorkspace {
  code: string;
  name: string;
  languageId: number;
  activeFile: string | null;
  files: SourceFile[];
  updatedAt: string;
}

/** Workspace paylaşım bağlantıları. Sahiplik her sorguda user_id ile kontrol edilir. */
export class ShareRepository {
  constructor(private readonly db: Kysely<Database>) {}

  async status(userId: number, workspaceId: number): Promise<ShareStatus | null> {
    const row = await this.db
      .selectFrom('shares')
      .select(['code', 'updated_at', 'views', 'copies'])
      .where('workspace_id', '=', workspaceId)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? { code: row.code, updatedAt: row.updated_at.toISOString(), views: row.views, copies: row.copies } : null;
  }

  /** Kaydedilmiş workspace'in o anki kopyasını paylaşır; bağlantı varsa kodu aynı kalır, içerik güncellenir. */
  async publish(userId: number, workspace: WorkspaceData): Promise<ShareStatus> {
    const files = JSON.stringify(workspace.files.map((f) => ({ name: f.name, content: f.content })));
    const row = await this.db
      .insertInto('shares')
      .values({
        code: newShareCode(),
        workspace_id: workspace.id,
        user_id: userId,
        name: workspace.name,
        language_id: workspace.languageId,
        active_file: workspace.activeFile,
        files,
        updated_at: new Date(),
      })
      .onConflict((oc) =>
        oc.column('workspace_id').doUpdateSet({
          name: (eb) => eb.ref('excluded.name'),
          language_id: (eb) => eb.ref('excluded.language_id'),
          active_file: (eb) => eb.ref('excluded.active_file'),
          files: (eb) => eb.ref('excluded.files'),
          updated_at: (eb) => eb.ref('excluded.updated_at'),
        }),
      )
      .returning(['code', 'updated_at', 'views', 'copies'])
      .executeTakeFirstOrThrow();
    return { code: row.code, updatedAt: row.updated_at.toISOString(), views: row.views, copies: row.copies };
  }

  async remove(userId: number, workspaceId: number): Promise<void> {
    await this.db.deleteFrom('shares').where('workspace_id', '=', workspaceId).where('user_id', '=', userId).execute();
  }

  /** Herkese açık görünüm. viewerId sahibiyse görüntülenme sayılmaz. */
  async view(code: string, viewerId: number | null): Promise<SharedWorkspace | null> {
    const row = await this.db
      .updateTable('shares')
      .set({ views: sql`views + CASE WHEN user_id = ${viewerId ?? -1} THEN 0 ELSE 1 END` })
      .where('code', '=', code)
      .returning(['code', 'name', 'language_id', 'active_file', 'files', 'updated_at'])
      .executeTakeFirst();
    if (!row) return null;
    return {
      code: row.code,
      name: row.name,
      languageId: row.language_id,
      activeFile: row.active_file,
      files: row.files,
      updatedAt: row.updated_at.toISOString(),
    };
  }

  /** "Editörde aç" sayacı. */
  async countCopy(code: string): Promise<boolean> {
    const result = await this.db.updateTable('shares').set({ copies: sql`copies + 1` }).where('code', '=', code).executeTakeFirst();
    return Number(result.numUpdatedRows) === 1;
  }
}
