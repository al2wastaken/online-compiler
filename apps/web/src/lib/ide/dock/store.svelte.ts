/**
 * Düzenin ve kullanıcı preset'lerinin kaydedilmesi ve sunucuyla eşlenmesi.
 *   - Tarayıcıda her zaman localStorage'da (oc-layout) tutulur: sayfa açılırken titreme olmaz.
 *   - Giriş yapan kullanıcının düzeni ve kendi düzenleri (en fazla 10) hesabına (/api/layout) kaydedilir.
 *     Giriş yapınca hesaptaki düzen tarayıcıdakinin üzerine yazılır; misafirken oluşturulan preset'ler hesaba aktarılır.
 */
import {
  defaultLayout,
  layoutBytes,
  MAX_LAYOUT_BYTES,
  MAX_LAYOUT_PRESETS,
  parseLayout,
  type Layout,
} from '@oc/shared';
import { api, errorText } from '../../api.ts';
import type { SessionUser } from '../../session.svelte.ts';
import { askConfirm, askName, notify, storage } from '../ui.svelte.ts';
import { dock } from './dock.svelte.ts';
import {
  importSummaryMessage,
  migrateOldLayout,
  parseLocalPresets,
  presetNameError,
  type UserPreset,
} from './store-helpers.ts';

const LAYOUT_KEY = 'oc-layout';
const PRESETS_KEY = 'oc-layout-presets';
const SAVE_DELAY = 900;

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let cloudReady = false;
let currentUser: SessionUser | null = null;
let guestCounter = 0;

function cloneLayout(layout: Layout): Layout {
  return JSON.parse(JSON.stringify(layout)) as Layout;
}

function newGuestPresetId(): string {
  guestCounter += 1;
  return 'lp' + Date.now().toString(36) + guestCounter;
}

/** Kayıtlı yerel düzeni yükler; yoksa eski ayarlardan (workspace paneli gizli mi) varsayılanı türetir. */
export function loadLocalLayout(): Layout {
  try {
    const stored = parseLayout(JSON.parse(storage.get(LAYOUT_KEY) ?? 'null'));
    if (stored) return stored;
  } catch {
    /* bozuk kayıt: varsayılana dön */
  }
  return migrateOldLayout(
    (k) => storage.get(k),
    (k) => storage.remove(k),
  );
}

function saveLocal(layout: Layout): void {
  storage.set(LAYOUT_KEY, JSON.stringify(layout));
}

function loadLocalPresets(): UserPreset[] {
  return parseLocalPresets(storage.get(PRESETS_KEY));
}

function saveLocalPresets(presets: readonly UserPreset[]): void {
  storage.set(PRESETS_KEY, JSON.stringify(presets));
}

async function saveCloud(layout: Layout, keepalive = false): Promise<void> {
  if (!currentUser || !cloudReady) return;
  await api.put('/api/layout', { layout }, keepalive);
}

function persist(layout: Layout, immediate: boolean): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (immediate) {
    saveLocal(layout);
    void saveCloud(layout).catch((error) => {
      notify('Düzen buluta kaydedilemedi: ' + errorText(error), 'error');
    });
    return;
  }
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    saveLocal(layout);
    void saveCloud(layout).catch(() => {
      /* otomatik kayıtta sessiz geç; kullanıcı tekrar değiştirince denenir */
    });
  }, SAVE_DELAY);
}

interface RemoteLayoutResponse {
  layout: unknown;
  presets: { id: number; name: string; layout: unknown }[];
}

interface RemoteImportResponse {
  added: string[];
  skipped: string[];
  presets: { id: number; name: string; layout: unknown }[];
}

function parseRemotePresets(items: readonly { id: number; name: string; layout: unknown }[]): UserPreset[] {
  const result: UserPreset[] = [];
  for (const item of items) {
    const layout = parseLayout(item.layout);
    if (layout) result.push({ id: item.id, name: item.name, layout });
  }
  return result;
}

