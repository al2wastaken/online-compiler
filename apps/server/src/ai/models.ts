/** Modelin çağrıldığı servis. Gemini (Gemma dahil) kendi API'siyle, Groq ve Cloudflare Workers AI OpenAI uyumlu API ile çağrılır. */
export type AiProvider = 'gemini' | 'groq' | 'cloudflare';
export const AI_PROVIDERS: readonly AiProvider[] = ['gemini', 'groq', 'cloudflare'];

/** Modeli geliştiren şirket (menüdeki logo). Bilinmeyenler "other". */
export type AiOwner = 'google' | 'openai' | 'meta' | 'alibaba' | 'zai' | 'other';

/** Model kimliğinden şirketi çıkarır: gemini/gemma → Google, gpt-oss → OpenAI, llama → Meta, qwen → Alibaba, glm → Z.ai. */
export function ownerOf(apiId: string): AiOwner {
  const id = apiId.toLowerCase();
  if (/(^|\/)(gemini|gemma)/.test(id)) return 'google';
  if (/(^|\/)gpt-oss|^openai\//.test(id)) return 'openai';
  if (/(^|\/)llama|^meta/.test(id)) return 'meta';
  if (/(^|\/)qwen/.test(id)) return 'alibaba';
  if (/(^|\/)glm|zai-org\//.test(id)) return 'zai';
  return 'other';
}

/**
 * Bir yapay zekâ modeli ve sitenin o model için uyduğu sınırlar (AI_MODELS ayarından).
 *
 * "id" sitenin içindeki kimliktir (istekler, ai_usage ve mesaj kayıtları): Gemini modellerinde API'deki adla aynıdır
 * (eski kayıtlar bozulmasın), diğerlerinde "sağlayıcı:ad" biçimindedir (ör. "groq:openai/gpt-oss-120b"). Aynı model iki
 * sağlayıcıda olabilir; sınırları ayrı sayılır.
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

  /** Sağlayıcının API'sindeki model adı. */
  readonly apiId: string;
  readonly owner: AiOwner;

  constructor(
    readonly id: string,
    readonly provider: AiProvider,
    readonly label: string,
    /** Bütçe birimi çarpanı (bkz. costUnits). Varsayılan listede hepsi 1; AI_MODELS ile değiştirilebilir. */
    readonly weight: number,
    readonly requestsPerMinute: number,
    readonly tokensPerMinute: number,
    readonly requestsPerDay: number,
  ) {
    this.apiId = provider === 'gemini' ? id : id.slice(provider.length + 1);
    this.owner = ownerOf(this.apiId);
  }

  /** Gemini'nin thinkingLevel ayarını destekliyor mu? (Gemma desteklemez; gönderilirse 400 döner.) */
  get supportsThinkingLevel(): boolean {
    return this.provider === 'gemini' && !this.apiId.toLowerCase().startsWith('gemma');
  }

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

/**
 * Ayar biçimi (modeller ";" ile ayrılır): [sağlayıcı:]ad|görünen ad|maliyet ağırlığı|RPM|TPM|RPD.
 * Sağlayıcı yazılmazsa gemini'dir. Bozuk satırlar ve aynı kimlik ikinci kez yazılırsa atlanır.
 */
export function parseModels(setting: string): AiModel[] {
  const models: AiModel[] = [];
  for (const item of setting.split(';')) {
    const parts = item.split('|').map((p) => p.trim());
    if (parts.length !== 6 || !parts[0]) continue;
    const colon = parts[0].indexOf(':');
    const prefix = colon > 0 ? parts[0].slice(0, colon) : '';
    const provider: AiProvider = (AI_PROVIDERS as readonly string[]).includes(prefix) ? (prefix as AiProvider) : 'gemini';
    // Gemini modelleri önekiz saklanır ("gemini:gemini-helium" de yazılabilir)
    const id = provider === 'gemini' && prefix === 'gemini' ? parts[0].slice(colon + 1) : parts[0];
    if (!id || (provider !== 'gemini' && id.length <= provider.length + 1) || models.some((m) => m.id === id)) continue;
    const weight = Number(parts[2]);
    const [rpm, tpm, rpd] = parts.slice(3).map((p) => Number.parseInt(p, 10));
    if (!(weight > 0) || !(rpm! > 0) || !(tpm! > 0) || !(rpd! > 0)) continue;
    models.push(new AiModel(id, provider, parts[1] || id, weight, rpm!, tpm!, rpd!));
  }
  return models;
}

/** Bir model çağrısının token sayıları (Gemini usageMetadata / OpenAI usage). */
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
 * Token sayılarını bütçe birimine çevirir; sonuç modelin ağırlığıyla çarpılır (varsayılan listede hepsi 1).
 * Ücretsiz katmanda para ödenmese de birim, kullanıcının sitenin ortak Gemini sınırlarından aldığı payı ölçer.
 */
export function costUnits(tokens: AiTokens, model: AiModel | null): number {
  const fresh = Math.max(0, tokens.input - tokens.cached);
  const raw = fresh + tokens.cached * CACHED_WEIGHT + (tokens.output + tokens.thoughts) * OUTPUT_WEIGHT;
  return Math.ceil(raw * (model?.weight ?? 1));
}
