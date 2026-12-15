<script lang="ts">
  import { parseMarkdown, type Inline } from './markdown.ts';

  // Yapay zekâ metnini çizer. Her şey metin olarak yazılır ({@html} yok): biçim yalnızca etiket seçimidir.
  let { text }: { text: string } = $props();
  const blocks = $derived(parseMarkdown(text));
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
  {:else if block.type === 'pre'}<pre><code>{block.code}</code></pre>
  {:else if 'items' in block}
    <svelte:element this={block.type}>
      {#each block.items as item, i (i)}<li>{@render inline(item)}</li>{/each}
    </svelte:element>
  {:else if 'inline' in block}
    <svelte:element this={block.type}>{@render inline(block.inline)}</svelte:element>
  {/if}
{/each}
