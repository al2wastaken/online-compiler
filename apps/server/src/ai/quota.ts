import { createHash, randomBytes } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema';
import type { AiTokens } from './models';

const DEVICE_COOKIE = 'oc_ai_device';
const DEVICE_TOKEN = /^[0-9a-f]{32}$/;
const MAX_FINGERPRINT_LENGTH = 4000;
/** ai_usage.status: başarılı çağrı (yalnızca bunlar bütçeye sayılır). */
const SUCCEEDED = 1;

/**
 * Token bütçesi için isteği yapanın kimliği.
 *
 * Giriş yapmamış kullanıcı üç ayrı işaretle tanınır; bütçe, BUNLARDAN BİRİNE ait tüm kullanımların toplamıdır:
 *   1. IP adresi    : sunucunun gördüğü adres. IPv6'da /64 ön eki kullanılır (bir bağlantı bu aralıktaki sayısız adresi
 *                     kullanabilir).
 *   2. Parmak izi   : tarayıcı ve cihaz özellikleri (web: lib/ide/fingerprint.ts) + istek başlıkları, sunucuda SHA-256.
 *                     Gizli sekme, çerez silme veya başka bir ağa geçince de aynı kalır.
 *   3. Cihaz anahtarı: tarayıcıya verilen, JavaScript'in okuyamadığı (HttpOnly) rastgele çerez.
 * Giriş yapmış kullanıcı yalnızca hesabıyla sayılır. Bütçe her iki durumda da son AI_WINDOW_HOURS saate göre sayılır.
 */
export interface AiIdentity {
  userId: number | null;
  ip: string;
  fingerprint: string | null;
  device: string | null;
}

export interface QuotaStatus {
  budget: number;
  used: number;
  remaining: number;
  /** Kullanılan yüzde (0-100). Arayüz bütçeyi yüzde olarak gösterir. */
  percentUsed: number;
  /** En eski kullanımın pencereden çıkmasına kalan süre (saniye). */
  resetSeconds: number;
}

/** İstekten kimliği çıkarır. Giriş yapılmamışsa cihaz çerezi yoksa oluşturulur. */
export function identityFromRequest(
  request: FastifyRequest,
  reply: FastifyReply,
  fingerprintComponents: string | null | undefined,
  secureCookie: boolean,
): AiIdentity {
  const identity: AiIdentity = { userId: request.user?.id ?? null, ip: normalizeIp(request.ip), fingerprint: null, device: null };
  if (identity.userId !== null) return identity;

  if (fingerprintComponents && fingerprintComponents.trim() && fingerprintComponents.length <= MAX_FINGERPRINT_LENGTH) {
    // Bileşenler tarayıcıdan gelir; istek başlıkları da eklenip sunucuda özetlenir
    const raw = `${fingerprintComponents}|ua=${request.headers['user-agent'] ?? ''}|al=${request.headers['accept-language'] ?? ''}`;
    identity.fingerprint = createHash('sha256').update(raw, 'utf8').digest('hex');
  }

  const existing = request.cookies[DEVICE_COOKIE];
  if (existing && DEVICE_TOKEN.test(existing)) {
    identity.device = existing;
  } else {
    identity.device = randomBytes(16).toString('hex');
    reply.setCookie(DEVICE_COOKIE, identity.device, {
      path: '/',
      httpOnly: true, // JavaScript okuyamaz/silemez
      secure: secureCookie,
      sameSite: 'lax',
      maxAge: 365 * 86_400,
    });
  }
  return identity;
}

/** Giriş yapmamış kullanıcı parmak izi göndermediyse (ör. tarayıcı dışı bir araç) hata mesajı. */
export function identityError(identity: AiIdentity): string | null {
  return identity.userId === null && identity.fingerprint === null
    ? 'Tarayıcı doğrulanamadı. Sayfayı yenileyip tekrar deneyin veya giriş yapın.'
    : null;
}

/** IPv4 olduğu gibi; IPv4'e eşlenmiş IPv6 (::ffff:1.2.3.4) IPv4'e çevrilir; IPv6'nın ilk 64 biti alınır. */
export function normalizeIp(address: string | undefined): string {
  if (!address) return '?';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1]!;
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return '?';
  if (address === '::1') return address;
  // "::" kısaltmasını açıp ilk dört grubu al
  const [head = '', tail = ''] = address.split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = address.includes('::') ? (tail ? tail.split(':') : []) : [];
  const groups = address.includes('::')
    ? [...headGroups, ...Array<string>(8 - headGroups.length - tailGroups.length).fill('0'), ...tailGroups]
    : headGroups;
  const prefix = groups.slice(0, 4).map((g) => Number.parseInt(g || '0', 16).toString(16));
  return `${prefix.join(':')}::/64`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 3600) return `${Math.max(1, Math.ceil(seconds / 60))} dakika`;
  return `${Math.ceil(seconds / 3600)} saat`;
}

