<script lang="ts" module>
  import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
  import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
  import { cpp } from '@codemirror/lang-cpp';
  import { java } from '@codemirror/lang-java';
  import { javascript } from '@codemirror/lang-javascript';
  import { python } from '@codemirror/lang-python';
  import {
    bracketMatching,
    foldGutter,
    foldKeymap,
    HighlightStyle,
    indentOnInput,
    indentUnit,
    StreamLanguage,
    syntaxHighlighting,
  } from '@codemirror/language';
  import { csharp } from '@codemirror/legacy-modes/mode/clike';
  import { linter, lintKeymap, nextDiagnostic, type Diagnostic } from '@codemirror/lint';
  import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
  import { Compartment, EditorState, type Extension, type Text } from '@codemirror/state';
  import {
    crosshairCursor,
    drawSelection,
    dropCursor,
    EditorView,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    keymap,
    lineNumbers,
    rectangularSelection,
  } from '@codemirror/view';
  import { tags as t } from '@lezer/highlight';
  import { extensionOf } from '@oc/shared';
  import { analyze } from './lint-core.js';
  import { workspaceCompletion, type LintLanguage } from './completion.ts';

  /** Sözdizimi renkleri temadan gelir (syntax.css'teki --syn-* değişkenleri). */
  const highlight = HighlightStyle.define([
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--syn-comment)', fontStyle: 'var(--syn-comment-style)' },
    { tag: [t.string, t.special(t.string), t.regexp, t.character], color: 'var(--syn-string)' },
    { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--syn-number)' },
    { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.self], color: 'var(--syn-keyword)' },
    { tag: [t.operator, t.compareOperator, t.logicOperator, t.arithmeticOperator], color: 'var(--syn-operator)' },
    { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: 'var(--syn-type)', fontStyle: 'var(--syn-type-style)' },
    { tag: [t.meta, t.annotation, t.processingInstruction], color: 'var(--syn-annotation)' },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--syn-function)' },
    { tag: t.invalid, color: 'var(--code-err)' },
  ]);

  /** Editörün çerçevesi: zemin, satır numaraları, seçim ve açılır pencereler sitenin --code-* değişkenlerinden. */
  const baseTheme = EditorView.theme({
    '&': { height: '100%', color: 'var(--code-text)', backgroundColor: 'var(--code-bg)', fontSize: 'var(--editor-size, 14px)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
    '.cm-content': { caretColor: 'var(--code-text)', padding: '12px 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--code-text)' },
    '.cm-gutters': { backgroundColor: 'var(--code-gutter)', color: 'var(--code-muted)', borderRight: '1px solid var(--code-line)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--code-text)' },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--code-text) 6%, transparent)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--action) 28%, transparent) !important',
    },
    '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--code-info) 18%, transparent)' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--code-info) 24%, transparent)',
      outline: '1px solid color-mix(in srgb, var(--code-info) 50%, transparent)',
    },
    '.cm-tooltip, .cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--code-border)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--action)', color: 'var(--action-ink)' },
    '.cm-tooltip-autocomplete .cm-completionDetail': { opacity: '0.7', fontStyle: 'normal', marginLeft: '1em' },
    '.cm-panels input, .cm-panels button': { fontSize: '13px' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-2)', border: '1px solid var(--code-border)', color: 'var(--code-muted)' },
  });

  /** Dosya uzantısına göre sözdizimi renklendirmesi. .txt, .csv gibi dosyalarda yok. */
  function syntaxFor(fileName: string, mainExt: string): Extension {
    switch (extensionOf(fileName)) {
      case '.py':
        return python();
      case '.c':
      case '.cpp':
      case '.cc':
      case '.hpp':
        return cpp();
      case '.h':
        return mainExt === '.c' || mainExt === '.cpp' ? cpp() : [];
      case '.java':
        return java();
      case '.js':
      case '.mjs':
      case '.cjs':
        return javascript();
      case '.cs':
        return StreamLanguage.define(csharp);
      default:
        return [];
    }
  }

  /** Hata denetimi ve kelime tamamlama için dosyanın dili. Kaynak dosyası değilse null. */
  export function lintLanguageOf(fileName: string, mainExt: string): LintLanguage | null {
    const ext = extensionOf(fileName);
    const byMain: Record<string, LintLanguage> = { '.py': 'python', '.c': 'c', '.cpp': 'cpp', '.java': 'java', '.cs': 'csharp', '.js': 'javascript' };
    if (ext === mainExt) return byMain[ext] ?? null;
    if ((ext === '.h' || ext === '.hpp') && (mainExt === '.c' || mainExt === '.cpp')) return byMain[mainExt]!;
    return null;
  }

  function positionOf(doc: Text, line: number, column: number): number {
    const l = doc.line(Math.min(Math.max(line, 1), doc.lines));
    return Math.min(l.from + Math.max(column - 1, 0), l.to);
  }
</script>

