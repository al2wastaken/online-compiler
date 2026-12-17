/**
 * IDE panel düzeninin tarayıcıdaki durumu. Model ve işlemler @oc/shared layout.ts'te; burada:
 *   - açık düzen, düzenleme modu (taslak + Vazgeç), sürükleme durumu,
 *   - o an gösterilemeyen paneller (AI kapalıyken AI Chat, grafik yokken Grafikler),
 *   - panel elemanlarının kaydı: her panel DOM'da bir kez oluşturulur, düzen değişince yerine taşınır
 *     (editörün geri alma geçmişi, terminal çıktısı, akan sohbet kaybolmaz).
 * Kaydetme store.ts'tedir (misafir: localStorage, üye: sunucu).
 */
import {
  defaultLayout,
  findGroup,
  hidePanel,
  movePanel,
  PANEL_IDS,
  sameLayout,
  setActive,
  setSizes,
  showPanel,
  visibleTree,
  type DropPosition,
  type DropTarget,
  type Layout,
  type NodePath,
  type PanelId,
  type VisibleNode,
} from '@oc/shared';

export interface DropPreview {
  target: DropTarget;
  position: DropPosition;
  /** Önizleme dikdörtgeni (dock kapsayıcısına göre, px). */
  rect: { left: number; top: number; width: number; height: number };
}

type ChangeKind = 'structure' | 'size' | 'visibility';

class Dock {
  layout = $state.raw<Layout>(defaultLayout());
  /** Düzenleme modu açıkken: moda girmeden önceki düzen (Vazgeç buna döner). */
  editing = $state.raw<{ before: Layout } | null>(null);
  /** Sürüklenen panel ve bırakılacak yer. */
  drag = $state<{ panel: PanelId; preview: DropPreview | null } | null>(null);
  /** Hiç kullanılamayan paneller (ör. sunucuda AI anahtarı yok). Düzenleme modunda da gizlidir. */
  unavailable = $state<PanelId[]>([]);
  /** İçeriği olmadığı için o an gösterilmeyen paneller (ör. grafik yok). Düzenleme modunda görünür. */
  empty = $state<PanelId[]>([]);
  /** Dar ekran (< 700 px): düzen ağacı yerine tek panel + altta sekme çubuğu (kaydedilen düzen korunur). */
  mobile = $state(false);
  /** Telefon görünümünde önde olan panel. */
  mobileActive = $state<PanelId>('editor');

  /** Düzen değişince çağrılır (kaydetme). */
  onChange: ((layout: Layout, kind: ChangeKind) => void) | null = null;

  readonly tree: VisibleNode | null = $derived(
    visibleTree(this.layout, this.editing ? this.unavailable : [...this.unavailable, ...this.empty]),
  );

  /** Telefon alt sekme çubuğundaki paneller (öncelik sırasıyla, kullanılamayan/boş olanlar hariç). */
  readonly mobilePanels: PanelId[] = $derived(
    (['editor', 'terminal', 'chat', 'files', 'workspaces', 'figures'] as const).filter(
      (p) => !this.unavailable.includes(p) && !this.empty.includes(p),
    ),
  );

  setMobile(value: boolean): void {
    if (this.mobile === value) return;
    this.mobile = value;
    if (value && this.editing) this.cancelEditing();
  }

  selectMobile(panel: PanelId): void {
    if (!this.unavailable.includes(panel)) this.mobileActive = panel;
  }

  /** Görünen ağaçta panelin bulunduğu grubun görünen panelleri (sekme başlıkları için). */
  groupOf(panel: PanelId): { panels: PanelId[]; active: PanelId } | null {
    const find = (node: VisibleNode | null): { panels: PanelId[]; active: PanelId } | null => {
      if (!node) return null;
      if (node.type === 'tabs') return node.panels.includes(panel) ? node : null;
      for (const child of node.children) {
        const found = find(child.node);
        if (found) return found;
      }
      return null;
    };
    return find(this.tree);
  }

  /** Panel ekranda görünüyor mu (gizli değil ve grubunda öndeki sekme). */
  isShown(panel: PanelId): boolean {
    if (this.mobile) return this.mobileActive === panel;
    return this.groupOf(panel)?.active === panel;
  }

  /** Görünüm menüsündeki işaret: düzende gizlenmemiş mi. */
  isOpen(panel: PanelId): boolean {
    return !this.layout.hidden.includes(panel);
  }

  // ------------------------------------------------------------------
  // Değişiklikler
  // ------------------------------------------------------------------

