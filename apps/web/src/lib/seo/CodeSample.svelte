<script lang="ts" module>
  import { cppLanguage } from '@codemirror/lang-cpp';
  import { javaLanguage } from '@codemirror/lang-java';
  import { javascriptLanguage } from '@codemirror/lang-javascript';
  import { pythonLanguage } from '@codemirror/lang-python';
  import { rustLanguage } from '@codemirror/lang-rust';
  import { classHighlighter, highlightCode } from '@lezer/highlight';
  import type { LanguagePage } from './languages.ts';

  const parsers = {
    python: pythonLanguage.parser,
    cpp: cppLanguage.parser,
    java: javaLanguage.parser,
    javascript: javascriptLanguage.parser,
    rust: rustLanguage.parser,
  };

  type Token = { text: string; cls: string };

  /**
   * Kodu satır satır, sınıflı parçalara böler (tok-keyword, tok-string ...). Derleme sırasında da çalışır; böylece
   * renkli örnek HTML'in içinde gelir. {@html} kullanılmaz: parçalar Svelte ile kaçışlı metin olarak çizilir.
   */
  function tokenize(code: string, highlight: LanguagePage['highlight']): Token[][] {
    const lines: Token[][] = [[]];
    if (!highlight) {
      return code.split('\n').map((text) => [{ text, cls: '' }]);
    }
    const parser = parsers[highlight];
    highlightCode(
      code,
      parser.parse(code),
      classHighlighter,
      (text, cls) => lines[lines.length - 1]!.push({ text, cls }),
      () => lines.push([]),
    );
    return lines;
  }
</script>

<script lang="ts">
  let { code, highlight, fileName }: { code: string; highlight: LanguagePage['highlight']; fileName: string } = $props();

  const lines = $derived(tokenize(code.replace(/\n$/, ''), highlight));
</script>

<figure class="code-sample">
  <figcaption>{fileName}</figcaption>
  <pre><code
      >{#each lines as line, i (i)}<span class="ln">{i + 1}</span
        >{#each line as token, j (j)}{#if token.cls}<span class={token.cls}>{token.text}</span>{:else}{token.text}{/if}{/each}{'\n'}{/each}</code
    ></pre>
</figure>

<style>
  .code-sample {
    margin: 0;
    border: 1px solid var(--line);
    border-radius: var(--r-lg);
    overflow: hidden;
    background: var(--code-bg);
  }
  figcaption {
    padding: 8px 14px;
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--muted);
    background: var(--surface);
    border-bottom: 1px solid var(--line);
  }
  pre {
    margin: 0;
    padding: 14px 16px 14px 0;
    overflow-x: auto;
    color: var(--code-text);
    font-family: var(--font-mono);
    font-size: 14px;
    line-height: 1.6;
  }
  .ln {
    display: inline-block;
    width: 3.2em;
    padding-right: 1em;
    text-align: right;
    color: var(--code-muted);
    user-select: none;
  }
  pre :global(.tok-comment) {
    color: var(--syn-comment);
    font-style: var(--syn-comment-style);
  }
  pre :global(.tok-string),
  pre :global(.tok-string2) {
    color: var(--syn-string);
  }
  pre :global(.tok-number),
  pre :global(.tok-bool),
  pre :global(.tok-atom) {
    color: var(--syn-number);
  }
  pre :global(.tok-keyword) {
    color: var(--syn-keyword);
  }
  pre :global(.tok-operator) {
    color: var(--syn-operator);
  }
  pre :global(.tok-typeName),
  pre :global(.tok-className),
  pre :global(.tok-namespace) {
    color: var(--syn-type);
    font-style: var(--syn-type-style);
  }
  pre :global(.tok-meta) {
    color: var(--syn-annotation);
  }
</style>
