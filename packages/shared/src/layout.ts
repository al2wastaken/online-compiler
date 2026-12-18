/**
 * IDE panel düzeni. Sunucu (kayıt doğrulaması) ve tarayıcı (çizim, düzenleme) aynı modeli kullanır.
 *
 * Düzen bir ağaçtır: "split" düğümü çocuklarını yan yana (row) veya alt alta (column) dizer, "tabs" düğümü bir veya
 * daha çok paneli sekme olarak üst üste tutar. Her panel ağaçta tam bir kez bulunur; gizlenen panel de ağaçta kalır
 * (hidden listesinde işaretlenir), böylece tekrar açılınca eski yerine döner. Editör gizlenemez.
 *
 * Bütün işlemler saf fonksiyonlardır: verilen düzeni değiştirmez, yenisini döndürür.
 */

export const PANEL_IDS = ['workspaces', 'files', 'editor', 'terminal', 'chat', 'figures'] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const PANEL_LABELS: Record<PanelId, string> = {
  workspaces: "Çalışma ortamları",
  files: 'Dosyalar',
  editor: 'Editör',
  terminal: 'Terminal',
  chat: 'AI Chat',
  figures: 'Grafikler',
};

/** Dar ekrandaki alt sekme çubuğu için kısa adlar (yoksa PANEL_LABELS kullanılır). */
export const PANEL_SHORT_LABELS: Partial<Record<PanelId, string>> = {
  workspaces: 'Ortamlar',
};

export type SplitDirection = 'row' | 'column';

export interface SplitNode {
  type: 'split';
  direction: SplitDirection;
  /** Çocukların oransal boyları (toplam 100). */
  sizes: number[];
  children: LayoutNode[];
}

export interface TabsNode {
  type: 'tabs';
  panels: PanelId[];
  active: PanelId;
}

export type LayoutNode = SplitNode | TabsNode;

export const ZOOM_TARGETS = ['editor', 'terminal', 'chat'] as const;
export type ZoomTarget = (typeof ZOOM_TARGETS)[number];
export const ZOOM_SCALES = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2, 2.4];

export interface Layout {
  version: 1;
  root: LayoutNode;
  /** Gizli paneller (ağaçtaki yerlerini korurlar). */
  hidden: PanelId[];
  /** Panel bazlı yazı boyutu; yoksa 1. */
  zoom?: Partial<Record<ZoomTarget, number>>;
}

/** Bırakma yeri: hedef grubun kenarı (böler) veya ortası (sekme olarak ekler). */
export type DropPosition = 'left' | 'right' | 'top' | 'bottom' | 'center';

/** Ağaçta bir düğümün yolu: kökten itibaren çocuk sıraları. */
export type NodePath = number[];

export const MAX_LAYOUT_BYTES = 8 * 1024;
export const MAX_LAYOUT_PRESETS = 10;
export const MAX_PRESET_NAME_LENGTH = 40;
const MAX_DEPTH = 6;
const MAX_CHILDREN = 8;
const MIN_SIZE = 3;