/**
 * Yapay zekâ kullanım kayıtları (ai_usage). Her satır bir Gemini çağrısıdır: token sayıları, bunlardan hesaplanan
 * bütçe birimi ve kullanılan model.
 *   - Son AI_WINDOW_HOURS saatteki SUM(units) bütçeyi geçemez (kayan pencere).
 *   - Model başına günlük istek sayısı (Gemini ücretsiz katmanının RPD sınırı): o modelin Pasifik saatine göre bugünkü
 *     satır sayısı.
 * Bir kullanıcı aynı anda tek tur çalıştırabildiği için bütçe en fazla bir model çağrısı kadar aşılabilir.
 */
export class AiUsageRepository {
  constructor(
    private readonly db: Kysely<Database>,
    private readonly windowHours: number,
    private readonly userBudget: number,
    private readonly guestBudget: number,
  ) {}

  async status(identity: AiIdentity): Promise<QuotaStatus> {
    const budget = identity.userId !== null ? this.userBudget : this.guestBudget;
    const row = await this.db
      .selectFrom('ai_usage')
      .select([
        sql<string>`COALESCE(SUM(units), 0)`.as('used'),
        sql<number | null>`EXTRACT(EPOCH FROM (MIN(created_at) + make_interval(hours => ${this.windowHours}) - now()))`.as('reset'),
      ])
      .where('status', '=', SUCCEEDED)
      .where(sql<boolean>`created_at > now() - make_interval(hours => ${this.windowHours})`)
      .where((eb) =>
        identity.userId !== null
          ? eb('user_id', '=', identity.userId)
          : eb.and([
              eb('user_id', 'is', null),
              eb.or([
                eb('ip', '=', identity.ip),
                ...(identity.fingerprint ? [eb('fingerprint', '=', identity.fingerprint)] : []),
                ...(identity.device ? [eb('device_key', '=', identity.device)] : []),
              ]),
            ]),
      )
      .executeTakeFirstOrThrow();
    const used = Number(row.used);
    return {
      budget,
      used,
      remaining: Math.max(0, budget - used),
      percentUsed: budget <= 0 ? 100 : Math.min(100, Math.round((used * 100) / budget)),
      resetSeconds: row.reset === null ? 0 : Math.max(0, Math.ceil(Number(row.reset))),
    };
  }

  /** Bir Gemini çağrısını kaydeder (yalnızca başarılı çağrılar; başarısız çağrı bütçe yemez). */
  async record(identity: AiIdentity, model: string, tokens: AiTokens, units: number): Promise<void> {
    await this.db
      .insertInto('ai_usage')
      .values({
        user_id: identity.userId,
        ip: identity.ip,
        fingerprint: identity.fingerprint,
        device_key: identity.device,
        status: SUCCEEDED,
        model,
        units,
        input_tokens: tokens.input,
        cached_tokens: tokens.cached,
        output_tokens: tokens.output,
        thought_tokens: tokens.thoughts,
      })
      .execute();
  }

  /** Modelin bugün (Pasifik saatiyle; Gemini'nin günlük sınırı o saatte sıfırlanır) kaç kez çağrıldığı. */
  async requestsToday(model: string): Promise<number> {
    const row = await this.db
      .selectFrom('ai_usage')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('model', '=', model)
      .where('status', '=', SUCCEEDED)
      .where('created_at', '>=', pacificMidnight())
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }
}

/** Pasifik saatine (America/Los_Angeles, yaz saati dahil) göre bugünün başlangıcı. */
export function pacificMidnight(now = new Date()): Date {
  const zone = 'America/Los_Angeles';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  // O günün UTC gece yarısından başlayıp saat farkını düzelt (iki adım: yaz saati geçişi günü de doğru olsun)
  let guess = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  for (let i = 0; i < 2; i++) guess = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - offsetMs(zone, guess);
  return new Date(guess);
}

/** Bir saat diliminin verilen andaki UTC farkı (ms; Pasifik için negatif). */
function offsetMs(zone: string, at: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return local - Math.floor(at / 1000) * 1000;
}
