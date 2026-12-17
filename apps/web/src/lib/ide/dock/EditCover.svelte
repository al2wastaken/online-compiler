<script lang="ts">
  // Düzenleme modunda her sekme grubunun üstünü örten katman: panel içeriğiyle yanlışlıkla etkileşilmez; gruptaki
  // her panel için tutup sürüklenebilen bir kart ve "Gizle" düğmesi gösterir.
  import { PANEL_LABELS, type PanelId } from '@oc/shared';
  import { dock } from './dock.svelte.ts';
  import { startDrag } from './drag.ts';

  let { panels, active }: { panels: PanelId[]; active: PanelId } = $props();
</script>

<div class="dock-cover" class:is-source={!!dock.drag && panels.includes(dock.drag.panel)}>
  <div class="dock-cover-cards">
    {#each panels as panel (panel)}
      <div
        class="dock-chip"
        class:is-active={panel === active}
        class:is-dragging={dock.drag?.panel === panel}
        role="button"
        tabindex="-1"
        title="{PANEL_LABELS[panel]}: tutup sürükleyin"
        onpointerdown={(e) => startDrag(panel, e)}
      >
        <svg class="dock-chip-grip" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"
          ><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle
            cx="9"
            cy="18"
            r="1.6"
          /><circle cx="15" cy="18" r="1.6" /></svg
        >
        <span class="dock-chip-name">{PANEL_LABELS[panel]}</span>
        {#if panel !== 'editor'}
          <button
            type="button"
            class="dock-chip-hide"
            title="{PANEL_LABELS[panel]} panelini gizle"
            aria-label="{PANEL_LABELS[panel]} panelini gizle"
            onpointerdown={(e) => e.stopPropagation()}
            onclick={() => dock.hide(panel)}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"
              ><path d="M18 6L6 18" /><path d="M6 6l12 12" /></svg
            >
          </button>
        {/if}
      </div>
    {/each}
  </div>
</div>