export function isPanelId(value: unknown): value is PanelId {
  return typeof value === 'string' && (PANEL_IDS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Hazır düzenler
// ---------------------------------------------------------------------------

const tabs = (...panels: PanelId[]): TabsNode => ({ type: 'tabs', panels, active: panels[0]! });
const row = (sizes: number[], ...children: LayoutNode[]): SplitNode => ({
  type: 'split',
  direction: 'row',
  sizes,
  children,
});
const column = (sizes: number[], ...children: LayoutNode[]): SplitNode => ({
  type: 'split',
  direction: 'column',
  sizes,
  children,
});
const layout = (root: LayoutNode, hidden: PanelId[] = []): Layout => ({ version: 1, root, hidden });
const sidebar = () => column([45, 55], tabs('workspaces'), tabs('files'));

export const LAYOUT_PRESETS = {
  'terminal-right': {
    name: 'Terminal sağda',
    layout: layout(
      row([17, 48, 35], sidebar(), tabs('editor'), column([55, 45], tabs('terminal', 'chat'), tabs('figures'))),
    ),
  },
  vscode: {
    name: 'VS Code tarzı (terminal altta)',
    layout: layout(
      row([17, 58, 25], sidebar(), column([65, 35], tabs('editor'), tabs('terminal', 'chat')), tabs('figures')),
    ),
  },
  'terminal-left': {
    name: 'Terminal solda',
    layout: layout(
      row([35, 48, 17], column([55, 45], tabs('terminal', 'chat'), tabs('figures')), tabs('editor'), sidebar()),
    ),
  },
  focus: {
    name: 'Odak (editör ve terminal)',
    layout: layout(row([60, 40], tabs('editor', 'workspaces', 'files'), tabs('terminal', 'chat', 'figures'))),
  },
} as const satisfies Record<string, { name: string; layout: Layout }>;

export type LayoutPresetId = keyof typeof LAYOUT_PRESETS;
export const DEFAULT_PRESET: LayoutPresetId = 'terminal-right';

export function isLayoutPresetId(value: unknown): value is LayoutPresetId {
  return typeof value === 'string' && Object.hasOwn(LAYOUT_PRESETS, value);
}

export function defaultLayout(): Layout {
  return presetLayout(DEFAULT_PRESET);
}

export function presetLayout(id: LayoutPresetId): Layout {
  return JSON.parse(JSON.stringify(LAYOUT_PRESETS[id].layout)) as Layout;
}

// ---------------------------------------------------------------------------
// Doğrulama ve onarım
// ---------------------------------------------------------------------------

/**
 * Dışarıdan gelen (sunucu, localStorage) değeri düzene çevirir. Yapı tamamen bozuksa null; küçük sorunlar
 * (bilinmeyen / tekrarlanan panel, boş grup, eksik boy) onarılır. Editör yoksa düzen geçersizdir.
 */
export function parseLayout(value: unknown): Layout | null {
  if (!isObject(value) || value.version !== 1) return null;
  const seen = new Set<PanelId>();
  const root = parseNode(value.root, 1, seen);
  if (!root || !seen.has('editor')) return null;

  const hidden: PanelId[] = [];
  if (Array.isArray(value.hidden)) {
    for (const id of value.hidden)
      if (isPanelId(id) && id !== 'editor' && seen.has(id) && !hidden.includes(id)) hidden.push(id);
  }

  let result: Layout = { version: 1, root, hidden };
  // Eksik paneller (ör. sonradan eklenen yeni bir panel) varsayılan komşusunun grubuna eklenir
  for (const id of PANEL_IDS) if (!seen.has(id)) result = insertMissing(result, id);

  const zoom = parseZoom(value.zoom);
  if (zoom) result.zoom = zoom;
  return normalize(result);
}

function parseNode(value: unknown, depth: number, seen: Set<PanelId>): LayoutNode | null {
  if (!isObject(value) || depth > MAX_DEPTH) return null;
  if (value.type === 'tabs') {
    if (!Array.isArray(value.panels)) return null;
    const panels: PanelId[] = [];
    for (const id of value.panels.slice(0, PANEL_IDS.length)) {
      if (isPanelId(id) && !seen.has(id)) {
        seen.add(id);
        panels.push(id);
      }
    }
    if (!panels.length) return null;
    const active = isPanelId(value.active) && panels.includes(value.active) ? value.active : panels[0]!;
    return { type: 'tabs', panels, active };
  }
  if (value.type === 'split') {
    if (value.direction !== 'row' && value.direction !== 'column') return null;
    if (!Array.isArray(value.children) || value.children.length > MAX_CHILDREN) return null;
    const rawSizes = Array.isArray(value.sizes) ? value.sizes : [];
    const children: LayoutNode[] = [];
    const sizes: number[] = [];
    value.children.forEach((child, index) => {
      const node = parseNode(child, depth + 1, seen);
      if (!node) return;
      children.push(node);
      const size = rawSizes[index];
      sizes.push(typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 0);
    });
    if (!children.length) return null;
    // Boyu olmayan çocuk diğerlerinin ortalamasını alır
    const known = sizes.filter((s) => s > 0);
    const fallback = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
    return { type: 'split', direction: value.direction, sizes: sizes.map((s) => s || fallback), children };
  }
  return null;
}

function parseZoom(value: unknown): Layout['zoom'] | null {
  if (!isObject(value)) return null;
  const zoom: Partial<Record<ZoomTarget, number>> = {};
  for (const target of ZOOM_TARGETS) {
    const scale = value[target];
    if (typeof scale === 'number' && ZOOM_SCALES.includes(scale) && scale !== 1) zoom[target] = scale;
  }
  return Object.keys(zoom).length ? zoom : null;
}

/** Eksik paneli en uygun komşusunun grubuna ekler (yoksa editörün grubuna). */
const NEIGHBORS: Record<PanelId, PanelId[]> = {
  workspaces: ['files', 'editor'],
  files: ['workspaces', 'editor'],
  editor: [],
  terminal: ['chat', 'figures', 'editor'],
  chat: ['terminal', 'figures', 'editor'],
  figures: ['terminal', 'chat', 'editor'],
};

function insertMissing(layout: Layout, id: PanelId): Layout {
  const next = clone(layout);
  for (const neighbor of NEIGHBORS[id]) {
    const group = findGroup(next, neighbor);
    if (group) {
      group.node.panels.push(id);
      return next;
    }
  }
  return next;
}

/**
 * Ağacı sadeleştirir: boş gruplar kalkar, tek çocuklu bölme çocuğuyla yer değiştirir, aynı yönde iç içe bölmeler
 * düzleşir, boylar toplamı 100 olacak şekilde ölçeklenir (çok küçük boylar alt sınıra çekilir).
 */
export function normalize(layout: Layout): Layout {
  const root = normalizeNode(layout.root);
  if (!root) return defaultLayout();
  const panels = new Set(allPanels(root));
  const result: Layout = { version: 1, root, hidden: layout.hidden.filter((id) => id !== 'editor' && panels.has(id)) };
  if (layout.zoom && Object.keys(layout.zoom).length) result.zoom = { ...layout.zoom };
  return result;
}

function normalizeNode(node: LayoutNode): LayoutNode | null {
  if (node.type === 'tabs') {
    if (!node.panels.length) return null;
    return {
      type: 'tabs',
      panels: [...node.panels],
      active: node.panels.includes(node.active) ? node.active : node.panels[0]!,
    };
  }
  const children: LayoutNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, index) => {
    const normalized = normalizeNode(child);
    if (!normalized) return;
    const size = node.sizes[index] ?? 1;
    // Aynı yöndeki iç bölme dışarıdakine katılır; boyu kendi çocuklarına oranla dağıtılır
    if (normalized.type === 'split' && normalized.direction === node.direction) {
      const total = sum(normalized.sizes);
      normalized.children.forEach((grandChild, i) => {
        children.push(grandChild);
        sizes.push((size * normalized.sizes[i]!) / total);
      });
    } else {
      children.push(normalized);
      sizes.push(size);
    }
  });
  if (!children.length) return null;
  if (children.length === 1) return children[0]!;
  return { type: 'split', direction: node.direction, sizes: scaleSizes(sizes), children };
}

