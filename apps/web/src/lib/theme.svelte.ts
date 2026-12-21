import { browser } from '$app/env';
import { isTheme, type Theme } from '@oc/shared';
import { api } from './api.ts';
import { session } from './session.svelte.ts';

/**
 * Site teması. Seçilen tema tüm siteyi boyar: <html data-theme="..."> değişir, site.css o temanın renklerini uygular;
 * editör ve terminal de aynı CSS değişkenlerini kullanır. Seçim tarayıcıda ("oc-theme") saklanır; giriş yapılmışsa
 * hesaba da yazılır. Sayfa açılırken temayı static/theme-boot.js uygular.
 */
export interface ThemeInfo {
  id: Theme;
  name: string;
  note?: string;
  group: 'Sistem' | 'Açık' | 'Koyu' | 'Erişilebilirlik';
  /** Menüdeki örnek renkler: zemin, yüzey, vurgu, kod alanı. */
  swatch: [string, string, string, string];
}

export const THEME_LIST: ThemeInfo[] = [
  { id: 'system', name: 'Sistem (otomatik)', note: 'İşletim sisteminin açık / koyu ayarı', group: 'Sistem', swatch: ['#e4e3df', '#f5f4f1', '#161512', '#2456d6'] },
  { id: 'site-light', name: 'Site Açık', group: 'Açık', swatch: ['#e4e3df', '#f5f4f1', '#2456d6', '#f8f7f4'] },
  { id: 'vs-light', name: 'VS Açık', group: 'Açık', swatch: ['#f3f3f3', '#ffffff', '#005fb8', '#ffffff'] },
  { id: 'github-light', name: 'GitHub Açık', group: 'Açık', swatch: ['#f6f8fa', '#ffffff', '#1f883d', '#0969da'] },
  { id: 'solarized-light', name: 'Solarized Açık', group: 'Açık', swatch: ['#eee8d5', '#fdf6e3', '#268bd2', '#859900'] },
  { id: 'site-dark', name: 'Site Koyu', group: 'Koyu', swatch: ['#161512', '#1f1e1a', '#2f62de', '#12110f'] },
  { id: 'vs-dark', name: 'VS Koyu', group: 'Koyu', swatch: ['#181818', '#1f1f1f', '#0078d4', '#1e1e1e'] },
  { id: 'solarized-dark', name: 'Solarized Koyu', group: 'Koyu', swatch: ['#002b36', '#073642', '#268bd2', '#859900'] },
  { id: 'monokai', name: 'Monokai', group: 'Koyu', swatch: ['#1e1f1c', '#272822', '#a6e22e', '#f92672'] },
  { id: 'dracula', name: 'Dracula', group: 'Koyu', swatch: ['#21222c', '#282a36', '#bd93f9', '#ff79c6'] },
  { id: 'nord', name: 'Nord', group: 'Koyu', swatch: ['#272c36', '#2e3440', '#5e81ac', '#88c0d0'] },
  { id: 'hc-black', name: 'Yüksek kontrast', group: 'Erişilebilirlik', swatch: ['#000000', '#000000', '#ffd400', '#3ff2ff'] },
];

const DARK = new Set<Theme>(['site-dark', 'vs-dark', 'solarized-dark', 'monokai', 'dracula', 'nord', 'hc-black']);
const STORAGE_KEY = 'oc-theme';

function storedChoice(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (isTheme(value)) return value;
  } catch {
    /* gizli pencere */
  }
  return 'system';
}

export const theme = $state({ choice: storedChoice(), applied: 'site-light' as Theme, dark: false });

// Dil sayfaları derleme sırasında sunucuda çizilir (prerender): orada window / document yoktur
const systemDark = browser ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function apply(): void {
  if (!browser) return;
  const resolved: Theme = theme.choice === 'system' ? (systemDark?.matches ? 'site-dark' : 'site-light') : theme.choice;
  const root = document.documentElement;
  // Renk geçiş animasyonları tema değişirken kapalı: her şey aynı anda yeni renge geçsin
  root.classList.add('theme-switching');
  setTimeout(() => root.classList.remove('theme-switching'), 50);
  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-mode', DARK.has(resolved) ? 'dark' : 'light');
  theme.applied = resolved;
  theme.dark = DARK.has(resolved);
  syncThemeColor();
}

/**
 * Tarayıcının / kurulmuş uygulamanın başlık çubuğu rengi (<meta name="theme-color">) üst menünün rengine (--surface)
 * eşitlenir; böylece pencere çerçevesi seçilen temayla aynı olur. app.html'deki ilk değerler yalnızca sistemin açık /
 * koyu ayarına bakar. Stil dosyası henüz yüklenmediyse değişken boş gelir; o zaman düzen açılınca tekrar çağrılır.
 */
export function syncThemeColor(): void {
  if (!browser) return;
  const surface = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
  if (!surface) return;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.removeAttribute('media');
    meta.content = surface;
  }
}

systemDark?.addEventListener('change', () => {
  if (theme.choice === 'system') apply();
});
apply();

function remember(id: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* gizli pencere */
  }
}

/** Menüden seçim: uygular, tarayıcıya ve (giriş yapılmışsa) hesaba yazar. */
export function chooseTheme(id: Theme): void {
  theme.choice = id;
  remember(id);
  apply();
  if (session.user) api.put('/api/theme', { theme: id }).catch(() => {}); // kaydedilemezse tarayıcıdaki seçim geçerli
}

/** Girişten sonra hesaptaki tema önceliklidir. */
export async function loadAccountTheme(): Promise<void> {
  if (!session.user) return;
  try {
    const { theme: saved } = await api.get<{ theme: Theme | null }>('/api/theme');
    if (saved && saved !== theme.choice) {
      theme.choice = saved;
      remember(saved);
      apply();
    }
  } catch {
    /* tarayıcıdaki seçim kalır */
  }
}
