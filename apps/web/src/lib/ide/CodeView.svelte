<script lang="ts">
  import { EditorState } from '@codemirror/state';
  import { EditorView, highlightSpecialChars, lineNumbers } from '@codemirror/view';
  import { syntaxHighlighting } from '@codemirror/language';
  import { onDestroy, onMount } from 'svelte';
  import type { SqlDialect } from '@oc/shared';
  import { baseTheme, highlight, syntaxFor } from './Editor.svelte';

  /** Salt okunur kod görünümü (paylaşım sayfası): editörle aynı renkler, seçip kopyalanabilir, değiştirilemez. */
  let {
    fileName,
    mainExt,
    content,
    sqlDialect = null,
  }: { fileName: string; mainExt: string; content: string; sqlDialect?: SqlDialect | null } = $props();

  let host: HTMLDivElement;
  let view: EditorView | null = null;

  function state(): EditorState {
    return EditorState.create({
      doc: content,
      extensions: [
        lineNumbers(),
        highlightSpecialChars(),
        EditorState.readOnly.of(true),
        syntaxHighlighting(highlight),
        baseTheme,
        syntaxFor(fileName, mainExt, sqlDialect),
      ],
    });
  }

  onMount(() => {
    view = new EditorView({ state: state(), parent: host });
  });

  $effect(() => {
    // Dosya değişince görünüm yeniden kurulur
    void fileName;
    void content;
    void mainExt;
    view?.setState(state());
  });

  onDestroy(() => view?.destroy());
</script>

<div class="code-view" bind:this={host}></div>

<style>
  .code-view {
    height: 100%;
  }
</style>
