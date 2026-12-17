import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';
import { legacyPasswordHash } from '../security/password';
import { createDb } from './client';
import { migrateToLatest } from './migrate';
import type { Database } from './schema';

const nullableString = z.string().nullable().optional().transform((v) => (v == null ? null : v));
const nullableNumber = z.number().int().nullable().optional().transform((v) => (v == null ? null : v));

/** deploy/export-sqlserver.ps1 çıktısının şeması. */
export const legacyExportSchema = z.object({
  version: z.literal(1).default(1),
  languages: z
    .array(
      z.object({
        id: z.number().int(),
        name: z.string(),
      }),
    )
    .default([]),
  users: z
    .array(
      z.object({
        id: z.number().int().positive(),
        username: z.string().min(1).max(50),
        passwordHashBase64: z.string().min(1),
        passwordSaltBase64: z.string().min(1),
        iterations: z.number().int().positive(),
        email: nullableString,
        emailVerified: z.boolean().default(false),
        googleSub: nullableString,
        googleEmail: nullableString,
        theme: nullableString,
        createdAt: z.string(),
      }),
    )
    .default([]),
  workspaces: z
    .array(
      z.object({
        id: z.number().int().positive(),
        userId: z.number().int().positive(),
        languageId: z.number().int().positive(),
        name: z.string().min(1).max(60),
        activeFile: nullableString,
        createdAt: z.string(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
  workspaceFiles: z
    .array(
      z.object({
        id: z.number().int().positive(),
        workspaceId: z.number().int().positive(),
        name: z.string().min(1).max(80),
        content: z.string(),
        sortOrder: z.number().int(),
      }),
    )
    .default([]),
  aiConversations: z
    .array(
      z.object({
        id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform(String),
        workspaceId: z.number().int().positive(),
        title: z.string().min(1).max(100),
        createdAt: z.string(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
  aiMessages: z
    .array(
      z.object({
        id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform(String),
        conversationId: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform(String),
        role: z.enum(['user', 'model']),
        text: z.string(),
        thoughts: nullableString,
        steps: z.unknown().nullable().optional(),
        changes: z.unknown().nullable().optional(),
        applied: z.boolean().nullable().optional().transform((v) => (v == null ? null : v)),
        model: nullableString,
        inputTokens: nullableNumber,
        outputTokens: nullableNumber,
        thoughtTokens: nullableNumber,
        units: nullableNumber,
        createdAt: z.string(),
      }),
    )
    .default([]),
  aiUsage: z
    .array(
      z.object({
        id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform(String),
        userId: nullableNumber,
        ip: z.string().max(45),
        fingerprint: nullableString,
        deviceKey: nullableString,
        status: z.number().int().default(1),
        model: nullableString,
        units: z.number().int().default(0),
        inputTokens: nullableNumber,
        cachedTokens: nullableNumber,
        outputTokens: nullableNumber,
        thoughtTokens: nullableNumber,
        createdAt: z.string(),
      }),
    )
    .default([]),
});

export type LegacyExport = z.infer<typeof legacyExportSchema>;

export interface ImportCounts {
  users: number;
  workspaces: number;
  workspaceFiles: number;
  aiConversations: number;
  aiMessages: number;
  aiUsage: number;
}

function toJsonString(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') {
    try {
      JSON.parse(value);
      return value;
    } catch {
      return null;
    }
  }
  return JSON.stringify(value);
}

/**
 * Eski SQL Server dışa aktarımını (deploy/export-sqlserver.ps1) PostgreSQL'e tek işlemde aktarır.
 * Şifreler pbkdf2-sha256 biçiminde taşınır; kullanıcı ilk giriş yaptığında argon2id'ye yükseltilir.
 */
export async function importLegacyData(
  db: Kysely<Database>,
  raw: unknown,
  options: { force?: boolean } = {},
): Promise<ImportCounts> {
  const data = legacyExportSchema.parse(raw);

  const existingUsers = await db.selectFrom('users').select((eb) => eb.fn.countAll<string>().as('c')).executeTakeFirstOrThrow();
  if (Number(existingUsers.c) > 0 && !options.force) {
    throw new Error('Hedef veritabanında zaten kullanıcı var. Üzerine yazmak/eklemek için --force kullanın.');
  }

  // Dil eşleştirmesi: önce ada göre, bulunamazsa aynı id'ye göre
  const pgLanguages = await db.selectFrom('languages').select(['id', 'name']).execute();
  const byName = new Map(pgLanguages.map((l) => [l.name.toLowerCase(), l.id]));
  const validPgIds = new Set(pgLanguages.map((l) => l.id));
  const languageMap = new Map<number, number>();
  for (const oldLang of data.languages) {
    const matched = byName.get(oldLang.name.toLowerCase()) ?? (validPgIds.has(oldLang.id) ? oldLang.id : undefined);
    if (matched !== undefined) languageMap.set(oldLang.id, matched);
  }
  const mapLanguageId = (oldId: number): number => {
    const mapped = languageMap.get(oldId) ?? (validPgIds.has(oldId) ? oldId : undefined);
    if (mapped === undefined) throw new Error(`Bilinmeyen dil kimliği (LanguageId=${oldId}).`);
    return mapped;
  };

  return db.transaction().execute(async (trx) => {
    for (const u of data.users) {
      const passwordHash = legacyPasswordHash(
        Buffer.from(u.passwordHashBase64, 'base64'),
        Buffer.from(u.passwordSaltBase64, 'base64'),
        u.iterations,
      );
      await trx
        .insertInto('users')
        .values({
          id: u.id,
          username: u.username,
          password_hash: passwordHash,
          email: u.email ? u.email.trim().toLowerCase() : null,
          email_verified: u.emailVerified,
          google_sub: u.googleSub,
          google_email: u.googleEmail,
          theme: u.theme,
          created_at: new Date(u.createdAt),
        })
        .execute();
    }

    for (const w of data.workspaces) {
      await trx
        .insertInto('workspaces')
        .values({
          id: w.id,
          user_id: w.userId,
          language_id: mapLanguageId(w.languageId),
          name: w.name,
          active_file: w.activeFile,
          created_at: new Date(w.createdAt),
          updated_at: new Date(w.updatedAt),
        })
        .execute();
    }

    for (const f of data.workspaceFiles) {
      await trx
        .insertInto('workspace_files')
        .values({
          id: f.id,
          workspace_id: f.workspaceId,
          name: f.name,
          content: f.content,
          sort_order: f.sortOrder,
        })
        .execute();
    }

    const workspaceOwners = new Map(data.workspaces.map((w) => [w.id, w.userId]));
    for (const c of data.aiConversations) {
      const userId = workspaceOwners.get(c.workspaceId);
      if (userId === undefined) continue;
      await trx
        .insertInto('ai_conversations')
        .values({
          id: c.id,
          user_id: userId,
          workspace_id: c.workspaceId,
          title: c.title,
          created_at: new Date(c.createdAt),
          updated_at: new Date(c.updatedAt),
        })
        .execute();
    }

    for (const m of data.aiMessages) {
      await trx
        .insertInto('ai_messages')
        .values({
          id: m.id,
          conversation_id: m.conversationId,
          role: m.role,
          text: m.text,
          thoughts: m.thoughts,
          steps: toJsonString(m.steps),
          changes: toJsonString(m.changes),
          applied: m.applied,
          model: m.model,
          input_tokens: m.inputTokens,
          output_tokens: m.outputTokens,
          thought_tokens: m.thoughtTokens,
          units: m.units,
          created_at: new Date(m.createdAt),
        })
        .execute();
    }

    for (const a of data.aiUsage) {
      await trx
        .insertInto('ai_usage')
        .values({
          id: a.id,
          user_id: a.userId,
          ip: a.ip,
          fingerprint: a.fingerprint,
          device_key: a.deviceKey,
          status: a.status,
          model: a.model,
          units: a.units,
          input_tokens: a.inputTokens,
          cached_tokens: a.cachedTokens,
          output_tokens: a.outputTokens,
          thought_tokens: a.thoughtTokens,
          created_at: new Date(a.createdAt),
        })
        .execute();
    }

    // IDENTITY sayaçlarını mevcut en büyük id'ye çek ki yeni eklemeler çakışmasın
    for (const table of ['users', 'workspaces', 'workspace_files', 'ai_conversations', 'ai_messages', 'ai_usage'] as const) {
      await sql`
        SELECT setval(
          pg_get_serial_sequence(${table}, 'id'),
          COALESCE((SELECT MAX(id) FROM ${sql.table(table)}), 1),
          (SELECT MAX(id) IS NOT NULL FROM ${sql.table(table)})
        )
      `.execute(trx);
    }

    return {
      users: data.users.length,
      workspaces: data.workspaces.length,
      workspaceFiles: data.workspaceFiles.length,
      aiConversations: data.aiConversations.length,
      aiMessages: data.aiMessages.length,
      aiUsage: data.aiUsage.length,
    };
  });
}

// Komut satırından: pnpm --filter @oc/server db:import-legacy <export.json> [--force]
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const filePath = args.find((a) => !a.startsWith('--'));
  if (!filePath) {
    console.error('Kullanım: pnpm --filter @oc/server db:import-legacy <export.json> [--force]');
    process.exit(1);
  }
  const { loadConfig } = await import('../config');
  const db = createDb(loadConfig().DATABASE_URL, 1);
  try {
    await migrateToLatest(db);
    const text = (await readFile(filePath, 'utf8')).replace(/^\uFEFF/, '');
    const counts = await importLegacyData(db, JSON.parse(text), { force });
    console.log('Aktarım tamamlandı. Satır sayıları (aktarılan / veritabanında):');
    const checks: [keyof ImportCounts, 'users' | 'workspaces' | 'workspace_files' | 'ai_conversations' | 'ai_messages' | 'ai_usage'][] = [
      ['users', 'users'],
      ['workspaces', 'workspaces'],
      ['workspaceFiles', 'workspace_files'],
      ['aiConversations', 'ai_conversations'],
      ['aiMessages', 'ai_messages'],
      ['aiUsage', 'ai_usage'],
    ];
    for (const [key, table] of checks) {
      const row = await db.selectFrom(table).select((eb) => eb.fn.countAll<string>().as('c')).executeTakeFirstOrThrow();
      console.log(`  ${table.padEnd(18)} ${String(counts[key]).padStart(6)} / ${row.c}`);
    }
  } catch (error) {
    console.error('Aktarım başarısız:', error);
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}
