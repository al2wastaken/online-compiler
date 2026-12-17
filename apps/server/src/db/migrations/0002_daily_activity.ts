import { sql, type Kysely } from 'kysely';

/**
 * Günlük kullanım ölçümü: kim (misafir / üye) siteyi açtı, kod çalıştırdı, AI'a yazdı. Kişi ve gün başına tek satır.
 * Misafirin IP'si saklanmaz; COOKIE_SECRET anahtarlı HMAC özeti tutulur (geri çevrilemez, tabloya bakan IP'yi
 * öğrenemez). Kayıtlar ACTIVITY_RETENTION_DAYS gün sonra silinir.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE daily_activity (
      day          date        NOT NULL,            -- Türkiye saatine göre gün
      visitor      varchar(40) NOT NULL,            -- üye: 'u:<id>', misafir: 'g:<IP'nin HMAC özeti>'
      user_id      integer     REFERENCES users (id) ON DELETE SET NULL,
      is_member    boolean     NOT NULL,            -- hesap silinse de o günün üye/misafir bilgisi kalsın
      opens        integer     NOT NULL DEFAULT 0,  -- editör açılışı (tarayıcı JS çalıştırınca gelir; botlar çoğunlukla gelmez)
      runs         integer     NOT NULL DEFAULT 0,  -- "Çalıştır" ile konteynere ulaşan çalıştırmalar
      ai_messages  integer     NOT NULL DEFAULT 0,  -- AI Chat'e gönderilen mesajlar
      PRIMARY KEY (day, visitor)
    );
    CREATE INDEX ix_daily_activity_day ON daily_activity (day);
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS daily_activity`.execute(db);
}
