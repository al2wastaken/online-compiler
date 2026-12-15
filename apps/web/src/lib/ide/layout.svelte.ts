// Çalışma alanı düzeni: sürüklenebilir ayırıcılar, workspace panelinin yeri ve panel bazlı yakınlaştırma.
//
//   kenar çubuğu | editör+terminal   (--split-s)
//   editör | terminal                (--split-x)
//   terminal / grafik paneli         (--split-y)
//
// Ayırıcı, kapsayıcı elemana bir CSS değişkeni yazar (ör. --split-x: 58%). site.css bu değeri ilk panelin
// genişliği / yüksekliği olarak kullanır; ikinci panel kalan alanı doldurur. Oranlar localStorage'da saklanır.
import { storage } from './ui.svelte.ts';

const STEP = 2; // klavyeyle her ok tuşunda değişecek yüzde
const refreshers = new Set<() => void>();

/** Panellerin yeri değişti (workspace paneli gizlendi / taşındı, grafik paneli açıldı): sınırları yeniden uygula. */
export function refreshSplitters(): void {
  for (const refresh of refreshers) refresh();
}

export interface SplitterOptions {
  container: () => HTMLElement | null;
  axis: 'x' | 'y';
  variable: string;
  defaultPercent: number;
  /** İlk panelin en küçük boyu (px). */
  min: number;
  /** İkinci panelin en küçük boyu (px); verilmezse min. */
  minAfter?: number;
}

/** Svelte eylemi: <div class="splitter" use:splitter={...}>. */
export function splitter(node: HTMLElement, options: SplitterOptions) {
  const { axis, variable, defaultPercent, min } = options;
  const minAfter = options.minAfter ?? min;
  const storageKey = 'oc' + variable;
  let percent = defaultPercent;
  let dragging = false;
  node.setAttribute('aria-valuemin', '0');
  node.setAttribute('aria-valuemax', '100');

  /** Kapsayıcının iç (padding hariç) başlangıç noktası ve boyu. */
  function metrics() {
    const container = options.container()!;
    const rect = container.getBoundingClientRect();
    const style = getComputedStyle(container);
    if (axis === 'x') {
      const left = parseFloat(style.paddingLeft);
      const right = parseFloat(style.paddingRight);
      return { start: rect.left + left, size: rect.width - left - right, bar: node.offsetWidth };
    }
    const top = parseFloat(style.paddingTop);
    const bottom = parseFloat(style.paddingBottom);
    return { start: rect.top + top, size: rect.height - top - bottom, bar: node.offsetHeight };
  }

  /** Paneller en küçük boylarının altına inmeyecek şekilde sınırla. */
  function clamp(value: number): number {
    const m = metrics();
    if (m.size <= 0 || m.bar <= 0) return value; // panel gizliyken ölçü yok, olduğu gibi bırak
    const low = (min / m.size) * 100;
    const high = 100 - ((minAfter + m.bar) / m.size) * 100;
    if (high < low) return (low + high) / 2;
    return Math.min(high, Math.max(low, value));
  }

  function apply(value: number, save: boolean): void {
    const container = options.container();
    if (!container) return;
    percent = clamp(value);
    container.style.setProperty(variable, percent.toFixed(2) + '%');
    node.setAttribute('aria-valuenow', String(Math.round(percent)));
    if (save) storage.set(storageKey, String(percent));
  }

  function refreshOthers(): void {
    for (const refresh of refreshers) if (refresh !== refresh_) refresh();
  }

  const saved = parseFloat(storage.get(storageKey) ?? '');
  apply(Number.isNaN(saved) ? defaultPercent : saved, false);

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    node.setPointerCapture(e.pointerId);
    document.body.classList.add('is-resizing', 'is-resizing-' + axis);
  }
  function onPointerMove(e: PointerEvent) {
    if (!dragging) return;
    const m = metrics();
    const position = (axis === 'x' ? e.clientX : e.clientY) - m.start - m.bar / 2;
    apply((position / m.size) * 100, false);
    refreshOthers();
  }
  function endDrag() {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('is-resizing', 'is-resizing-' + axis);
    apply(percent, true);
  }
  // Çift tıklama varsayılan orana döndürür
  function onDoubleClick() {
    apply(defaultPercent, true);
    refreshOthers();
  }
  // Klavye: ok tuşları boyutu değiştirir, Home / End uçlara götürür, Enter varsayılana döndürür
  function onKeyDown(e: KeyboardEvent) {
    const less = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
    const more = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
    if (e.key === less) apply(percent - STEP, true);
    else if (e.key === more) apply(percent + STEP, true);
    else if (e.key === 'Home') apply(0, true);
    else if (e.key === 'End') apply(100, true);
    else if (e.key === 'Enter') apply(defaultPercent, true);
    else return;
    e.preventDefault();
    refreshOthers();
  }
  const refresh_ = () => apply(percent, false);

  node.addEventListener('pointerdown', onPointerDown);
  node.addEventListener('pointermove', onPointerMove);
  node.addEventListener('pointerup', endDrag);
  node.addEventListener('pointercancel', endDrag);
  node.addEventListener('dblclick', onDoubleClick);
  node.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', refresh_);
  refreshers.add(refresh_);

  return {
    destroy() {
      window.removeEventListener('resize', refresh_);
      refreshers.delete(refresh_);
    },
  };
}

