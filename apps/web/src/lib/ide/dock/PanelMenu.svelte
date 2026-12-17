<script lang="ts">
  // Panel başlığının sağ tık menüsü: gizle, sekmeyi yana / alta ayır, düzeni düzenle.
  import { findGroup, PANEL_LABELS, type PanelId } from '@oc/shared';
  import { tick } from 'svelte';
  import { popMenu } from '../../motion.ts';
  import { dock } from './dock.svelte.ts';
  import { closePanelMenu, panelMenu } from './menu.svelte.ts';

  let menu: HTMLDivElement | undefined = $state();
  let position = $state({ left: 0, top: 0 });

  const open = $derived(panelMenu.open);
  const group = $derived(open ? dock.groupOf(open.panel) : null);
  const canSplit = $derived(!!group && group.panels.length > 1);

  // Menü ekrandan taşmasın; açılınca ilk öğeye odaklan
  $effect(() => {
    const current = open;
    if (!current) return;
    position = { left: current.x, top: current.y };
    void tick().then(() => {
      if (!menu) return;
      const rect = menu.getBoundingClientRect();
      position = {
        left: Math.max(4, Math.min(current.x, window.innerWidth - rect.width - 4)),
        top: Math.max(4, Math.min(current.y, window.innerHeight - rect.height - 4)),
      };
      menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    });
  });

  /** Menüyü kapatıp işlemi açık olduğu paneli vererek çalıştırır (panel kapanmadan önce okunur). */
  function act(action: (panel: PanelId) => void) {
    const current = panelMenu.open;
    if (!current) return;
    closePanelMenu();
    action(current.panel);
  }

  /** Paneli kendi grubundan çıkarıp grubun sağına / altına koyar. */
  function splitOut(panel: PanelId, direction: 'right' | 'bottom') {
    const other = findGroup(dock.layout, panel)?.node.panels.find((p) => p !== panel);
    if (other) dock.move(panel, { panel: other }, direction);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!menu) return;
    const items = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      closePanelMenu();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === 'Tab') {
      closePanelMenu();
    }
  }

  function onWindowPointer(e: PointerEvent) {
    if (open && menu && !menu.contains(e.target as Node)) closePanelMenu();
  }
</script>

<svelte:window onpointerdowncapture={onWindowPointer} onblur={closePanelMenu} onresize={closePanelMenu} />

{#if open}
  <div class="oc-menu panel-menu" role="menu" tabindex="-1" aria-label="{PANEL_LABELS[open.panel]} paneli" bind:this={menu} style:left="{position.left}px" style:top="{position.top}px" onkeydown={onKeyDown} use:popMenu={{ origin: 'top left', y: -2 }}>
    <div class="oc-menu-heading">{PANEL_LABELS[open.panel]}</div>
    <button type="button" role="menuitem" class="oc-menu-item" disabled={open.panel === 'editor'} title={open.panel === 'editor' ? 'Editör gizlenemez' : ''} onclick={() => act((p) => dock.hide(p))}>Gizle</button>
    {#if canSplit}
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => act((p) => splitOut(p, 'right'))}>Sağa ayır</button>
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => act((p) => splitOut(p, 'bottom'))}>Alta ayır</button>
    {/if}
    <div class="oc-menu-sep" role="separator"></div>
    <button type="button" role="menuitem" class="oc-menu-item" disabled={!!dock.editing} onclick={() => act(() => dock.startEditing())}>Düzeni düzenle…</button>
  </div>
{/if}
