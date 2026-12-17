/**
 * Düzenin kaydedilmesi ve yüklenmesi.
 *   - Tarayıcıda her zaman localStorage'da (oc-layout) tutulur: sayfa açılırken titreme olmaz.
 *   - Giriş yapan kullanıcının düzeni ve kendi düzenleri (preset) ayrıca hesabına kaydedilir (bkz. sync).
 */
import { defaultLayout, hidePanel, parseLayout, type Layout } from '@oc/shared';
import { storage } from '../ui.svelte.ts';
import { dock } from './dock.svelte.ts';

const LAYOUT_KEY = 'oc-layout';
const SAVE_DELAY = 800;

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Kayıtlı düzeni yükler; yoksa eski ayarlardan (workspace paneli gizli mi) varsayılanı türetir. */
export function loadLocalLayout(): Layout {
  try {
    const stored = parseLayout(JSON.parse(storage.get(LAYOUT_KEY) ?? 'null'));
    if (stored) return stored;
  } catch {
    /* bozuk kayıt: varsayılana dön */
  }
  return migrateOldSettings();
}

/** Eski sürümün anahtarları: oc-workspace-panel (sol/üst, gizli), oc--split-* oranları. Bir kez okunup silinir. */
function migrateOldSettings(): Layout {
  let layout = defaultLayout();
  try {
    const old = JSON.parse(storage.get('oc-workspace-panel') ?? 'null') as { hidden?: boolean } | null;
    if (old?.hidden) layout = hidePanel(hidePanel(layout, 'workspaces'), 'files');
  } catch {
    /* yok say */
  }
  for (const key of ['oc-workspace-panel', 'oc--split-s', 'oc--split-x', 'oc--split-y', 'oc-pane-tab'])
    storage.remove(key);
  return layout;
}

function saveLocal(layout: Layout): void {
  storage.set(LAYOUT_KEY, JSON.stringify(layout));
}

/** Düzen deposunu başlatır: yerel düzeni yükler, değişiklikleri kaydeder. */
export function startLayoutStore(): void {
  dock.replace(loadLocalLayout());
  dock.onChange = (layout) => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveLocal(layout), SAVE_DELAY);
  };
}

/** Bekleyen kaydı hemen yazar (sayfadan ayrılırken). */
export function flushLayout(): void {
  if (saveTimer === undefined) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  saveLocal(dock.layout);
}

export function resetLayout(): void {
  dock.apply(defaultLayout());
}
