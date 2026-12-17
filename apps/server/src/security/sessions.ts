import type { Kysely } from 'kysely';
import type { Database } from '../db/schema';
import { randomToken, sha256Hex } from './crypto';

export const SESSION_COOKIE = 'oc_session';

const CACHE_MS = 60_000;
const TOUCH_INTERVAL_MS = 60 * 60_000;

export interface SessionUser {
  id: number;
  username: string;
  emailVerified: boolean;
}

/**
 * Oturumlar. Çerezde rastgele bir anahtar (64 hex) taşınır; veritabanında (sessions) yalnızca SHA-256 özeti durur.
 * Çıkışta satır silinir: eski veya çalınmış bir çerez hemen geçersiz olur. Her istekte veritabanına gitmemek için
 * geçerli oturumlar 60 sn bellekte tutulur; oturum silinince önbellekten de çıkarılır.
 * SESSION_IDLE_DAYS boyunca kullanılmayan oturum geçersiz sayılır (last_seen_at en fazla saatte bir güncellenir).
 */
export class SessionStore {
  private readonly cache = new Map<string, { user: SessionUser; until: number }>();

  constructor(
    private readonly db: Kysely<Database>,
    private readonly idleDays: number,
  ) {}

  /** Yeni oturum açar; çereze yazılacak anahtarı döndürür. */
  async create(userId: number): Promise<string> {
    const token = randomToken();
    await this.db.insertInto('sessions').values({ token_hash: sha256Hex(token), user_id: userId }).execute();
    return token;
  }

  /** Çerezdeki anahtarın kullanıcısı; geçersizse null. Veritabanına ulaşılamazsa hata fırlatır. */
  async validate(token: string | undefined): Promise<SessionUser | null> {
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
    const digest = sha256Hex(token);
    const cached = this.cache.get(digest);
    if (cached && cached.until > Date.now()) return cached.user;

    const idleLimit = new Date(Date.now() - this.idleDays * 86_400_000);
    const row = await this.db
      .selectFrom('sessions as s')
      .innerJoin('users as u', 'u.id', 's.user_id')
      .select(['u.id', 'u.username', 'u.email_verified', 's.last_seen_at'])
      .where('s.token_hash', '=', digest)
      .where('s.last_seen_at', '>', idleLimit)
      .executeTakeFirst();
    if (!row) {
      this.cache.delete(digest);
      return null;
    }
    if (Date.now() - row.last_seen_at.getTime() > TOUCH_INTERVAL_MS) {
      await this.db.updateTable('sessions').set({ last_seen_at: new Date() }).where('token_hash', '=', digest).execute();
    }
    const user = { id: row.id, username: row.username, emailVerified: row.email_verified };
    this.cache.set(digest, { user, until: Date.now() + CACHE_MS });
    if (this.cache.size > 10_000) this.pruneCache();
    return user;
  }

  async delete(token: string): Promise<void> {
    const digest = sha256Hex(token);
    this.cache.delete(digest);
    await this.db.deleteFrom('sessions').where('token_hash', '=', digest).execute();
  }

  /** Kullanıcı bilgisi değişti (ör. e-posta doğrulandı): bir sonraki istekte veritabanından okunsun. */
  invalidate(token: string | undefined): void {
    if (token) this.cache.delete(sha256Hex(token));
  }

  /** Veritabanından silinmiş oturumları (özetleriyle) önbellekten de çıkarır. */
  forget(digests: readonly string[]): void {
    for (const digest of digests) this.cache.delete(digest);
  }

  /** Kullanıcının bütün oturumlarını kapatır (şifre değişti, hesap silindi). */
  async deleteAllForUser(userId: number, db: Kysely<Database> = this.db): Promise<void> {
    const rows = await db.deleteFrom('sessions').where('user_id', '=', userId).returning('token_hash').execute();
    this.forget(rows.map((r) => r.token_hash));
  }

  private pruneCache(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache) if (entry.until <= now) this.cache.delete(key);
  }
}