class LayoutStore {
  presets = $state<UserPreset[]>([]);
  manageOpen = $state(false);

  /** Oturum bilgisi gelince çağrılır: misafirde yerel preset'leri yükler, üyede sunucuyla eşler. */
  async sync(user: SessionUser | null): Promise<void> {
    currentUser = user;
    cloudReady = false;
    if (!user) {
      this.presets = loadLocalPresets();
      return;
    }
    let remote: RemoteLayoutResponse;
    try {
      remote = await api.get<RemoteLayoutResponse>('/api/layout');
    } catch {
      // Sunucuya ulaşılamadıysa bulut kaydı açılmaz, tarayıcıdaki düzen korunur
      return;
    }
    const remoteLayout = remote.layout ? parseLayout(remote.layout) : null;
    if (remoteLayout) {
      dock.replace(remoteLayout);
      saveLocal(remoteLayout);
    }
    cloudReady = true;
    const guestPresets = loadLocalPresets();
    if (guestPresets.length) {
      try {
        const imported = await api.post<RemoteImportResponse>('/api/layout/presets/import', {
          presets: guestPresets.map((p) => ({ name: p.name, layout: p.layout })),
        });
        this.presets = parseRemotePresets(imported.presets);
        storage.remove(PRESETS_KEY);
        const msg = importSummaryMessage(imported.added, imported.skipped);
        if (msg) notify(msg, 'success');
        return;
      } catch {
        /* aktarım başarısızsa sunucudaki mevcut listeyi göster, yerel preset'leri silme */
      }
    }
    this.presets = parseRemotePresets(remote.presets);
  }

  /** Mevcut düzeni yeni bir kullanıcı preset'i olarak kaydeder. */
  async saveAsPreset(): Promise<boolean> {
    if (this.presets.length >= MAX_LAYOUT_PRESETS) {
      notify(`En fazla ${MAX_LAYOUT_PRESETS} düzen kaydedebilirsiniz. Önce birini silin.`, 'error');
      return false;
    }
    const answer = await askName({
      title: 'Mevcut düzeni kaydet',
      label: 'Düzen adı',
      placeholder: 'Örn. Veri analizi',
      hint: `En fazla ${MAX_LAYOUT_PRESETS} düzen kaydedebilirsiniz.`,
      confirmText: 'Kaydet',
      validate: (name) => presetNameError(this.presets, name),
    });
    if (!answer) return false;
    const layout = cloneLayout(dock.layout);
    if (layoutBytes(layout) > MAX_LAYOUT_BYTES) {
      notify('Düzen çok büyük olduğu için kaydedilemedi.', 'error');
      return false;
    }
    if (currentUser && cloudReady) {
      try {
        const res = await api.post<{ preset: { id: number; name: string; layout: unknown } }>('/api/layout/presets', {
          name: answer.name,
          layout,
        });
        const parsed = parseLayout(res.preset.layout) ?? layout;
        this.presets = [...this.presets, { id: res.preset.id, name: res.preset.name, layout: parsed }].sort((a, b) =>
          a.name.localeCompare(b.name, 'tr'),
        );
      } catch (error) {
        notify('Düzen kaydedilemedi: ' + errorText(error), 'error');
        return false;
      }
    } else {
      this.presets = [...this.presets, { id: newGuestPresetId(), name: answer.name, layout }].sort((a, b) =>
        a.name.localeCompare(b.name, 'tr'),
      );
      saveLocalPresets(this.presets);
    }
    notify(`"${answer.name}" düzeni kaydedildi.`, 'success');
    return true;
  }

  applyPreset(preset: UserPreset): void {
    dock.apply(cloneLayout(preset.layout));
  }

