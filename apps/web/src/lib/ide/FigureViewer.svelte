<script lang="ts">
  import { onMount } from 'svelte';
  import { setup, type FigureSource } from './figure-viewer.js';

  // Grafik tam ekran görüntüleyici. Davranış figure-viewer.js'te (eski Scripts/figure-viewer.js):
  // ← / → grafikler arası, tekerlek yakınlaştırır, sürükleyerek kaydır, Esc kapatır.
  let dialog: HTMLDialogElement;
  let viewer: ReturnType<typeof setup> | null = null;

  onMount(() => {
    viewer = setup(dialog);
  });

  export function open(source: FigureSource, index: number) {
    viewer?.open(source, index);
  }
</script>

<dialog bind:this={dialog} class="figure-viewer" aria-label="Grafik görüntüleyici">
  <div class="figure-viewer-bar">
    <button type="button" id="viewerPrev" class="btn btn-sm btn-ghost" title="Önceki grafik (←)" aria-label="Önceki grafik">←</button>
    <span id="viewerTitle" class="figure-viewer-title"></span>
    <button type="button" id="viewerNext" class="btn btn-sm btn-ghost" title="Sonraki grafik (→)" aria-label="Sonraki grafik">→</button>
    <span class="pane-spacer"></span>
    <button type="button" id="viewerZoomOut" class="btn btn-sm btn-ghost" title="Uzaklaştır (-)" aria-label="Uzaklaştır">−</button>
    <button type="button" id="viewerFit" class="btn btn-sm btn-ghost figure-viewer-zoom" title="Ekrana sığdır (0)"></button>
    <button type="button" id="viewerZoomIn" class="btn btn-sm btn-ghost" title="Yakınlaştır (+)" aria-label="Yakınlaştır">+</button>
    <a id="viewerDownload" class="btn btn-sm btn-ghost" href="#top" download="grafik-1.png">PNG indir</a>
    <button type="button" id="viewerClose" class="btn btn-sm btn-primary" title="Kapat (Esc)">Kapat</button>
  </div>
  <div id="viewerStage" class="figure-viewer-stage">
    <img id="viewerImage" alt="" draggable="false" />
  </div>
</dialog>
