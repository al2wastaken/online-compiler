/**
 * Bir Gemini modeli ve sitenin o model için uyduğu sınırlar (AI_MODELS ayarından).
 *
 * Gemini API'nin ücretsiz katmanında her modelin PROJE başına sınırları vardır: dakikada istek (RPM), dakikada girdi
 * tokeni (TPM) ve günde istek (RPD, Pasifik saatiyle gece yarısı sıfırlanır). Bu sınırlar aşılırsa Google 429 döndürür
 * ve site herkes için durur. Site bu yüzden sınırları kendisi de sayar:
 *   - RPM ve TPM bellekte (son 60 saniye),
 *   - RPD veritabanında (ai_usage tablosunda o modelin bugünkü satır sayısı).
 * Sınıra gelen model "dolu" sayılır; AI Chat sıradaki modele geçer.
 */
export class AiModel {
  /** Son 60 saniyedeki istekler: zaman (ms) ve girdi tokeni. */
  private readonly recent: { at: number; tokens: number }[] = [];

  constructor(
    readonly id: string,
    readonly label: string,
    /** Bütçe birimi çarpanı: ucuz/küçük model daha az birim harcar (bkz. costUnits). */
    readonly weight: number,
    readonly requestsPerMinute: number,
    readonly tokensPerMinute: number,
    readonly requestsPerDay: number,
  ) {}

  /**
   * Dakikalık sınırlara göre şimdi bir istek gönderilebilir mi? Gönderilemiyorsa kaç saniye sonra yer açılacağı döner;
   * gönderilebiliyorsa 0.
   */
  waitSeconds(estimatedTokens: number): number {
    this.trim();
    const tokens = this.recent.reduce((sum, item) => sum + item.tokens, 0);
    const ok = this.recent.length < this.requestsPerMinute && tokens + estimatedTokens <= this.tokensPerMinute;
    if (ok) return 0;
    if (this.recent.length === 0) return 60; // tek istek bile TPM'i aşıyor: bir dakika beklemek de yetmez
    return Math.max(1, Math.ceil(60 - (Date.now() - this.recent[0]!.at) / 1000));
  }

  /** Gönderilen bir isteği dakikalık sayaca ekler (gerçek girdi tokeniyle). */
  record(inputTokens: number): void {
    this.trim();
    this.recent.push({ at: Date.now(), tokens: Math.max(0, inputTokens) });
  }

  private trim(): void {
    const limit = Date.now() - 60_000;
    while (this.recent.length > 0 && this.recent[0]!.at < limit) this.recent.shift();
  }
}

/** Ayar biçimi (modeller ";" ile ayrılır): kimlik|görünen ad|maliyet ağırlığı|RPM|TPM|RPD. Bozuk satırlar atlanır. */
export function parseModels(setting: string): AiModel[] {
  const models: AiModel[] = [];
  for (const item of setting.split(';')) {
    const parts = item.split('|').map((p) => p.trim());
    if (parts.length !== 6 || !parts[0]) continue;
    const weight = Number(parts[2]);
    const [rpm, tpm, rpd] = parts.slice(3).map((p) => Number.parseInt(p, 10));
    if (!(weight > 0) || !(rpm! > 0) || !(tpm! > 0) || !(rpd! > 0)) continue;
    models.push(new AiModel(parts[0], parts[1] || parts[0], weight, rpm!, tpm!, rpd!));
  }
  return models;
}

/** Bir Gemini çağrısının token sayıları (cevaptaki usageMetadata). */
export interface AiTokens {
  /** promptTokenCount (önbellekten gelenler dahil) */
  input: number;
  /** cachedContentTokenCount */
  cached: number;
  /** candidatesTokenCount */
  output: number;
  /** thoughtsTokenCount */
  thoughts: number;
}

export const emptyTokens = (): AiTokens => ({ input: 0, cached: 0, output: 0, thoughts: 0 });

export function addTokens(total: AiTokens, more: AiTokens): void {
  total.input += more.input;
  total.cached += more.cached;
  total.output += more.output;
  total.thoughts += more.thoughts;
}

/** Çıktı ve düşünme tokeni, girdi tokeninden ~5 kat pahalıdır (Gemini'nin ücretli fiyatlarındaki oran). */
const OUTPUT_WEIGHT = 5;
/** Önbellekten gelen girdi (aynı workspace'in tekrar gönderilmesi) normal girdinin ~%25'i sayılır. */
const CACHED_WEIGHT = 0.25;

/**
 * Token sayılarını bütçe birimine çevirir; sonuç modelin ağırlığıyla çarpılır (Flash-Lite, Flash'tan ucuzdur).
 * Ücretsiz katmanda para ödenmese de birim, kullanıcının sitenin ortak Gemini sınırlarından aldığı payı ölçer.
 */
export function costUnits(tokens: AiTokens, model: AiModel | null): number {
  const fresh = Math.max(0, tokens.input - tokens.cached);
  const raw = fresh + tokens.cached * CACHED_WEIGHT + (tokens.output + tokens.thoughts) * OUTPUT_WEIGHT;
  return Math.ceil(raw * (model?.weight ?? 1));
}
