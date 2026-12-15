<script lang="ts" module>
  export interface MenuItem {
    label: string;
    /** Gösterilecek kısayol ("Ctrl+F"). */
    shortcut?: string;
    disabled?: boolean;
    run: () => void;
  }
  /** null: ayırıcı çizgi. */
  export type MenuEntry = MenuItem | null;
</script>

<script lang="ts">
  import { onDestroy, tick } from 'svelte';

  // Editörün sağ tık menüsü (Monaco'daki gibi). Konumu fare imlecidir; ekrandan taşarsa içeri kaydırılır.
  // Klavye: ↑/↓ gezinir, Enter çalıştırır, Esc kapatır. Menünün dışına tıklamak, kaydırmak veya pencereden çıkmak kapatır.

  interface Props {
    onclose: () => void;
  }
  let { onclose }: Props = $props();

  let entries = $state<MenuEntry[]>([]);
  let x = $state(0);
  let y = $state(0);
  let open = $state(false);
  let menu = $state<HTMLDivElement>();

  export async function show(list: MenuEntry[], clientX: number, clientY: number) {
    entries = list;
    x = clientX;
    y = clientY;
    open = true;
    await tick();
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    x = Math.max(4, Math.min(clientX, window.innerWidth - rect.width - 4));
    // Alta sığmazsa yalnızca sığmadığı kadar yukarı kayar (Monaco gibi)
    y = Math.max(4, Math.min(clientY, window.innerHeight - rect.height - 4));
    itemButtons()[0]?.focus();
    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
  }

  export function hide() {
    if (!open) return;
    open = false;
    window.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('blur', hide);
    window.removeEventListener('resize', hide);
    window.removeEventListener('scroll', hide, true);
    onclose();
  }

  onDestroy(hide);

  function onOutside(e: PointerEvent) {
    if (menu && !menu.contains(e.target as Node)) hide();
  }

  /** Menü <body>'nin sonuna taşınır: editörün kapsayıcıları onu kesmesin, başlık çubuğunun altında kalmasın. */
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function itemButtons(): HTMLButtonElement[] {
    return menu ? [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')] : [];
  }

  function choose(item: MenuItem) {
    hide();
    item.run();
  }

  function onKey(e: KeyboardEvent) {
    const buttons = itemButtons();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else if (e.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      hide();
      return;
    }
    if (next !== null) {
      e.preventDefault();
      buttons[next]?.focus();
    }
  }
</script>

{#if open}
  <div
    bind:this={menu}
    use:portal
    class="oc-menu"
    role="menu"
    tabindex="-1"
    aria-label="Editör menüsü"
    style:left="{x}px"
    style:top="{y}px"
    onkeydown={onKey}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#each entries as entry, index (index)}
      {#if entry === null}
        <div class="oc-menu-sep" role="separator"></div>
      {:else}
        <button type="button" class="oc-menu-item" role="menuitem" disabled={entry.disabled} onclick={() => choose(entry)}>
          <span class="oc-menu-label">{entry.label}</span>
          {#if entry.shortcut}<span class="oc-menu-key">{entry.shortcut}</span>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}