/** Boyları toplamı 100 olacak şekilde ölçekler (iki ondalık). Zaten uygunsa dokunmaz: tekrar uygulamak sonucu değiştirmez. */
function scaleSizes(sizes: number[]): number[] {
  const round = (n: number) => Math.round(n * 100) / 100;
  if (sizes.every((s) => s >= MIN_SIZE && round(s) === s) && Math.abs(sum(sizes) - 100) < 0.005) return [...sizes];
  const total = sum(sizes) || 1;
  const clamped = sizes.map((s) => Math.max(MIN_SIZE, (s / total) * 100));
  const clampedTotal = sum(clamped);
  const scaled = clamped.map((s) => round((s / clampedTotal) * 100));
  // Yuvarlama artığı en büyük boya eklenir; toplam tam 100 olur
  const largest = scaled.indexOf(Math.max(...scaled));
  scaled[largest] = round(scaled[largest]! + 100 - sum(scaled));
  return scaled;
}

// ---------------------------------------------------------------------------
// Sorgular
// ---------------------------------------------------------------------------

export function allPanels(node: LayoutNode): PanelId[] {
  return node.type === 'tabs' ? [...node.panels] : node.children.flatMap(allPanels);
}

export function nodeAt(layout: Layout, path: NodePath): LayoutNode | null {
  let node: LayoutNode = layout.root;
  for (const index of path) {
    if (node.type !== 'split') return null;
    const child = node.children[index];
    if (!child) return null;
    node = child;
  }
  return node;
}