// ---------------------------------------------------------------------------
// Workspace paneli: solda (dikey liste) veya üstte (sekme şeritleri); gizlenebilir. Görünüm CSS'tedir
// (.ide.ws-top, .ide.ws-hidden). Tercih tarayıcıda saklanır.
// ---------------------------------------------------------------------------

const PANEL_KEY = 'oc-workspace-panel';

function loadPanel(): { position: 'side' | 'top'; hidden: boolean } {
  try {
    const stored = JSON.parse(storage.get(PANEL_KEY) ?? 'null');
    return { position: stored?.position === 'top' ? 'top' : 'side', hidden: stored?.hidden === true };
  } catch {
    return { position: 'side', hidden: false };
  }
}

export const panel = $state(loadPanel());

export function savePanel(): void {
  storage.set(PANEL_KEY, JSON.stringify(panel));
  // Paneller yer değiştirdi: ayırıcılar DOM güncellendikten sonra yeniden hesaplansın
  requestAnimationFrame(refreshSplitters);
}

export function toggleWorkspacePanel(): void {
  panel.hidden = !panel.hidden;
  savePanel();
}

// ---------------------------------------------------------------------------
// Panel bazlı yakınlaştırma. Tarayıcının kendi yakınlaştırması tüm sayfayı büyütür; burada yalnızca üzerinde
// çalışılan panelin (editör, terminal, AI Chat) yazısı büyür / küçülür.
// ---------------------------------------------------------------------------

export type ZoomTarget = 'editor' | 'terminal' | 'chat';
const SCALES = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2, 2.4];
export const ZOOM_LABELS: Record<ZoomTarget, string> = { editor: 'Editör', terminal: 'Terminal', chat: 'AI Chat' };

function loadScale(name: ZoomTarget): number {
  const value = parseFloat(storage.get('oc-zoom-' + name) ?? '');
  return SCALES.includes(value) ? value : 1;
}

export const zoom = $state<Record<ZoomTarget, number>>({
  editor: loadScale('editor'),
  terminal: loadScale('terminal'),
  chat: loadScale('chat'),
});

/** step: +1 büyüt, -1 küçült, 0 varsayılana dön. */
export function changeZoom(name: ZoomTarget, step: number): void {
  let index = SCALES.indexOf(zoom[name]);
  if (step === 0) index = SCALES.indexOf(1);
  else index = Math.max(0, Math.min(SCALES.length - 1, index + step));
  zoom[name] = SCALES[index]!;
  if (zoom[name] === 1) storage.remove('oc-zoom-' + name);
  else storage.set('oc-zoom-' + name, String(zoom[name]));
}
