<script lang="ts">
  // Panel düzeninin kökü: geniş ekranda ağaç + düzenleme önizlemesi; telefonda (< 700 px) tek panel + alt sekme çubuğu.
  import { PANEL_LABELS, PANEL_SHORT_LABELS } from '@oc/shared';
  import { onMount } from 'svelte';
  import { tabReveal } from '../../motion.ts';
  import { dockSlot } from './actions.ts';
  import DockNode from './DockNode.svelte';
  import { dock } from './dock.svelte.ts';
  import { setDockContainer } from './drag.ts';

  let root: HTMLDivElement;

  onMount(() => {
    const mq = window.matchMedia('(max-width: 699.98px)');
    const sync = () => dock.setMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  });

  $effect(() => {
    setDockContainer(root);
    return () => setDockContainer(null);
  });

  // Telefon modunda seçili panel kaybolduysa (ör. grafik kapatıldı) editöre dön
  $effect(() => {
    if (dock.mobile && !dock.mobilePanels.includes(dock.mobileActive)) {
      dock.selectMobile('editor');
    }
  });

  const preview = $derived(dock.drag?.preview ?? null);
</script>

<div class="dock" class:is-mobile={dock.mobile} class:is-editing={!!dock.editing} class:is-dragging={!!dock.drag} bind:this={root}>
  {#if dock.mobile}
    <div class="dock-mobile">
      <div class="dock-mobile-stage">
        {#each dock.mobilePanels as panel (panel)}
          <div class="dock-slot" hidden={panel !== dock.mobileActive} use:dockSlot={panel} use:tabReveal={panel === dock.mobileActive}></div>
        {/each}
      </div>
      <div class="dock-mobile-tabs" role="tablist" aria-label="Paneller">
        {#each dock.mobilePanels as panel (panel)}
          <button
            type="button"
            role="tab"
            class="dock-mobile-tab"
            class:is-active={panel === dock.mobileActive}
            aria-selected={panel === dock.mobileActive}
            title={PANEL_LABELS[panel]}
            onclick={() => dock.selectMobile(panel)}
          >{PANEL_SHORT_LABELS[panel] ?? PANEL_LABELS[panel]}</button>
        {/each}
      </div>
    </div>
  {:else}
    {#if dock.tree}<DockNode node={dock.tree} />{/if}
    {#if preview}
      <div
        class="dock-preview"
        class:is-center={preview.position === 'center'}
        style:left="{preview.rect.left}px"
        style:top="{preview.rect.top}px"
        style:width="{preview.rect.width}px"
        style:height="{preview.rect.height}px"
      ></div>
    {/if}
  {/if}
</div>
