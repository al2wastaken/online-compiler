// Düzen motorunun Svelte eylemleri: panel kaydı, yuvaya taşıma ve bölme ayırıcıları.
import type { NodePath, PanelId, SplitDirection } from '@oc/shared';
import { dock } from './dock.svelte.ts';

/** <div use:dockPanel={'editor'}>: panelin kök elemanı (havuzda oluşturulur, yuvasına taşınır). */
export function dockPanel(node: HTMLElement, panel: PanelId) {
  node.dataset.panel = panel;
  dock.register(panel, node);
  return {
    destroy() {
      dock.unregister(panel, node);
    },
  };
}

/** <div use:dockSlot={panel}>: düzendeki yer. */
export function dockSlot(node: HTMLElement, panel: PanelId) {
  let current = panel;
  dock.mount(current, node);
  return {
    update(next: PanelId) {
      if (next === current) return;
      dock.unmount(current, node);
      current = next;
      dock.mount(current, node);
    },
    destroy() {
      dock.unmount(current, node);
    },
  };
}

export interface SplitterOptions {
  path: NodePath;
  direction: SplitDirection;
  /** Ayırıcının iki yanındaki çocukların asıl sıraları ve oransal boyları. */
  before: { index: number; size: number };
  after: { index: number; size: number };
}

const MIN_PX = 120;
const KEY_STEP = 0.04; // ok tuşlarıyla iki panelin toplamının %4'ü

/**
 * Bölmedeki iki komşu panelin arasındaki ayırıcı. Önceki ve sonraki kardeş eleman (dock-cell) ölçülür; yeni oran
 * yalnızca bu iki çocuğun boylarını değiştirir (toplamları aynı kalır, diğer çocuklar etkilenmez).
 */
export function dockSplitter(node: HTMLElement, initial: SplitterOptions) {
  let options = initial;
  let start: { pointer: number; before: number; after: number } | null = null;
  let last: Record<number, number> | null = null;
  node.setAttribute('aria-valuemin', '0');
  node.setAttribute('aria-valuemax', '100');

  const horizontal = () => options.direction === 'row';
  const sizeOf = (element: Element | null) => {
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    return horizontal() ? rect.width : rect.height;
  };

  function weights(beforePx: number, totalPx: number): Record<number, number> {
    const total = options.before.size + options.after.size;
    const ratio = Math.min(1, Math.max(0, beforePx / totalPx));
    return { [options.before.index]: total * ratio, [options.after.index]: total * (1 - ratio) };
  }

  function updateAria() {
    const total = options.before.size + options.after.size;
    node.setAttribute('aria-valuenow', String(Math.round((options.before.size / total) * 100)));
  }
  updateAria();

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    node.setPointerCapture(e.pointerId);
    start = {
      pointer: horizontal() ? e.clientX : e.clientY,
      before: sizeOf(node.previousElementSibling),
      after: sizeOf(node.nextElementSibling),
    };
    document.body.classList.add('is-resizing', 'is-resizing-' + (horizontal() ? 'x' : 'y'));
  }

  function onPointerMove(e: PointerEvent) {
    if (!start) return;
    const total = start.before + start.after;
    if (total <= 0) return;
    const delta = (horizontal() ? e.clientX : e.clientY) - start.pointer;
    const min = Math.min(MIN_PX, total / 2);
    const before = Math.min(total - min, Math.max(min, start.before + delta));
    last = weights(before, total);
    dock.resize(options.path, last, false);
  }

  function endDrag() {
    if (!start) return;
    start = null;
    document.body.classList.remove('is-resizing', 'is-resizing-x', 'is-resizing-y');
    if (last) dock.resize(options.path, last, true);
    last = null;
  }

  function onKeyDown(e: KeyboardEvent) {
    const less = horizontal() ? 'ArrowLeft' : 'ArrowUp';
    const more = horizontal() ? 'ArrowRight' : 'ArrowDown';
    const total = options.before.size + options.after.size;
    let ratio = options.before.size / total;
    if (e.key === less) ratio -= KEY_STEP;
    else if (e.key === more) ratio += KEY_STEP;
    else if (e.key === 'Enter') ratio = 0.5;
    else return;
    e.preventDefault();
    const totalPx = sizeOf(node.previousElementSibling) + sizeOf(node.nextElementSibling);
    const min = totalPx > 0 ? Math.min(0.45, MIN_PX / totalPx) : 0.1;
    ratio = Math.min(1 - min, Math.max(min, ratio));
    dock.resize(options.path, weights(ratio, 1), true);
  }

  // Çift tıklama iki paneli eşitler
  function onDoubleClick() {
    dock.resize(options.path, weights(1, 2), true);
  }

  node.addEventListener('pointerdown', onPointerDown);
  node.addEventListener('pointermove', onPointerMove);
  node.addEventListener('pointerup', endDrag);
  node.addEventListener('pointercancel', endDrag);
  node.addEventListener('keydown', onKeyDown);
  node.addEventListener('dblclick', onDoubleClick);

  return {
    update(next: SplitterOptions) {
      options = next;
      updateAria();
    },
  };
}
