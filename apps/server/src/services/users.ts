import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema';
import { isUniqueViolation } from '../http/errors';

/** Kullanıcı adı: 3-30 karakter; harf, rakam, . _ - */
export const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,30}$/;
export const USERNAME_RULE = 'Kullanıcı adı 3-30 karakter olmalı; yalnızca harf, rakam, . _ - kullanılabilir.';

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Adresi boşluklardan arındırıp küçük harfe çevirir; geçersizse null. Asıl kanıt doğrulama kodudur. */
export function normalizeEmail(input: string | null | undefined): string | null {
  const email = (input ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

export interface EmailStatus {
  email: string | null;
  verified: boolean;
  googleEmail: string | null;
}

/** Kullanıcı tablosu işlemleri. Tüm sorgular parametrelidir (Kysely). */
export class UserRepository {
  constructor(private readonly db: Kysely<Database>) {}

  findByUsername(username: string) {
    return this.db
      .selectFrom('users')
      .select(['id', 'username', 'password_hash'])
      .where(sql<string>`lower(username)`, '=', username.toLowerCase())
      .executeTakeFirst();
  }

  findById(id: number) {
    return this.db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
  }

  findByGoogleSub(sub: string) {
    return this.db.selectFrom('users').select(['id', 'username']).where('google_sub', '=', sub).executeTakeFirst();
  }

  async usernameExists(username: string): Promise<boolean> {
    return !!(await this.findByUsername(username));
  }

  /** Yeni kullanıcı. Kullanıcı adı alınmışsa null (aynı anda iki kayıt yarışında da). */
  async create(values: {
    username: string;
    passwordHash: string;
    email: string | null;
    emailVerified: boolean;
    googleSub?: string | null;
    googleEmail?: string | null;
  }): Promise<number | null> {
    try {
      const row = await this.db
        .insertInto('users')
        .values({
          username: values.username,
          password_hash: values.passwordHash,
          email: values.email,
          email_verified: values.emailVerified,
          google_sub: values.googleSub ?? null,
          google_email: values.googleEmail ?? null,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return row.id;
    } catch (error) {
      if (isUniqueViolation(error, 'ux_users_username')) return null;
      throw error;
    }
  }

  async setPasswordHash(userId: number, passwordHash: string): Promise<void> {
    await this.db.updateTable('users').set({ password_hash: passwordHash }).where('id', '=', userId).execute();
  }

  async emailStatus(userId: number): Promise<EmailStatus | null> {
    const row = await this.db
      .selectFrom('users')
      .select(['email', 'email_verified', 'google_email'])
      .where('id', '=', userId)
      .executeTakeFirst();
    return row ? { email: row.email, verified: row.email_verified, googleEmail: row.google_email } : null;
  }

  /** Adres başka bir hesapta doğrulanmış mı? */
  async isVerifiedByOther(email: string, userId: number): Promise<boolean> {
    const row = await this.db
      .selectFrom('users')
      .select('id')
      .where('email', '=', email)
      .where('email_verified', '=', true)
      .where('id', '<>', userId)
      .executeTakeFirst();
    return !!row;
  }

  /** Yeni (doğrulanmamış) adres yazar; bekleyen doğrulama kodu silinir. */
  async setUnverifiedEmail(userId: number, email: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.updateTable('users').set({ email, email_verified: false }).where('id', '=', userId).execute();
      await trx.deleteFrom('email_codes').where('user_id', '=', userId).execute();
    });
  }

  /**
   * Adresi doğrulanmış yapar ve kodu siler. Adres bu sırada başka bir hesapta doğrulandıysa (benzersiz indeks) false.
   */
  async markVerified(userId: number, email: string): Promise<boolean> {
    try {
      return await this.db.transaction().execute(async (trx) => {
        await trx.deleteFrom('email_codes').where('user_id', '=', userId).execute();
        const result = await trx
          .updateTable('users')
          .set({ email_verified: true })
          .where('id', '=', userId)
          .where('email', '=', email)
          .executeTakeFirst();
        return Number(result.numUpdatedRows) === 1;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'ux_users_email')) return false;
      throw error;
    }
  }

  /**
   * Google'ın doğruladığı adres: kullanıcının adresi henüz doğrulanmamışsa (adresi yoksa veya aynı adresse)
   * doğrulanmış olarak yazılır. Adres başka hesapta doğrulanmışsa sessizce atlanır.
   */
  async acceptGoogleEmail(userId: number, email: string): Promise<void> {
    try {
      await this.db
        .updateTable('users')
        .set({ email, email_verified: true })
        .where('id', '=', userId)
        .where('email_verified', '=', false)
        .where((eb) => eb.or([eb('email', 'is', null), eb('email', '=', email)]))
        .execute();
      await this.db.deleteFrom('email_codes').where('user_id', '=', userId).execute();
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }

  async linkGoogle(userId: number, sub: string, googleEmail: string | null): Promise<boolean> {
    try {
      const result = await this.db
        .updateTable('users')
        .set({ google_sub: sub, google_email: googleEmail })
        .where('id', '=', userId)
        .where('google_sub', 'is', null)
        .executeTakeFirst();
      return Number(result.numUpdatedRows) === 1;
    } catch (error) {
      if (isUniqueViolation(error, 'ux_users_google_sub')) return false;
      throw error;
    }
  }

  async unlinkGoogle(userId: number): Promise<void> {
    await this.db.updateTable('users').set({ google_sub: null, google_email: null }).where('id', '=', userId).execute();
  }

  async accountInfo(userId: number) {
    const row = await this.db
      .selectFrom('users as u')
      .select((eb) => [
        'u.username',
        'u.created_at',
        'u.google_sub',
        'u.google_email',
        'u.email',
        'u.email_verified',
        'u.theme',
        eb.selectFrom('workspaces').select(eb.fn.countAll<string>().as('n')).whereRef('user_id', '=', 'u.id').as('workspace_count'),
      ])
      .where('u.id', '=', userId)
      .executeTakeFirst();
    if (!row) return null;
    return {
      username: row.username,
      createdAt: row.created_at.toISOString(),
      workspaceCount: Number(row.workspace_count ?? 0),
      hasGoogle: !!row.google_sub,
      googleEmail: row.google_email,
      email: row.email,
      emailVerified: row.email_verified,
      theme: row.theme,
    };
  }

  /** Kişisel verilerin dışa aktarımı (KVKK / GDPR: veri taşınabilirliği). */
  async exportData(userId: number) {
    const user = await this.db
      .selectFrom('users')
      .select(['username', 'email', 'email_verified', 'google_email', 'theme', 'created_at'])
      .where('id', '=', userId)
      .executeTakeFirst();
    const workspaces = await this.db
      .selectFrom('workspaces as w')
      .innerJoin('languages as l', 'l.id', 'w.language_id')
      .select(['w.id', 'w.name', 'l.name as language', 'w.active_file', 'w.created_at', 'w.updated_at'])
      .where('w.user_id', '=', userId)
      .orderBy('w.id')
      .execute();
    const ids = workspaces.map((w) => w.id);
    const files = ids.length
      ? await this.db
          .selectFrom('workspace_files')
          .select(['workspace_id', 'name', 'content'])
          .where('workspace_id', 'in', ids)
          .orderBy('sort_order')
          .execute()
      : [];
    // SQL çalışma ortamlarının veritabanları (SQLite dosyası, base64)
    const databases = ids.length
      ? await this.db
          .selectFrom('workspace_databases')
          .select(['workspace_id', 'data'])
          .where('workspace_id', 'in', ids)
          .execute()
      : [];
    const conversations = ids.length
      ? await this.db
          .selectFrom('ai_conversations')
          .select(['id', 'workspace_id', 'title', 'created_at'])
          .where('workspace_id', 'in', ids)
          .orderBy('id')
          .execute()
      : [];
    const conversationIds = conversations.map((c) => c.id);
    const messages = conversationIds.length
      ? await this.db
          .selectFrom('ai_messages')
          .select(['conversation_id', 'role', 'text', 'thoughts', 'changes', 'applied', 'model', 'created_at'])
          .where('conversation_id', 'in', conversationIds)
          .orderBy('id')
          .execute()
      : [];
    const shares = await this.db
      .selectFrom('shares')
      .select(['code', 'workspace_id', 'name', 'files', 'views', 'copies', 'created_at', 'updated_at'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute();
    const aiUsage = await this.db
      .selectFrom('ai_usage')
      .select(['created_at', 'status', 'model', 'input_tokens', 'output_tokens', 'thought_tokens', 'units'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute();
    return {
      exportedAt: new Date().toISOString(),
      user,
      workspaces: workspaces.map((w) => ({
        ...w,
        files: files.filter((f) => f.workspace_id === w.id).map(({ name, content }) => ({ name, content })),
        ...(databases.some((d) => d.workspace_id === w.id)
          ? { sqliteDatabaseBase64: databases.find((d) => d.workspace_id === w.id)!.data.toString('base64') }
          : {}),
        conversations: conversations
          .filter((c) => c.workspace_id === w.id)
          .map((c) => ({
            title: c.title,
            createdAt: c.created_at,
            messages: messages.filter((m) => m.conversation_id === c.id).map(({ conversation_id: _c, ...m }) => m),
          })),
      })),
      shares,
      aiUsage,
    };
  }
}
