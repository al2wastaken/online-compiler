import { existsSync } from 'node:fs';
import { z } from 'zod';

/**
 * Sunucu ayarları ortam değişkenlerinden okunur ve başlangıçta doğrulanır (eski web.config appSettings'in karşılığı).
 * Geliştirmede çalışma klasöründe .env dosyası varsa yüklenir; sunucuda değerleri systemd EnvironmentFile verir
 * (/etc/onlinecompiler/secrets.env). Gizli değerler (anahtarlar, şifreler) yalnızca bu yollarla gelir, repoya yazılmaz.
 */
if (existsSync('.env')) process.loadEnvFile('.env');

const DEV_COOKIE_SECRET = 'gelistirme-icin-sabit-anahtar-yayinda-kullanmayin!!';

const int = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const optional = z
  .string()
  .optional()
  .transform((value) => (value && value.trim() ? value.trim() : undefined));
const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true' || value === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: int(8090),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Sitenin tarayıcıdaki adresi. CSRF kontrolü (Origin), Google dönüş adresi ve e-posta imzası bunu kullanır. */
  PUBLIC_URL: z.url().default('http://localhost:5173'),
  /** Önündeki vekil sunucu (Caddy). Örn. "loopback". Boşsa X-Forwarded-For okunmaz. */
  TRUST_PROXY: optional,
  /** Google girişindeki geçici çerezleri şifreler. En az 32 karakter; yayında mutlaka değiştirilmeli. */
  COOKIE_SECRET: z.string().min(32).default(DEV_COOKIE_SECRET),
  DATABASE_URL: z.string().default('postgres://oc:oc@localhost:5433/onlinecompiler'),

  // ---- Oturum ve hız sınırları ----
  /** Bu kadar gün kullanılmayan oturum kapanır. */
  SESSION_IDLE_DAYS: int(7),
  RATE_LIMIT_PER_MINUTE: int(10), // kod çalıştırma, kullanıcı/IP başına
  /** Aynı kullanıcı/IP'den aynı anda açık terminal oturumu. */
  MAX_SESSIONS_PER_CLIENT: int(1),
  LOGIN_LIMIT_PER_IP: int(30), // 5 dakikada
  LOGIN_FAIL_LIMIT_PER_USER: int(5), // LOGIN_LOCK_MINUTES içinde
  LOGIN_LOCK_MINUTES: int(15),
  REGISTER_LIMIT_PER_IP: int(20), // saatte
  EMAIL_SEND_LIMIT_PER_HOUR: int(5),

  // ---- Gizlilik metni (KVKK aydınlatma): veri sorumlusu ve saklama süreleri ----
  PRIVACY_OWNER: z.string().default('Online Compiler site yöneticisi'),
  PRIVACY_CONTACT: z.string().default('site yöneticisi'),
  AI_USAGE_RETENTION_DAYS: int(90),
  // daily_activity (günlük kullanım ölçümü) kayıtlarının saklanma süresi
  ACTIVITY_RETENTION_DAYS: int(180),
  LOG_RETENTION_DAYS: int(30),

  // ---- Dış servisler (boşsa ilgili özellik kapalı) ----
  TURNSTILE_SITE_KEY: optional,
  TURNSTILE_SECRET: optional,
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  SMTP_HOST: optional,
  SMTP_PORT: int(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  SMTP_FROM: optional,

  // ---- AI Chat: Google Gemini (Gemma dahil), Groq ve Cloudflare Workers AI. Hiçbir anahtar yoksa özellik kapalıdır ----
  GEMINI_API_KEY: optional,
  /** Tüm sağlayıcılar için: ilk cevaba kadar ve iki parça arasında en fazla bu kadar saniye beklenir. */
  GEMINI_TIMEOUT_SECONDS: int(60),
  /** Yalnızca test/geliştirme: Gemini yerine sahte bir sunucu (ör. http://127.0.0.1:8099/v1beta/models/). */
  GEMINI_BASE_URL: z.url().default('https://generativelanguage.googleapis.com/v1beta/models/'),
  GROQ_API_KEY: optional,
  /** OpenAI uyumlu adres (sonu "/" ile); testlerde sahte sunucu verilir. */
  GROQ_BASE_URL: z.url().default('https://api.groq.com/openai/v1/'),
  /** Cloudflare Workers AI: hesap kimliği (32 onaltılık karakter) ve "Workers AI" izinli API jetonu; ikisi de gerekir. */
  CLOUDFLARE_ACCOUNT_ID: optional.refine((value) => !value || /^[0-9a-f]{32}$/i.test(value), {
    message: 'CLOUDFLARE_ACCOUNT_ID 32 onaltılık karakter olmalı',
  }),
  CLOUDFLARE_API_TOKEN: optional,
  /** Yalnızca test: hesap adresinden kurulan OpenAI uyumlu adres yerine sahte sunucu (sonu "/" ile). */
  CLOUDFLARE_BASE_URL: z.url().optional(),
  /**
   * Modeller ";" ile ayrılır, her biri: [sağlayıcı:]ad|görünen ad|maliyet ağırlığı|RPM|TPM|RPD. İlki varsayılandır.
   * Sağlayıcı gemini (yazılmazsa), groq veya cloudflare'dir; anahtarı olmayan sağlayıcının modelleri gösterilmez.
   * RPM/TPM/RPD, sağlayıcıların ücretsiz katman sınırlarıdır; site bunları kendisi de sayar (ai/models.ts).
   * Google, Helium'un ücretsiz RPM/TPM/RPD sınırlarını yayımlamıyor; aynı fiyattaki Hydrogen'inkiler varsayıldı (2026-12-19).
   * Groq'un ücretsiz hesapta model başına RPD 100 ve TPM 8000 verdiği x-ratelimit-* başlıklarından okundu (2026-12-15);
   * RPM başlıkta yok, belgedeki 10 kullanıldı.
   * Cloudflare ücretsiz katmanda istekleri değil "neuron"ları sayar: günde 10.000 (00:00 UTC'de sıfırlanır; GPT-OSS 120B
   * için milyon girdi tokeni ~31.800, çıktı ~68.200 neuron). RPD bu yüzden kaba bir tahmindir; dolunca API hata
   * döndürür ve sıradaki modele geçilir. Metin modellerinde dakikada 300 istek sınırı vardır.
   */
  AI_MODELS: z
    .string()
    .default(
      'gemini-3.8-flash|Gemini 3.8 Flash|1|5|250000|20;' +
        'gemini-4-hydrogen|Gemini 4 Hydrogen|2|5|250000|20;' +
        'gemini-helium|Gemini Helium|2|5|250000|20;' +
        'gemini-3.5-flash-lite|Gemini 3.5 Flash-Lite|0.4|15|250000|500;' +
        'gemma-4-31b-it|Gemma 4 31B|0.5|30|15000|14400;' +
        'gemma-4-26b-a4b-it|Gemma 4 26B A4B|0.3|30|15000|14400;' +
        'groq:openai/gpt-oss-120b|GPT-OSS 120B|0.6|10|8000|100;' +
        'groq:openai/gpt-oss-20b|GPT-OSS 20B|0.3|10|8000|100;' +
        'groq:qwen/qwen3.8-27b|Qwen 3.8 27B|0.4|10|8000|100;' +
        'cloudflare:@cf/openai/gpt-oss-120b|GPT-OSS 120B|0.6|60|100000|60;' +
        'cloudflare:@cf/qwen/qwen3.8-27b|Qwen 3.8 27B|0.6|60|100000|30;' +
        'cloudflare:@cf/zai-org/glm-4.7-flash|GLM 4.7 Flash|0.3|60|100000|150',
    ),
  /** Gemini düşünme düzeyi: low | medium | high. */
  AI_THINKING_LEVEL: z.enum(['low', 'medium', 'high']).default('medium'),
  /** Token bütçesi (birim, bkz. ai/models.ts costUnits), son AI_WINDOW_HOURS saate göre kayan pencere. */
  AI_WINDOW_HOURS: int(24),
  AI_USER_BUDGET: int(80_000),
  AI_GUEST_BUDGET: int(15_000),
  /** Kısa süreli patlamalara karşı: kullanıcı/IP başına dakikada mesaj. */
  AI_RATE_LIMIT_PER_MINUTE: int(6),
  /** Bir turda (kullanıcının bir mesajı) en fazla model çağrısı ve program çalıştırma. */
  AI_MAX_STEPS_PER_TURN: int(8),
  AI_MAX_RUNS_PER_TURN: int(3),
  /** Önceki mesajlardan bağlama en fazla bu kadar (tahmini) token konur. */
  AI_HISTORY_TOKENS: int(12_000),

  // ---- Kod çalıştırma (runner) ----
  /** Boşsa dockerode varsayılanı: DOCKER_HOST veya işletim sisteminin yerel soketi. */
  DOCKER_HOST: optional,
  /** Konteyner çalışma ortamı; sunucuda "runsc" (gVisor). Boşsa Docker'ın varsayılanı (runc). */
  RUNNER_RUNTIME: optional,
  RUN_TIMEOUT_SECONDS: int(10),
  INTERACTIVE_TIMEOUT_SECONDS: int(60),
  COMPILE_TIMEOUT_SECONDS: int(30),
  MAX_OUTPUT_KB: int(64),
  MAX_CONCURRENT_RUNS: int(3),
  QUEUE_WAIT_SECONDS: int(20),
  RUN_MEMORY_MB: int(256),
  COMPILE_MEMORY_MB: int(512),
  RUN_CPUS: z.coerce.number().positive().default(0.5),
  RUN_PIDS_LIMIT: int(64),
  /** Her imaj için hazır bekletilen konteyner sayısı (0: havuz kapalı). */
  RUNNER_POOL_SIZE: z.coerce.number().int().min(0).default(1),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error('Geçersiz ayarlar:\n' + z.prettifyError(parsed.error));
  const config = parsed.data;
  if (config.NODE_ENV === 'production' && config.COOKIE_SECRET === DEV_COOKIE_SECRET) {
    throw new Error('Yayında COOKIE_SECRET ayarlanmalı (en az 32 karakter, rastgele).');
  }
  return config;
}

export const isDevelopment = (config: Config) => config.NODE_ENV !== 'production';
