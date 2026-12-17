<script lang="ts">
  // Görünen düzen ağacının bir düğümü: bölme (çocuklar + ayırıcılar) veya sekme grubu (panel yuvaları).
  import type { VisibleNode } from '@oc/shared';
  import { tabReveal } from '../../motion.ts';
  import { dockSlot, dockSplitter } from './actions.ts';
  import DockNode from './DockNode.svelte';
  import EditCover from './EditCover.svelte';
  import { dock } from './dock.svelte.ts';

  let { node }: { node: VisibleNode } = $props();

  /** Düğüm anahtarı: içindeki ilk panel (yeniden çizimde aynı paneller aynı bileşende kalsın). */
  function key(child: VisibleNode): string {
    return child.type === 'tabs' ? child.panels.join(' ') : 'split:' + key(child.children[0]!.node);
  }
</script>

{#if node.type === 'split'}
  <div class="dock-split is-{node.direction}">
    {#each node.children as child, i (key(child.node))}
      {#if i > 0}
        {@const previous = node.children[i - 1]!}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (sürüklenebilir ayırıcı klavyeyle de kullanılır) -->
        <div
          class="splitter splitter-{node.direction === 'row' ? 'x' : 'y'}"
          role="separator"
          tabindex="0"
          aria-orientation={node.direction === 'row' ? 'vertical' : 'horizontal'}
          aria-label="Panelleri boyutlandır"
          use:dockSplitter={{
            path: node.path,
            direction: node.direction,
            before: { index: previous.index, size: previous.size },
            after: { index: child.index, size: child.size },
          }}
        ></div>
      {/if}
      <div class="dock-cell" style:flex-grow={child.size}>
        <DockNode node={child.node} />
      </div>
    {/each}
  </div>
{:else}
  <div class="dock-group" data-panels={node.panels.join(' ')}>
    {#each node.panels as panel (panel)}
      <div class="dock-slot" hidden={panel !== node.active} use:dockSlot={panel} use:tabReveal={panel === node.active}></div>
    {/each}
    {#if dock.editing}<EditCover panels={node.panels} active={node.active} />{/if}
  </div>
{/if}
