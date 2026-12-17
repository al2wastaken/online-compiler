<script lang="ts">
  // Araç çubuğundaki "Görünüm" menüsü: üzerine gelince (veya tıklayınca / klavyeyle) açılır.
  // Panellerin açık / kapalı işaretleri, düzenleme modu, hazır düzenler, sıfırlama.
  import { LAYOUT_PRESETS, PANEL_IDS, PANEL_LABELS, presetLayout, type LayoutPresetId } from '@oc/shared';
  import { tick } from 'svelte';
  import { popMenu } from '../../motion.ts';
  import { dock } from './dock.svelte.ts';
  import { layoutStore, resetLayout, saveLayoutNow } from './store.svelte.ts';

  let root: HTMLDivElement;
  let button: HTMLButtonElement;
  let menu: HTMLDivElement | undefined = $state();
  let open = $state(false);
  /** Tıklamayla açıldı mı: fareyle açılmış menüye tıklamak onu kapatmasın, sabitlesin. */
  let pinned = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const panels = $derived(PANEL_IDS.filter((p) => !dock.unavailable.includes(p)));
  const presets = Object.entries(LAYOUT_PRESETS) as [LayoutPresetId, (typeof LAYOUT_PRESETS)[LayoutPresetId]][];

  function show(focusFirst = false) {
    clearTimeout(closeTimer);
    open = true;
    if (focusFirst) void tick().then(() => items()[0]?.focus());
  }

  function hide(returnFocus = false) {
    clearTimeout(closeTimer);
    open = false;
    pinned = false;
    if (returnFocus) button.focus();
  }

  // Fareyle: üzerine gelince açılır, çıkınca kısa bir gecikmeyle kapanır (menüye geçerken kapanmasın)
  function onPointerEnter(e: PointerEvent) {
    if (e.pointerType === 'mouse') show();
  }
  function onPointerLeave(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || pinned) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => (open = false), 220);
  }

  function items(): HTMLButtonElement[] {
    return menu ? [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')] : [];
  }

  function onButtonKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pinned = true;
      show(true);
    }
  }

  function onMenuKey(e: KeyboardEvent) {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list[(index + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      list[e.key === 'Home' ? 0 : list.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      hide();
    }
  }

  function onWindowPointer(e: PointerEvent) {
    if (open && !root.contains(e.target as Node)) hide();
  }

  function onWindowKey(e: KeyboardEvent) {
    if (open && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    }
  }

  function choose(action: () => void) {
    hide();
    action();
  }
</script>

<svelte:window onpointerdowncapture={onWindowPointer} onkeydown={onWindowKey} />

<div class="view-menu" bind:this={root} onpointerenter={onPointerEnter} onpointerleave={onPointerLeave} role="presentation">
  <button
    type="button"
    class="btn btn-sm btn-ghost view-menu-button"
    aria-haspopup="menu"
    aria-expanded={open}
    bind:this={button}
    onclick={() => {
      if (open && pinned) hide();
      else {
        show();
        pinned = true;
      }
    }}
    onkeydown={onButtonKey}
    >Görünüm<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
      ><path d="M6 9l6 6 6-6" /></svg
    ></button
  >
  {#if open}
    <div class="oc-menu view-menu-list" role="menu" tabindex="-1" aria-label="Görünüm" bind:this={menu} onkeydown={onMenuKey} use:popMenu={{ origin: 'top left' }}>
      <div class="oc-menu-heading">Paneller</div>
      {#each panels as panel (panel)}
        {@const checked = dock.mobile ? dock.mobileActive === panel : dock.isOpen(panel)}
        <button
          type="button"
          role="menuitemcheckbox"
          class="oc-menu-item"
          aria-checked={checked}
          disabled={!dock.mobile && panel === 'editor'}
          title={!dock.mobile && panel === 'editor' ? 'Editör gizlenemez' : ''}
          onclick={() => (dock.mobile ? choose(() => dock.selectMobile(panel)) : dock.toggle(panel))}
        >
          <span class="oc-menu-check" aria-hidden="true">{checked ? '✓' : ''}</span>
          <span class="oc-menu-label">{PANEL_LABELS[panel]}</span>
          {#if panel === 'workspaces'}<span class="oc-menu-key">Ctrl+B</span>{:else if panel === 'terminal'}<span class="oc-menu-key">Ctrl+J</span>{/if}
        </button>
      {/each}
      {#if !dock.mobile}
        <div class="oc-menu-sep" role="separator"></div>
        <button type="button" role="menuitem" class="oc-menu-item" disabled={!!dock.editing} onclick={() => choose(() => dock.startEditing())}>
          <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Düzeni düzenle…</span>
        </button>
      {/if}
      <div class="oc-menu-sep" role="separator"></div>
      <div class="oc-menu-heading">Hazır düzenler</div>
      {#each presets as [id, preset] (id)}
        <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => dock.apply(presetLayout(id)))}>
          <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">{preset.name}</span>
        </button>
      {/each}
      <div class="oc-menu-sep" role="separator"></div>
      <div class="oc-menu-heading">Benim düzenlerim</div>
      {#each layoutStore.presets as preset (preset.id)}
        <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => layoutStore.applyPreset(preset))}>
          <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">{preset.name}</span>
        </button>
      {/each}
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => void layoutStore.saveAsPreset())}>
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Mevcut düzeni kaydet…</span>
      </button>
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => (layoutStore.manageOpen = true))}>
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Düzenleri yönet…</span>
      </button>
      <div class="oc-menu-sep" role="separator"></div>
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => void saveLayoutNow())}>
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Düzeni kaydet</span>
      </button>
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(resetLayout)}>
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Varsayılana sıfırla</span>
      </button>
    </div>
  {/if}
</div>