<script lang="ts">
  import type { SourceFile } from '@oc/shared';
  import { onDestroy, onMount, untrack } from 'svelte';

  interface Props {
    /** Dosyanın kimliği (workspace anahtarı + dosya adı): her dosyanın kendi geri alma geçmişi ve imleç konumu olur. */
    docKey: string | null;
    fileName: string;
    /** Dilin ana dosyasının uzantısı (".py"): .h dosyasının C mi C++ mı olduğunu belirler. */
    mainExt: string;
    content: string;
    /** Dosyalar editör dışından değişince artar; içerik yeniden yüklenir. */
    revision: number;
    files: () => readonly SourceFile[];
    fontSize: number;
    onchange: (value: string) => void;
    onrun: () => void;
    onproblems: (problems: { count: number; first: string }) => void;
  }

  let { docKey, fileName, mainExt, content, revision, files, fontSize, onchange, onrun, onproblems }: Props = $props();

  let host: HTMLDivElement;
  let view: EditorView | null = null;
  /** Kapatılan dosyaların durumu (geçmiş, imleç). Workspace silinince forget ile atılır. */
  const states = new Map<string, EditorState>();
  const languageSlot = new Compartment();
  const readOnlySlot = new Compartment();
  let currentKey: string | null = null;
  let currentFile = '';
  let loading = false;
  let lastRevision = -1;

  function lintSource(v: EditorView): Diagnostic[] {
    const language = lintLanguageOf(currentFile, mainExt);
    if (!language) {
      onproblems({ count: 0, first: '' });
      return [];
    }
    const doc = v.state.doc;
    const { problems } = analyze(doc.toString(), language);
    const diagnostics = problems.map((p) => ({
      from: positionOf(doc, p.line, p.column),
      to: Math.max(positionOf(doc, p.endLine, p.endColumn), positionOf(doc, p.line, p.column) + 1),
      severity: p.warning ? ('warning' as const) : ('error' as const),
      message: p.message,
    }));
    const firstProblem = problems[0];
    onproblems({ count: problems.length, first: firstProblem ? `${firstProblem.line}. satır: ${firstProblem.message}` : '' });
    return diagnostics.map((d) => ({ ...d, to: Math.min(d.to, doc.length) }));
  }

  // Tamamlama kaynağı bir kez oluşturulur: CodeMirror sonucu kaynağın kimliğiyle eşleştirir, her seferinde yeni
  // fonksiyon verilirse öneriler hiç gelmez
  const completionData = [
    { autocomplete: workspaceCompletion(() => files(), () => currentFile, (n) => lintLanguageOf(n, mainExt)) },
  ];

  function createState(text: string, name: string): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        indentUnit.of('    '),
        EditorState.tabSize.of(4),
        syntaxHighlighting(highlight),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ activateOnTypingDelay: 150 }),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        baseTheme,
        languageSlot.of(syntaxFor(name, mainExt)),
        readOnlySlot.of(EditorState.readOnly.of(docKey === null)),
        EditorState.languageData.of(() => completionData),
        linter(lintSource, { delay: 600 }),
        keymap.of([
          { key: 'Mod-Enter', run: () => (onrun(), true), preventDefault: true },
          { key: 'Tab', run: acceptCompletion },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          ...lintKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !loading) onchange(update.state.doc.toString());
        }),
      ],
    });
  }

  /** Açık dosyayı değiştirir veya dışarıdan değişen içeriği yükler. */
  function load() {
    if (!view) return;
    const key = docKey === null ? null : `${docKey}/${fileName}`;
    loading = true;
    if (key !== currentKey) {
      if (currentKey) states.set(currentKey, view.state);
      currentKey = key;
      currentFile = fileName;
      const saved = key ? states.get(key) : undefined;
      view.setState(saved && saved.doc.toString() === content ? saved : createState(content, fileName));
    } else if (view.state.doc.toString() !== content) {
      // Dışarıdan (AI, geri al, dosya yükleme) değişti: geri alınabilir tek bir değişiklik olarak yaz
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
    }
    loading = false;
  }

  onMount(() => {
    view = new EditorView({ parent: host, state: createState(content, fileName) });
    currentKey = docKey === null ? null : `${docKey}/${fileName}`;
    currentFile = fileName;
    // Web yazı tipi geç yüklenirse karakter genişlikleri yeniden ölçülsün
    void document.fonts?.ready.then(() => view?.requestMeasure());
  });

  onDestroy(() => view?.destroy());

  $effect(() => {
    // Dosya veya dışarıdan değişiklik (revision) değişince
    void docKey;
    void fileName;
    if (revision !== lastRevision || `${docKey}/${fileName}` !== currentKey) {
      lastRevision = revision;
      untrack(load);
    }
  });

  export function focus() {
    view?.focus();
  }

  /** Sıradaki hataya gider (sorun sayısı düğmesi). */
  export function nextProblem() {
    if (!view) return;
    view.focus();
    nextDiagnostic(view);
  }

  /** Silinen workspace'in dosya durumlarını unut. */
  export function forget(workspaceKey: string) {
    for (const key of [...states.keys()]) if (key.startsWith(workspaceKey + '/')) states.delete(key);
  }
</script>

<div class="editor-wrap" style:--editor-size="{fontSize}px">
  <div class="cm-host" bind:this={host}></div>
</div>
