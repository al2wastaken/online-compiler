/**
 * Düzen deposunun tarayıcıdan bağımsız saf yardımcıları (birim testleriyle doğrulanır):
 *   - yerel preset listesini okuma / doğrulama,
 *   - eski sürümün localStorage anahtarlarını yeni düzene çevirme,
 *   - preset adı denetimi ve misafir aktarımı bildirim metni.
 */
import {
  defaultLayout,
  hidePanel,
  layoutBytes,
  MAX_LAYOUT_BYTES,
  MAX_LAYOUT_PRESETS,
  parseLayout,
  validatePresetName,
  type Layout,
} from '@oc/shared';

export interface UserPreset {
  /** Üye preset'lerinde veritabanı kimliği (number), misafirde yerel kimlik (string). */
  id: string | number;
  name: string;
  layout: Layout;
}

export const OLD_LAYOUT_KEYS = ['oc-workspace-panel', 'oc--split-s', 'oc--split-x', 'oc--split-y', 'oc-pane-tab'] as const;

/** Eski sürümün anahtarları: oc-workspace-panel (gizli mi), oc--split-* oranları. Bir kez okunup silinir. */
export function migrateOldLayout(read: (key: string) => string | null, remove: (key: string) => void): Layout {
  let layout = defaultLayout();
  try {
    const old = JSON.parse(read('oc-workspace-panel') ?? 'null') as { hidden?: boolean } | null;
    if (old?.hidden) layout = hidePanel(hidePanel(layout, 'workspaces'), 'files');
  } catch {
    /* yok say */
  }
  for (const key of OLD_LAYOUT_KEYS) remove(key);
  return layout;
}

/** Tarayıcıda saklanan misafir preset listesini okur; bozuk, yinelenen veya sınırı aşan kayıtları atlar. */
export function parseLocalPresets(raw: string | null): UserPreset[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const result: UserPreset[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < parsed.length && result.length < MAX_LAYOUT_PRESETS; i++) {
    const item = parsed[i] as { id?: unknown; name?: unknown; layout?: unknown } | null;
    if (!item || typeof item.name !== 'string') continue;
    const name = item.name.trim();
    if (validatePresetName(name)) continue;
    const lower = name.toLocaleLowerCase('tr');
    if (seen.has(lower)) continue;
    const layout = parseLayout(item.layout);
    if (!layout || layoutBytes(layout) > MAX_LAYOUT_BYTES) continue;
    const id = typeof item.id === 'string' && item.id ? item.id : `g${i + 1}`;
    seen.add(lower);
    result.push({ id, name, layout });
  }
  return result;
}

/** Preset adı geçerli ve benzersiz mi? Sorun yoksa null. */
export function presetNameError(
  presets: readonly UserPreset[],
  name: string,
  exceptId?: string | number,
): string | null {
  const basic = validatePresetName(name);
  if (basic) return basic;
  const lower = name.trim().toLocaleLowerCase('tr');
  if (presets.some((p) => p.id !== exceptId && p.name.toLocaleLowerCase('tr') === lower)) {
    return 'Bu adda bir düzen zaten var.';
  }
  return null;
}

/** Misafir preset'leri hesaba aktarıldığında gösterilecek bildirim metni (hiç aktarılan yoksa null). */
export function importSummaryMessage(added: readonly string[], skipped: readonly string[]): string | null {
  if (!added.length) return null;
  const base =
    added.length === 1
      ? `Bu tarayıcıdaki "${added[0]}" düzeni hesabınıza aktarıldı.`
      : `Bu tarayıcıdaki ${added.length} düzen hesabınıza aktarıldı.`;
  if (!skipped.length) return base;
  return `${base} Aynı adda olduğu veya sınırı aştığı için ${skipped.length} tanesi atlandı.`;
}
