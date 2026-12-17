// Düzenleme modunda paneli sürükleyip bırakma (fare, kalem ve dokunmatik: pointer olayları).
//
// İmlecin altındaki sekme grubu bulunur; grubun kenarına yakınsa (%28) o kenara bölünerek, ortasındaysa sekme olarak
// eklenir. Dock kapsayıcısının dış kenarına (28 px) bırakılırsa panel düzenin bütün bir kenarına yerleşir.
import { isPanelId, type DropPosition, type PanelId } from '@oc/shared';
import { dock, type DropPreview } from './dock.svelte.ts';

const EDGE_RATIO = 0.28;
const ROOT_EDGE_PX = 28;
const THRESHOLD_PX = 6;

let container: HTMLElement | null = null;

export function setDockContainer(node: HTMLElement | null): void {
  container = node;
}

/** pointerdown'da çağrılır; imleç birkaç piksel kayınca sürükleme başlar (yoksa tıklama sayılır). */
export function startDrag(panel: PanelId, e: PointerEvent): void {
  if (!dock.editing || e.button !== 0 || !container) return;
  const origin = { x: e.clientX, y: e.clientY };
  const pointerId = e.pointerId;
  let started = false;

  function onMove(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    if (!started) {
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < THRESHOLD_PX) return;
      started = true;
      dock.drag = { panel, preview: null };
      document.body.classList.add('is-dock-dragging');
    }
    event.preventDefault();
    if (dock.drag) dock.drag.preview = previewAt(event.clientX, event.clientY, panel);
  }

  function finish(event: PointerEvent, drop: boolean) {
    if (event.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    document.body.classList.remove('is-dock-dragging');
    const preview = dock.drag?.preview;
    dock.drag = null;
    if (drop && started && preview) dock.move(panel, preview.target, preview.position);
  }
  const onUp = (event: PointerEvent) => finish(event, true);
  const onCancel = (event: PointerEvent) => finish(event, false);
  // Sürüklerken Esc: bırakmadan vazgeç
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !dock.drag) return;
    event.preventDefault();
    event.stopPropagation();
    finish(new PointerEvent('pointercancel', { pointerId }), false);
  }

  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
}

function previewAt(x: number, y: number, panel: PanelId): DropPreview | null {
  if (!container) return null;
  const box = container.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  const relative = (left: number, top: number, width: number, height: number) => ({
    left: left - box.left,
    top: top - box.top,
    width,
    height,
  });

  // Düzenin dış kenarı: bütün bir kenar
  const edges: [DropPosition, number][] = [
    ['left', x - box.left],
    ['right', box.right - x],
    ['top', y - box.top],
    ['bottom', box.bottom - y],
  ];
  const [rootEdge, rootDistance] = edges.reduce((a, b) => (b[1] < a[1] ? b : a));
  if (rootDistance <= ROOT_EDGE_PX) {
    const w = box.width * 0.25;
    const h = box.height * 0.3;
    const rect =
      rootEdge === 'left'
        ? relative(box.left, box.top, w, box.height)
        : rootEdge === 'right'
          ? relative(box.right - w, box.top, w, box.height)
          : rootEdge === 'top'
            ? relative(box.left, box.top, box.width, h)
            : relative(box.left, box.bottom - h, box.width, h);
    return { target: { root: true }, position: rootEdge, rect };
  }

  // İmlecin altındaki grup
  const element = document.elementFromPoint(x, y);
  const group = element instanceof Element ? element.closest<HTMLElement>('.dock-group') : null;
  if (!group || !container.contains(group)) return null;
  const targetPanel = group.dataset.panels?.split(' ')[0];
  if (!isPanelId(targetPanel)) return null;
  const r = group.getBoundingClientRect();
  const rx = (x - r.left) / r.width;
  const ry = (y - r.top) / r.height;
  const distances: [DropPosition, number][] = [
    ['left', rx],
    ['right', 1 - rx],
    ['top', ry],
    ['bottom', 1 - ry],
  ];
  const [edge, distance] = distances.reduce((a, b) => (b[1] < a[1] ? b : a));
  const position: DropPosition = distance < EDGE_RATIO ? edge : 'center';

  // Panel kendi tek panelli grubunun üzerinde: bırakmak bir şey değiştirmez
  const own = group.dataset.panels?.split(' ') ?? [];
  if (own.length === 1 && own[0] === panel) return null;
  if (position === 'center' && own.includes(panel)) return null;

  const rect =
    position === 'left'
      ? relative(r.left, r.top, r.width / 2, r.height)
      : position === 'right'
        ? relative(r.left + r.width / 2, r.top, r.width / 2, r.height)
        : position === 'top'
          ? relative(r.left, r.top, r.width, r.height / 2)
          : position === 'bottom'
            ? relative(r.left, r.top + r.height / 2, r.width, r.height / 2)
            : relative(r.left, r.top, r.width, r.height);
  return { target: { panel: targetPanel }, position, rect };
}