/** Panelin bulunduğu sekme grubu ve yolu. */
export function findGroup(layout: Layout, panel: PanelId): { node: TabsNode; path: NodePath } | null {
  function walk(node: LayoutNode, path: NodePath): { node: TabsNode; path: NodePath } | null {
    if (node.type === 'tabs') return node.panels.includes(panel) ? { node, path } : null;
    for (let i = 0; i < node.children.length; i++) {
      const found = walk(node.children[i]!, [...path, i]);
      if (found) return found;
    }
    return null;
  }
  return walk(layout.root, []);
}

export function isHidden(layout: Layout, panel: PanelId): boolean {
  return layout.hidden.includes(panel);
}

/**
 * Görünen ağaç: gizli paneller (ve hiç görünen paneli kalmayan dallar) çıkarılmış hâli. Her düğüm asıl ağaçtaki
 * yolunu, bölmelerin çocukları da asıl sıralarını taşır; boyut değişikliği bu bilgiyle asıl ağaca yazılır.
 * extraHidden: düzende açık olsa da o an gösterilmeyecek paneller (ör. henüz grafik yokken Grafikler).
 */
export type VisibleNode =
  | {
      type: 'split';
      direction: SplitDirection;
      path: NodePath;
      children: { node: VisibleNode; index: number; size: number }[];
    }
  | { type: 'tabs'; path: NodePath; panels: PanelId[]; active: PanelId };

export function visibleTree(layout: Layout, extraHidden: readonly PanelId[] = []): VisibleNode | null {
  const hidden = new Set<PanelId>([...layout.hidden, ...extraHidden]);
  hidden.delete('editor');
  function walk(node: LayoutNode, path: NodePath): VisibleNode | null {
    if (node.type === 'tabs') {
      const panels = node.panels.filter((p) => !hidden.has(p));
      if (!panels.length) return null;
      return { type: 'tabs', path, panels, active: panels.includes(node.active) ? node.active : panels[0]! };
    }
    const children: { node: VisibleNode; index: number; size: number }[] = [];
    node.children.forEach((child, index) => {
      const visible = walk(child, [...path, index]);
      if (visible) children.push({ node: visible, index, size: node.sizes[index] ?? 1 });
    });
    if (!children.length) return null;
    if (children.length === 1) return children[0]!.node;
    return { type: 'split', direction: node.direction, path, children };
  }
  return walk(layout.root, []);
}

// ---------------------------------------------------------------------------
// İşlemler
// ---------------------------------------------------------------------------

export function setActive(layout: Layout, panel: PanelId): Layout {
  const next = clone(layout);
  const group = findGroup(next, panel);
  if (group) group.node.active = panel;
  return next;
}

export function hidePanel(layout: Layout, panel: PanelId): Layout {
  if (panel === 'editor' || layout.hidden.includes(panel)) return layout;
  return { ...clone(layout), hidden: [...layout.hidden, panel] };
}

/** Paneli gösterir ve grubunda öne getirir. */
export function showPanel(layout: Layout, panel: PanelId): Layout {
  const next = setActive(layout, panel);
  next.hidden = next.hidden.filter((id) => id !== panel);
  return next;
}

/** Bir bölmenin çocuk boylarını değiştirir (asıl sıralarla: index → boy). */
export function setSizes(layout: Layout, path: NodePath, sizes: Record<number, number>): Layout {
  const next = clone(layout);
  const node = nodeAt(next, path);
  if (!node || node.type !== 'split') return layout;
  for (const [index, size] of Object.entries(sizes)) {
    const i = Number(index);
    if (i >= 0 && i < node.sizes.length && Number.isFinite(size) && size > 0) node.sizes[i] = size;
  }
  node.sizes = scaleSizes(node.sizes);
  return next;
}

export type DropTarget = { panel: PanelId } | { root: true };

/**
 * Paneli hedefe taşır. Hedef bir panelse o panelin grubunun kenarına (yeni bölme) veya ortasına (sekme) bırakılır;
 * hedef kökse düzenin bütün bir kenarına yerleşir. Taşınan panel görünür ve grubunda etkin olur.
 */
