<script lang="ts">
  // Araç çubuğundaki açılır menü (Görünüm, Dosya): üzerine gelince (veya tıklayınca / klavyeyle) açılır.
  // İçerik çağıran taraftan gelir; `choose(action)` menüyü kapatıp işlemi çalıştırır.
  import type { Snippet } from 'svelte';
  import { tick } from 'svelte';
  import { popMenu } from '../motion.ts';

  interface Props {
    label: string;
    children: Snippet<[choose: (action: () => void) => void]>;
  }
  let { label, children }: Props = $props();

  let root: HTMLDivElement;
  let button: HTMLButtonElement;
  let menu: HTMLDivElement | undefined = $state();
  let open = $state(false);
  /** Menü ekranın sağından taşacaksa sağa hizalanır. */
  let alignRight = $state(false);
  /** Tıklamayla açıldı mı: fareyle açılmış menüye tıklamak onu kapatmasın, sabitlesin. */
  let pinned = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  function show(focusFirst = false) {
    clearTimeout(closeTimer);
    if (!open) alignRight = button.getBoundingClientRect().left + 280 > window.innerWidth;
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

<div class="toolbar-menu" bind:this={root} onpointerenter={onPointerEnter} onpointerleave={onPointerLeave} role="presentation">
  <button
    type="button"
    class="btn btn-sm btn-ghost toolbar-menu-button"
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
    >{label}<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
      ><path d="M6 9l6 6 6-6" /></svg
    ></button
  >
  {#if open}
    <div
      class="oc-menu toolbar-menu-list"
      class:is-right={alignRight}
      role="menu"
      tabindex="-1"
      aria-label={label}
      bind:this={menu}
      onkeydown={onMenuKey}
      use:popMenu={{ origin: alignRight ? 'top right' : 'top left' }}
    >
      {@render children(choose)}
    </div>
  {/if}
</div>