  async renamePreset(preset: UserPreset): Promise<void> {
    const answer = await askName({
      title: 'Düzeni yeniden adlandır',
      label: 'Düzen adı',
      value: preset.name,
      confirmText: 'Kaydet',
      validate: (name) => presetNameError(this.presets, name, preset.id),
    });
    if (!answer || answer.name === preset.name) return;
    if (currentUser && cloudReady && typeof preset.id === 'number') {
      try {
        await api.put(`/api/layout/presets/${preset.id}`, { name: answer.name });
      } catch (error) {
        notify('Düzen adı değiştirilemedi: ' + errorText(error), 'error');
        return;
      }
    }
    this.presets = this.presets
      .map((p) => (p.id === preset.id ? { ...p, name: answer.name } : p))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    if (!currentUser) saveLocalPresets(this.presets);
  }

  async overwritePreset(preset: UserPreset): Promise<void> {
    const layout = cloneLayout(dock.layout);
    if (layoutBytes(layout) > MAX_LAYOUT_BYTES) {
      notify('Düzen çok büyük olduğu için kaydedilemedi.', 'error');
      return;
    }
    if (currentUser && cloudReady && typeof preset.id === 'number') {
      try {
        await api.put(`/api/layout/presets/${preset.id}`, { layout });
      } catch (error) {
        notify('Düzen güncellenemedi: ' + errorText(error), 'error');
        return;
      }
    }
    this.presets = this.presets.map((p) => (p.id === preset.id ? { ...p, layout } : p));
    if (!currentUser) saveLocalPresets(this.presets);
    notify(`"${preset.name}" mevcut düzenle güncellendi.`, 'success');
  }

  async deletePreset(preset: UserPreset): Promise<void> {
    const ok = await askConfirm({
      title: 'Düzen silinsin mi?',
      message: `"${preset.name}" düzeni silinecek.`,
      confirmText: 'Sil',
      danger: true,
    });
    if (!ok) return;
    if (currentUser && cloudReady && typeof preset.id === 'number') {
      try {
        await api.delete(`/api/layout/presets/${preset.id}`);
      } catch (error) {
        notify('Düzen silinemedi: ' + errorText(error), 'error');
        return;
      }
    }
    this.presets = this.presets.filter((p) => p.id !== preset.id);
    if (!currentUser) saveLocalPresets(this.presets);
  }
}

export const layoutStore = new LayoutStore();

/** Düzen deposunu başlatır: yerel düzeni ve yerel preset'leri yükler, değişiklikleri kaydeder. */
export function startLayoutStore(): void {
  dock.replace(loadLocalLayout());
  layoutStore.presets = loadLocalPresets();
  dock.onChange = (layout, kind) => {
    persist(layout, kind === 'structure');
  };
}

/** Düzeni hemen kaydeder (Görünüm → Düzeni kaydet). */
export async function saveLayoutNow(): Promise<void> {
  if (dock.editing) {
    dock.finishEditing();
    notify('Düzen kaydedildi.', 'success');
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const layout = dock.layout;
  saveLocal(layout);
  if (currentUser && cloudReady) {
    try {
      await saveCloud(layout);
    } catch (error) {
      notify('Düzen buluta kaydedilemedi: ' + errorText(error), 'error');
      return;
    }
  }
  notify('Düzen kaydedildi.', 'success');
}

/** Bekleyen kaydı hemen yazar (sayfadan ayrılırken). */
export function flushLayout(): void {
  if (saveTimer === undefined) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  saveLocal(dock.layout);
  if (currentUser && cloudReady) {
    void saveCloud(dock.layout, true).catch(() => {});
  }
}

/** Düzeni varsayılana sıfırlar (üyeyse sunucudaki kaydı da temizler). */
export function resetLayout(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const layout = defaultLayout();
  dock.replace(layout);
  saveLocal(layout);
  if (currentUser && cloudReady) {
    api.delete('/api/layout').catch((error) => {
      notify('Düzen sıfırlanamadı: ' + errorText(error), 'error');
    });
  }
  notify('Düzen varsayılana sıfırlandı.', 'info');
}
