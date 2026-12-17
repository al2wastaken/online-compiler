<script lang="ts">
  // Panel başlık çubuğu. Panel bir sekme grubundaysa grubun sekmeleri, tek başınaysa panelin başlığı çizilir;
  // sağında panelin kendi düğmeleri (children). Sağ tık panel menüsünü açar.
  import { PANEL_LABELS, type PanelId } from '@oc/shared';
  import type { Snippet } from 'svelte';
  import { dock } from './dock.svelte.ts';
  import { openPanelMenu } from './menu.svelte.ts';

  interface Props {
    panel: PanelId;
    /** Ek sınıf (ör. terminal-bar). */
    class?: string;
    /** Panelin kendi başlığı (ör. editörde dosya adı). Sekmeliyken sekmelerin yanında durur. */
    title?: Snippet;
    children?: Snippet;
  }
  let { panel, class: extraClass = '', title, children }: Props = $props();

  const group = $derived(dock.groupOf(panel));
  const tabbed = $derived(!dock.mobile && !!group && group.panels.length > 1);
</script>

{#snippet tabIcon(id: PanelId)}
  {#if id === 'chat'}
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
      ><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg
    >
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions (sağ tık menüsü klavyeyle Görünüm menüsünden de açılır) -->
<div class="pane-bar {extraClass}" oncontextmenu={(e) => { if (!dock.mobile) openPanelMenu(e, panel); }}>
  {#if tabbed && group}
    <div class="pane-tabs" role="tablist" aria-label="Panel sekmeleri">
      {#each group.panels as id (id)}
        <button
          type="button"
          role="tab"
          class="pane-tab"
          class:is-active={id === panel}
          aria-selected={id === panel}
          onclick={() => dock.reveal(id)}
          oncontextmenu={(e) => {
            e.stopPropagation();
            openPanelMenu(e, id);
          }}>{@render tabIcon(id)}{PANEL_LABELS[id]}</button
        >
      {/each}
    </div>
    {#if title}{@render title()}{/if}
  {:else if title}
    {@render title()}
  {:else}
    <span class="pane-title">{@render tabIcon(panel)}{PANEL_LABELS[panel]}</span>
  {/if}
  {@render children?.()}
</div>