  private set(next: Layout, kind: ChangeKind): void {
    if (next === this.layout) return;
    this.layout = next;
    // Düzenleme modundaki yerleşim değişiklikleri "Kaydet" denince kaydedilir
    if (this.editing && kind === 'structure') return;
    this.onChange?.(next, kind);
  }

  /** Düzeni dışarıdan yükler (sunucu, önbellek); kaydetme tetiklenmez. Düzenleme modu kapanır. */
  replace(layout: Layout): void {
    this.editing = null;
    this.drag = null;
    this.layout = layout;
  }

  /** Hazır / kullanıcı düzenini uygular (düzenleme modundaysa taslağa). */
  apply(layout: Layout): void {
    this.set(layout, 'structure');
  }

  /** Paneli öne getirir; gizliyse gösterir. */
  reveal(panel: PanelId): void {
    if (this.mobile) {
      this.selectMobile(panel);
      return;
    }
    if (this.layout.hidden.includes(panel)) this.set(showPanel(this.layout, panel), 'visibility');
    else if (findGroup(this.layout, panel)?.node.active !== panel)
      this.set(setActive(this.layout, panel), 'visibility');
  }

  hide(panel: PanelId): void {
    this.set(hidePanel(this.layout, panel), 'visibility');
  }

  toggle(panel: PanelId): void {
    if (this.isOpen(panel)) this.hide(panel);
    else this.reveal(panel);
  }

  /** Birkaç paneli birlikte aç / kapat (Ctrl+B: Workspace'ler + Dosyalar). Biri açıksa hepsi kapanır. */
  toggleMany(panels: PanelId[]): void {
    const anyOpen = panels.some((p) => this.isOpen(p) && !this.unavailable.includes(p));
    let next = this.layout;
    for (const panel of panels) next = anyOpen ? hidePanel(next, panel) : showPanel(next, panel);
    this.set(next, 'visibility');
  }

  resize(path: NodePath, sizes: Record<number, number>, save: boolean): void {
    const next = setSizes(this.layout, path, sizes);
    if (save) this.set(next, 'size');
    else this.layout = next;
  }

  move(panel: PanelId, target: DropTarget, position: DropPosition): void {
    this.set(movePanel(this.layout, panel, target, position), 'structure');
  }

  // ------------------------------------------------------------------
  // Düzenleme modu
  // ------------------------------------------------------------------

  startEditing(): void {
    if (this.mobile) return;
    if (!this.editing) this.editing = { before: this.layout };
  }

  /** Değişiklikleri kaydeder ve moddan çıkar. */
  finishEditing(): void {
    const editing = this.editing;
    if (!editing) return;
    this.editing = null;
    this.drag = null;
    if (!sameLayout(editing.before, this.layout)) this.onChange?.(this.layout, 'structure');
  }

  cancelEditing(): void {
    const editing = this.editing;
    if (!editing) return;
    this.editing = null;
    this.drag = null;
    this.layout = editing.before;
  }

  get dirty(): boolean {
    return !!this.editing && !sameLayout(this.editing.before, this.layout);
  }

  // ------------------------------------------------------------------
  // Panel elemanları
  // ------------------------------------------------------------------

  private elements = new Map<PanelId, HTMLElement>();
  /** Panelin şu anki yuvası (panel elemanı yuvadan sonra kaydedilirse oraya taşınsın diye). */
  private slots = new Map<PanelId, HTMLElement>();
  private pool: HTMLElement | null = null;

  setPool(node: HTMLElement | null): void {
    this.pool = node;
  }

  register(panel: PanelId, node: HTMLElement): void {
    this.elements.set(panel, node);
    const slot = this.slots.get(panel);
    if (slot?.isConnected) slot.appendChild(node);
  }

  unregister(panel: PanelId, node: HTMLElement): void {
    if (this.elements.get(panel) === node) this.elements.delete(panel);
  }

  /** Paneli yuvasına taşır. */
  mount(panel: PanelId, slot: HTMLElement): void {
    this.slots.set(panel, slot);
    const element = this.elements.get(panel);
    if (element && element.parentElement !== slot) slot.appendChild(element);
  }

  /** Yuva kalkıyorsa panel havuza döner (hâlâ o yuvadaysa; başka yuvaya taşındıysa dokunulmaz). */
  unmount(panel: PanelId, slot: HTMLElement): void {
    if (this.slots.get(panel) === slot) this.slots.delete(panel);
    const element = this.elements.get(panel);
    if (element && element.parentElement === slot && this.pool) this.pool.appendChild(element);
  }
}

export const dock = new Dock();

export const ALL_PANELS = PANEL_IDS;
