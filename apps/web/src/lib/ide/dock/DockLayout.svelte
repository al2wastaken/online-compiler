<script lang="ts">
  // Panel düzeninin kökü: görünen ağaç, düzenleme modunda bırakma önizlemesi.
  import DockNode from './DockNode.svelte';
  import { dock } from './dock.svelte.ts';
  import { setDockContainer } from './drag.ts';

  let root: HTMLDivElement;

  $effect(() => {
    setDockContainer(root);
    return () => setDockContainer(null);
  });

  const preview = $derived(dock.drag?.preview ?? null);
</script>

<div class="dock" class:is-editing={!!dock.editing} class:is-dragging={!!dock.drag} bind:this={root}>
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
</div>
