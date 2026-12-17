// Panel başlığına sağ tıklayınca açılan menünün durumu (PanelMenu.svelte çizer).
import type { PanelId } from '@oc/shared';

export const panelMenu = $state<{ open: { panel: PanelId; x: number; y: number } | null }>({ open: null });

export function openPanelMenu(e: MouseEvent, panel: PanelId): void {
  // Metin seçiliyken (ör. terminal çıktısı) tarayıcının kendi menüsü kalsın: kopyala vb.
  if (window.getSelection()?.toString()) return;
  // Başlıktaki düğmeler, giriş kutuları ve bağlantılarda da tarayıcının menüsü
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest('input, textarea, select, a')) return;
  e.preventDefault();
  panelMenu.open = { panel, x: e.clientX, y: e.clientY };
}

export function closePanelMenu(): void {
  panelMenu.open = null;
}
