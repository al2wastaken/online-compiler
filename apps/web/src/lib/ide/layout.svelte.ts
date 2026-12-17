// Panel bazlı yakınlaştırma. Panellerin yeri ve boyutu lib/ide/dock'tadır.
import { storage } from './ui.svelte.ts';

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
