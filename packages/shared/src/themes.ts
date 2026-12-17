/** Site temaları. Sunucu yalnızca bu değerleri kaydeder; görünümleri tarayıcı tarafındadır. "system": işletim sistemine uy. */
export const THEMES = [
  'system',
  'site-light',
  'site-dark',
  'vs-light',
  'vs-dark',
  'github-light',
  'solarized-light',
  'solarized-dark',
  'monokai',
  'dracula',
  'nord',
  'hc-black',
] as const;

export type Theme = (typeof THEMES)[number];

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}
