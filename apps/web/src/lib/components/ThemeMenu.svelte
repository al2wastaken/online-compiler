<script lang="ts">
  import { popMenu } from '#lib/motion.ts';
  import { THEME_LIST, chooseTheme, theme, type ThemeInfo } from '#lib/theme.svelte.ts';

  let open = $state(false);
  let root: HTMLDivElement;

  const groups = ['Sistem', 'Açık', 'Koyu', 'Erişilebilirlik'] as const;
  const current = $derived(THEME_LIST.find((t) => t.id === theme.choice));

  function pick(item: ThemeInfo) {
    chooseTheme(item.id);
    open = false;
  }

  function onWindowClick(event: MouseEvent) {
    if (open && !root.contains(event.target as Node)) open = false;
  }
  function onKey(event: KeyboardEvent) {
    if (open && event.key === 'Escape') open = false;
  }
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKey} />

<!-- Tema menüsü: seçilen tema tüm siteyi (editör, terminal dahil) boyar. -->
<div class="dropdown theme-menu" bind:this={root}>
  <button
    type="button"
    class="theme-toggle"
    aria-expanded={open}
    aria-haspopup="menu"
    title={`Tema: ${current?.name ?? ''}`}
    aria-label="Tema seç"
    onclick={() => (open = !open)}
  >
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
      ><circle cx="13.5" cy="6.5" r="1.5" /><circle cx="17.5" cy="10.5" r="1.5" /><circle cx="8.5" cy="7.5" r="1.5" /><circle cx="6.5" cy="12.5" r="1.5" /><path
        d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.5-.75 1.5-1.6 0-.42-.16-.8-.42-1.08-.26-.28-.41-.65-.41-1.07 0-.88.71-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.95-4.5-8.65-10-8.65z"
      /></svg
    >
  </button>
  {#if open}
    <div class="dropdown-menu theme-list show" role="menu" use:popMenu={{ origin: 'top right' }}>
      {#each groups as group (group)}
        {#if group !== 'Sistem'}<div class="dropdown-header">{group}</div>{/if}
        {#each THEME_LIST.filter((t) => t.group === group) as item (item.id)}
          <button
            type="button"
            role="menuitemradio"
            aria-checked={theme.choice === item.id}
            class="dropdown-item theme-item"
            class:is-selected={theme.choice === item.id}
            onclick={() => pick(item)}
          >
            <span class="theme-swatch" aria-hidden="true">
              {#each item.swatch as color, i (i)}<span style:background={color}></span>{/each}
            </span>
            <span class="theme-name">{item.name}{#if item.note}<small>{item.note}</small>{/if}</span>
            <span class="theme-check" aria-hidden="true">✓</span>
          </button>
        {/each}
      {/each}
    </div>
  {/if}
</div>

<style>
  .dropdown {
    position: relative;
  }
  .dropdown-menu {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 1040;
    background: var(--bs-dropdown-bg);
    color: var(--bs-dropdown-color);
    border: 1px solid var(--bs-dropdown-border-color);
    border-radius: var(--bs-dropdown-border-radius);
  }
  .dropdown-item {
    width: 100%;
    border: 0;
    background: transparent;
    text-align: left;
    color: var(--bs-dropdown-link-color);
  }
  .dropdown-item:hover {
    background: var(--bs-dropdown-link-hover-bg);
  }
  .dropdown-header {
    color: var(--bs-dropdown-header-color);
  }
</style>
