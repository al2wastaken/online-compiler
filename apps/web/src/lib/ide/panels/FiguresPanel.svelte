<script lang="ts">
  // Grafikler paneli: program PNG ürettiğinde içerik gelir; görsel panele sığacak şekilde ölçeklenir.
  // Grafik yokken (veya "Gizle" denince) panel düzende yer kaplamaz (dock.empty); düzenleme modunda görünür.
  import { findGroup } from '@oc/shared';
  import { untrack } from 'svelte';
  import { dock } from '../dock/dock.svelte.ts';
  import PanelHeader from '../dock/PanelHeader.svelte';
  import FigureViewer from '../FigureViewer.svelte';
  import { terminal } from '../terminal.svelte.ts';

  let viewer: FigureViewer;

  const session = $derived(terminal.current);
  const figures = $derived(session.figures);
  const figureIndex = $derived(Math.min(session.figureIndex, Math.max(0, figures.length - 1)));
  const figureUrl = $derived(figures.length ? `data:image/png;base64,${figures[figureIndex]}` : '');
  const hasContent = $derived(session.figuresOpen && figures.length > 0);

  $effect(() => {
    const empty = !hasContent;
    untrack(() => {
      const others = dock.empty.filter((p) => p !== 'figures');
      dock.empty = empty ? [...others, 'figures'] : others;
    });
  });

  // Yeni grafikler gelince panel grubunda öne gelir; terminalle aynı gruptaysa çıktıyı örtmesin diye gelmez
  let lastCount = 0;
  $effect(() => {
    const count = figures.length;
    untrack(() => {
      if (count > lastCount && session.figuresOpen && !findGroup(dock.layout, 'figures')?.node.panels.includes('terminal')) {
        dock.reveal('figures');
      }
      lastCount = count;
    });
  });

  function openFullscreen() {
    const current = terminal.current;
    if (!current.figures.length) return;
    viewer.open(
      {
        count: () => current.figures.length,
        url: (index) => `data:image/png;base64,${current.figures[index]}`,
        onSelect: (index) => (current.figureIndex = index),
      },
      figureIndex,
    );
  }
</script>

<section class="figure-pane" id="figurePane" aria-label="Grafikler">
  <PanelHeader panel="figures">
    {#if figures.length > 1}
      <div class="figure-tabs" role="group" aria-label="Grafik seçimi">
        {#each figures as _figure, index (index)}
          <button type="button" class="figure-tab" title="Grafik {index + 1}" aria-pressed={index === figureIndex} onclick={() => (session.figureIndex = index)}>{index + 1}</button>
        {/each}
      </div>
    {/if}
    <span class="pane-spacer"></span>
    {#if figureUrl}
      <a class="btn btn-sm btn-ghost" href={figureUrl} download="grafik-{figureIndex + 1}.png">PNG indir</a>
      <button type="button" class="btn btn-sm btn-ghost" title="Grafiği tam ekran açar (grafiğe çift tıklamak da açar)" onclick={openFullscreen}>Tam ekran</button>
      <button type="button" class="btn btn-sm btn-ghost" title="Bu çalıştırmanın grafiklerini kapatır" onclick={() => (session.figuresOpen = false)}>Kapat</button>
    {/if}
  </PanelHeader>
  <div class="figure-view">
    {#if figureUrl && session.figuresOpen}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <img src={figureUrl} alt="Grafik {figureIndex + 1}" title="Tam ekran için çift tıklayın" ondblclick={openFullscreen} />
    {:else}
      <p class="figure-empty">Python programı Matplotlib ile grafik çizdiğinde burada görünür.</p>
    {/if}
  </div>
</section>

<FigureViewer bind:this={viewer} />
