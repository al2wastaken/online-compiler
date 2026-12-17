<script lang="ts">
  import { parseMarkdown, type Inline } from './markdown.ts';

  // Yapay zekâ metnini çizer. Her şey metin olarak yazılır ({@html} yok): biçim yalnızca etiket seçimidir.
  interface Props {
    text: string;
    /** Verilirse kod bloklarında "Editöre ekle" düğmesi gösterilir. */
    oninsert?: (code: string) => void;
  }
  let { text, oninsert }: Props = $props();
  const blocks = $derived(parseMarkdown(text));

  let copiedIndex = $state<number | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyCode(code: string, index: number) {
    try {
      await navigator.clipboard.writeText(code);
      copiedIndex = index;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        if (copiedIndex === index) copiedIndex = null;
      }, 1500);
    } catch {
      /* pano erişimi reddedildiyse sessizce geç */
    }
  }
</script>

{#snippet inline(parts: Inline[])}
  {#each parts as part, index (index)}
    {#if part.type === 'code'}<code>{part.text}</code>
    {:else if part.type === 'strong'}<strong>{part.text}</strong>
    {:else if part.type === 'em'}<em>{part.text}</em>
    {:else}{part.text}{/if}
  {/each}
{/snippet}

{#each blocks as block, index (index)}
  {#if block.type === 'p'}<p>{@render inline(block.inline)}</p>
  {:else if block.type === 'pre'}
    <div class="md-code-wrap">
      <div class="md-code-bar">
        <button type="button" class="md-code-btn" onclick={() => void copyCode(block.code, index)}>
          {copiedIndex === index ? 'Kopyalandı ✓' : 'Kopyala'}
        </button>
        {#if oninsert}
          <button type="button" class="md-code-btn" title="İmleç konumuna ekler (Ctrl+Z ile geri alınabilir)" onclick={() => oninsert(block.code)}>
            Editöre ekle
          </button>
        {/if}
      </div>
      <pre><code>{block.code}</code></pre>
    </div>
  {:else if 'items' in block}
    <svelte:element this={block.type}>
      {#each block.items as item, i (i)}<li>{@render inline(item)}</li>{/each}
    </svelte:element>
  {:else if 'inline' in block}
    <svelte:element this={block.type}>{@render inline(block.inline)}</svelte:element>
  {/if}
{/each}