export function movePanel(layout: Layout, panel: PanelId, target: DropTarget, position: DropPosition): Layout {
  if ('panel' in target && target.panel === panel && position === 'center') return layout;
  const sourceGroup = findGroup(layout, panel);
  if (!sourceGroup) return layout;
  // Tek panelli grup kendi kenarına bırakılıyorsa değişiklik yok
  if ('panel' in target && sourceGroup.node.panels.length === 1 && sourceGroup.node.panels.includes(target.panel))
    return layout;

  // 1) Paneli bulunduğu yerden çıkar
  const next = clone(layout);
  const from = findGroup(next, panel)!;
  from.node.panels = from.node.panels.filter((p) => p !== panel);
  if (from.node.active === panel) from.node.active = from.node.panels[0] ?? panel;
  const root = normalizeNode(next.root);
  if (!root) return layout; // editör hiçbir zaman taşınıp kaybolmaz; yine de güvenli
  next.root = root;
  next.hidden = next.hidden.filter((id) => id !== panel);

  const created: TabsNode = { type: 'tabs', panels: [panel], active: panel };

  // 2) Hedefe ekle
  if ('root' in target) {
    if (position === 'center') return layout;
    const direction: SplitDirection = position === 'left' || position === 'right' ? 'row' : 'column';
    const before = position === 'left' || position === 'top';
    const share = 25;
    if (root.type === 'split' && root.direction === direction) {
      const rest = root.sizes.map((s) => (s * (100 - share)) / 100);
      root.children = before ? [created, ...root.children] : [...root.children, created];
      root.sizes = before ? [share, ...rest] : [...rest, share];
    } else {
      next.root = {
        type: 'split',
        direction,
        sizes: before ? [share, 100 - share] : [100 - share, share],
        children: before ? [created, root] : [root, created],
      };
    }
    return normalize(next);
  }

  const group = findGroup(next, target.panel);
  if (!group) return layout;
  if (position === 'center') {
    group.node.panels.push(panel);
    group.node.active = panel;
    return normalize(next);
  }
  const direction: SplitDirection = position === 'left' || position === 'right' ? 'row' : 'column';
  const before = position === 'left' || position === 'top';
  const parentPath = group.path.slice(0, -1);
  const parent = group.path.length ? (nodeAt(next, parentPath) as SplitNode) : null;
  const index = group.path[group.path.length - 1] ?? 0;

  if (parent && parent.direction === direction) {
    // Aynı yöndeki bölmeye kardeş olarak eklenir; hedefin boyu ikiye bölünür
    const half = parent.sizes[index]! / 2;
    parent.sizes[index] = half;
    parent.children.splice(before ? index : index + 1, 0, created);
    parent.sizes.splice(before ? index : index + 1, 0, half);
  } else {
    const split: SplitNode = {
      type: 'split',
      direction,
      sizes: [50, 50],
      children: before ? [created, group.node] : [group.node, created],
    };
    if (parent) parent.children[index] = split;
    else next.root = split;
  }
  return normalize(next);
}

/** Düzende en az bir yeri değişmiş mi (kaydetme düğmesi için). */
export function sameLayout(a: Layout, b: Layout): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

// ---------------------------------------------------------------------------
// Kullanıcı düzenleri (preset)
// ---------------------------------------------------------------------------

export function validatePresetName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Bir ad yazın.';
  if (trimmed.length > MAX_PRESET_NAME_LENGTH) return `Ad en fazla ${MAX_PRESET_NAME_LENGTH} karakter olabilir.`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return 'Ad kontrol karakteri içeremez.';
  return null;
}

/** JSON'un UTF-8 bayt boyu (sunucudaki sınır için). */
export function layoutBytes(layout: Layout): number {
  return new TextEncoder().encode(JSON.stringify(layout)).length;
}

// ---------------------------------------------------------------------------

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Derin kopya. JSON ile: tarayıcıdaki reaktif (Proxy) nesneler de kopyalanabilsin (structuredClone kopyalayamaz). */
function clone(layout: Layout): Layout {
  return JSON.parse(JSON.stringify(layout)) as Layout;
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
