import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { costUnits, parseModels } from '../src/ai/models';
import { normalizeIp, pacificMidnight } from '../src/ai/quota';

describe('AI bütçesi yardımcıları', () => {
  it('IP: IPv4 aynen, eşlenmiş IPv6 IPv4\'e, IPv6 /64 ön ekine indirgenir', () => {
    expect(normalizeIp('203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(normalizeIp('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(normalizeIp('::1')).toBe('::1');
    expect(normalizeIp('bozuk')).toBe('?');
  });

  it('Pasifik gece yarısı: yaz ve kış saatinde doğru UTC anı', () => {
    // 15 Aralık 2026 10:00 UTC = 02:00 PST → gün başı 08:00 UTC
    expect(pacificMidnight(new Date('2026-12-15T10:00:00Z')).toISOString()).toBe('2026-12-15T08:00:00.000Z');
    // 15 Aralık 2026 05:00 UTC = 14 Aralık 21:00 PST → önceki gün
    expect(pacificMidnight(new Date('2026-12-15T05:00:00Z')).toISOString()).toBe('2026-12-14T08:00:00.000Z');
    // Temmuz: PDT (UTC-7)
    expect(pacificMidnight(new Date('2026-07-01T12:00:00Z')).toISOString()).toBe('2026-07-01T07:00:00.000Z');
  });

  it('model ayarı ayrıştırılır, bozuk satırlar atlanır; birim çıktıyı 5 kat, önbelleği çeyrek sayar', () => {
    const models = parseModels('a|A|1|5|250000|20; bozuk ;b|B|0.4|15|250000|500;c|C|x|1|1|1');
    expect(models.map((m) => [m.id, m.label, m.weight])).toEqual([
      ['a', 'A', 1],
      ['b', 'B', 0.4],
    ]);
    const tokens = { input: 1000, cached: 400, output: 100, thoughts: 20 };
    expect(costUnits(tokens, models[0]!)).toBe(600 + 100 + 600);
    expect(costUnits(tokens, models[1]!)).toBe(Math.ceil(1300 * 0.4));
  });

  it('varsayılan liste: ilk model Helium, bütçe ağırlığı hepsinde aynı', () => {
    const models = parseModels(loadConfig({ DATABASE_URL: 'postgres://x:x@127.0.0.1:5432/x' }).AI_MODELS);
    expect(models).toHaveLength(7);
    expect(models[0]!.id).toBe('gemini-helium');
    expect(models.filter((m) => m.provider === 'gemini')).toHaveLength(1);
    expect(new Set(models.map((m) => m.weight))).toEqual(new Set([1]));
  });

  it('sağlayıcı öneki, API adı, şirket ve Gemma\'nın düşünme ayarı', () => {
    const models = parseModels(
      'gemini:gemini-3.8-flash|G|1|5|9|9;gemma-4-31b-it|Gm|1|5|9|9;groq:openai/gpt-oss-120b|O|1|5|9|9;' +
        'groq:llama-3.3-70b-versatile|L|1|5|9|9;groq:qwen/qwen3.8-27b|Q|1|5|9|9;groq:|Bos|1|5|9|9;' +
        'groq:qwen/qwen3.8-27b|Tekrar|1|5|9|9;cloudflare:@cf/zai-org/glm-4.7-flash|Z|1|5|9|9;bilinmeyen:x|X|1|5|9|9',
    );
    expect(models.map((m) => [m.id, m.provider, m.apiId, m.owner, m.supportsThinkingLevel])).toEqual([
      ['gemini-3.8-flash', 'gemini', 'gemini-3.8-flash', 'google', true],
      ['gemma-4-31b-it', 'gemini', 'gemma-4-31b-it', 'google', false],
      ['groq:openai/gpt-oss-120b', 'groq', 'openai/gpt-oss-120b', 'openai', false],
      ['groq:llama-3.3-70b-versatile', 'groq', 'llama-3.3-70b-versatile', 'meta', false],
      ['groq:qwen/qwen3.8-27b', 'groq', 'qwen/qwen3.8-27b', 'alibaba', false],
      ['cloudflare:@cf/zai-org/glm-4.7-flash', 'cloudflare', '@cf/zai-org/glm-4.7-flash', 'zai', false],
      // Bilinmeyen önek sağlayıcı sayılmaz: Gemini model adı olarak kalır
      ['bilinmeyen:x', 'gemini', 'bilinmeyen:x', 'other', true],
    ]);
  });

  it('dakikalık sınır: RPM dolunca bekleme süresi verilir', () => {
    const [model] = parseModels('a|A|1|2|1000|20');
    expect(model!.waitSeconds(100)).toBe(0);
    model!.record(100);
    model!.record(100);
    expect(model!.waitSeconds(100)).toBeGreaterThan(0);
    // Tek istek TPM'i aşıyorsa
    expect(parseModels('b|B|1|2|1000|20')[0]!.waitSeconds(5000)).toBe(60);
  });
});
