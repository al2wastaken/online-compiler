<script lang="ts" module>
  import {
    acceptCompletion,
    autocompletion,
    closeBrackets,
    closeBracketsKeymap,
    completionKeymap,
    startCompletion,
  } from '@codemirror/autocomplete';
  import {
    copyLineDown,
    defaultKeymap,
    deleteLine,
    history,
    historyKeymap,
    indentWithTab,
    selectAll,
    toggleComment,
  } from '@codemirror/commands';
  import { cpp } from '@codemirror/lang-cpp';
  import { java } from '@codemirror/lang-java';
  import { javascript } from '@codemirror/lang-javascript';
  import { python } from '@codemirror/lang-python';
  import { rust } from '@codemirror/lang-rust';
  import { MSSQL, MySQL, PostgreSQL, SQLite, sql, type SQLDialect } from '@codemirror/lang-sql';
  import {
    bracketMatching,
    foldAll,
    foldGutter,
    foldKeymap,
    HighlightStyle,
    indentOnInput,
    indentUnit,
    StreamLanguage,
    syntaxHighlighting,
    unfoldAll,
  } from '@codemirror/language';
  import { csharp } from '@codemirror/legacy-modes/mode/clike';
  import { linter, lintKeymap, nextDiagnostic, type Diagnostic } from '@codemirror/lint';
  import { highlightSelectionMatches, openSearchPanel, searchKeymap, selectNextOccurrence, selectSelectionMatches } from '@codemirror/search';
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
  import { extensionOf, type SqlDialect } from '@oc/shared';
  import { analyze } from './lint-core.js';
  import { workspaceCompletion, type LintLanguage } from './completion.ts';
  import { findWidget, openReplacePanel } from './find-widget.ts';
  import { expandSnippet, isListingSnippets, listSnippets, snippetCompletion } from './snippets.ts';

  /** Editördeki aktif metin seçimi (AI Chat bağlam çipi için). */
  export interface EditorSelection {
    file: string;
    text: string;
    startLine: number;
    endLine: number;
    lines: number;
  }

  /** Sözdizimi renkleri temadan gelir (syntax.css'teki --syn-* değişkenleri). */
  export const highlight = HighlightStyle.define([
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
  export const baseTheme = EditorView.theme({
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
    '.cm-searchMatch': {
      backgroundColor: 'color-mix(in srgb, var(--warn) 26%, transparent)',
      outline: '1px solid color-mix(in srgb, var(--warn) 45%, transparent)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--action) 45%, transparent)' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--code-info) 24%, transparent)',
      outline: '1px solid color-mix(in srgb, var(--code-info) 50%, transparent)',
    },
    '.cm-tooltip, .cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--code-border)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--action)', color: 'var(--action-ink)' },
    '.cm-tooltip-autocomplete .cm-completionDetail': { opacity: '0.7', fontStyle: 'normal', marginLeft: '1em' },
    '.cm-panels input, .cm-panels button': { fontSize: '13px' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-2)', border: '1px solid var(--code-border)', color: 'var(--code-muted)' },
    // Katlama okları (Monaco gibi): yalnızca fare satır numaralarının üzerindeyken görünür; katlanmış satırınki hep görünür
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 12px' },
    '.cm-foldGutter .cm-gutterElement': { width: '18px', display: 'flex', alignItems: 'center', justifyContent: 'center' },
    '.oc-fold': { display: 'flex', color: 'var(--code-muted)', cursor: 'pointer', opacity: '0', transition: 'opacity .15s' },
    '.oc-fold:hover': { color: 'var(--code-text)' },
    '.oc-fold.is-folded': { opacity: '1' },
    '.cm-gutters:hover .oc-fold': { opacity: '1' },
  });

  /** Katlama oku: açıkken aşağı, katlanmışken sağa bakan ok. */
  function foldMarker(open: boolean): HTMLElement {
    const span = document.createElement('span');
    span.className = open ? 'oc-fold' : 'oc-fold is-folded';
    span.title = open ? 'Katla' : 'Aç';
    span.innerHTML = open
      ? '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4"/></svg>';
    return span;
  }

  /** CodeMirror'ın kendi metinlerinin Türkçesi (katlama, hata listesi...). */
  const phrases = EditorState.phrases.of({
    'Folded lines': 'Katlanmış satırlar',
    'Unfolded lines': 'Açılmış satırlar',
    to: '-',
    'folded code': 'katlanmış kod',
    unfold: 'aç',
    'Fold line': 'Satırı katla',
    'Unfold line': 'Satırı aç',
    Diagnostics: 'Sorunlar',
    'No diagnostics': 'Sorun yok',
    'Completions': 'Öneriler',
    'Selection deleted': 'Seçim silindi',
  });

  /** SQL lehçelerinin CodeMirror karşılıkları: anahtar kelimeler, tipler ve fonksiyonlar lehçeye göre renklenir. */
  const SQL_DIALECTS: Record<SqlDialect, SQLDialect> = { postgres: PostgreSQL, mysql: MySQL, tsql: MSSQL, sqlite: SQLite };

  /** Dosya uzantısına göre sözdizimi renklendirmesi. .txt, .csv gibi dosyalarda yok. */
  export function syntaxFor(fileName: string, mainExt: string, sqlDialect?: SqlDialect | null): Extension {
    switch (extensionOf(fileName)) {
      case '.sql':
        return sql({ dialect: SQL_DIALECTS[sqlDialect ?? 'sqlite'], upperCaseKeywords: true });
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
      case '.rs':
        return rust();
      default:
        return [];
    }
  }

  /** Hata denetimi ve kelime tamamlama için dosyanın dili. Kaynak dosyası değilse null. */
  export function lintLanguageOf(fileName: string, mainExt: string): LintLanguage | null {
    const ext = extensionOf(fileName);
    const byMain: Record<string, LintLanguage> = {
      '.py': 'python',
      '.c': 'c',
      '.cpp': 'cpp',
      '.java': 'java',
      '.cs': 'csharp',
      '.js': 'javascript',
      '.rs': 'rust',
    };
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
  import EditorMenu, { type MenuEntry } from './EditorMenu.svelte';
  import { askName, notify } from './ui.svelte.ts';

  interface Props {
    /** Dosyanın kimliği (workspace anahtarı + dosya adı): her dosyanın kendi geri alma geçmişi ve imleç konumu olur. */
    docKey: string | null;
    fileName: string;
    /** Dilin ana dosyasının uzantısı (".py"): .h dosyasının C mi C++ mı olduğunu belirler. */
    mainExt: string;
    /** SQL çalışma ortamının lehçesi (renklendirme ve anahtar kelime tamamlama). */
    sqlDialect?: SqlDialect | null;
    content: string;
    /** Dosyalar editör dışından değişince artar; içerik yeniden yüklenir. */
    revision: number;
    files: () => readonly SourceFile[];
    fontSize: number;
    onchange: (value: string) => void;
    onrun: () => void;
    onproblems: (problems: { count: number; first: string }) => void;
    onselection?: (selection: EditorSelection | null) => void;
  }

  let {
    docKey,
    fileName,
    mainExt,
    sqlDialect = null,
    content,
    revision,
    files,
    fontSize,
    onchange,
    onrun,
    onproblems,
    onselection,
  }: Props = $props();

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

  function emitSelection(state: EditorState) {
    if (!onselection) return;
    const { from, to } = state.selection.main;
    if (from === to) {
      onselection(null);
      return;
    }
    const text = state.sliceDoc(from, to);
    if (!text.trim()) {
      onselection(null);
      return;
    }
    const startLine = state.doc.lineAt(from).number;
    const endLine = state.doc.lineAt(to).number;
    onselection({ file: currentFile, text, startLine, endLine, lines: endLine - startLine + 1 });
  }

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
  const currentLanguage = () => lintLanguageOf(currentFile, mainExt);
  const workspaceWords = workspaceCompletion(() => files(), () => currentFile, (n) => lintLanguageOf(n, mainExt));
  const completionData = [
    // Ctrl+J ile yalnızca snippet'ler listelenirken kelime önerileri karışmasın
    { autocomplete: (context: Parameters<typeof workspaceWords>[0]) => (isListingSnippets() ? null : workspaceWords(context)) },
    { autocomplete: snippetCompletion(currentLanguage) },
  ];
  const expandSnippetCommand = expandSnippet(currentLanguage);
  const listSnippetsCommand = listSnippets(startCompletion);

  /** Ctrl+F2: imlecin altındaki kelimenin (veya seçimin) tüm tekrarlarını seçer, hepsi birlikte değiştirilir. */
  function selectAllOccurrences(v: EditorView): boolean {
    if (v.state.selection.main.empty) selectNextOccurrence(v);
    return selectSelectionMatches(v);
  }

  /** Ctrl+G: satıra git (CodeMirror'ın İngilizce paneli yerine sitenin penceresi). */
  async function goToLine(v: EditorView): Promise<void> {
    const total = v.state.doc.lines;
    const current = v.state.doc.lineAt(v.state.selection.main.head).number;
    const answer = await askName({
      title: 'Satıra git',
      label: `Satır numarası (1–${total})`,
      value: String(current),
      confirmText: 'Git',
      validate: (value) => (/^\d+$/.test(value) && +value >= 1 && +value <= total ? null : `1 ile ${total} arasında bir sayı yazın.`),
    });
    if (!answer || view !== v) return;
    const line = v.state.doc.line(+answer.name);
    v.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
    v.focus();
  }

  // ---- Sağ tık menüsü ----
  let menu: EditorMenu;

  async function copySelection(v: EditorView, cut: boolean): Promise<void> {
    const ranges = v.state.selection.ranges.filter((r) => !r.empty);
    // Seçim yoksa VS Code gibi bütün satır
    const parts = ranges.length
      ? ranges.map((r) => v.state.sliceDoc(r.from, r.to))
      : [v.state.doc.lineAt(v.state.selection.main.head).text + '\n'];
    try {
      await navigator.clipboard.writeText(parts.join('\n'));
    } catch {
      notify(`Tarayıcı panoya erişime izin vermedi; ${cut ? 'Ctrl+X' : 'Ctrl+C'} kullanın.`, 'error');
      return;
    }
    if (cut) {
      if (ranges.length) v.dispatch(v.state.replaceSelection(''), { userEvent: 'delete.cut' });
      else deleteLine(v);
    }
    v.focus();
  }

  async function paste(v: EditorView): Promise<void> {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      notify('Tarayıcı panoyu okumaya izin vermedi; Ctrl+V kullanın.', 'error');
      return;
    }
    v.dispatch(v.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true });
    v.focus();
  }

  function onContextMenu(e: MouseEvent) {
    const v = view;
    if (!v) return;
    e.preventDefault();
    // Seçimin dışına sağ tıklanırsa imleç oraya gider (Monaco ve VS Code gibi)
    const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos !== null && !v.state.selection.ranges.some((r) => r.from <= pos && pos <= r.to)) {
      v.dispatch({ selection: { anchor: pos } });
    }
    const readOnly = v.state.readOnly;
    const hasSelection = v.state.selection.ranges.some((r) => !r.empty);
    const run = (command: (v: EditorView) => unknown) => () => {
      command(v);
      v.focus();
    };
    const entries: MenuEntry[] = [
      { label: 'Kes', shortcut: 'Ctrl+X', disabled: readOnly, run: () => void copySelection(v, true) },
      { label: 'Kopyala', shortcut: 'Ctrl+C', run: () => void copySelection(v, false) },
      { label: 'Yapıştır', shortcut: 'Ctrl+V', disabled: readOnly, run: () => void paste(v) },
      null,
      { label: 'Bul', shortcut: 'Ctrl+F', run: run(openSearchPanel) },
      { label: 'Değiştir', shortcut: 'Ctrl+H', disabled: readOnly, run: run(openReplacePanel) },
      { label: 'Tüm tekrarları değiştir', shortcut: 'Ctrl+F2', disabled: readOnly, run: run(selectAllOccurrences) },
      { label: hasSelection ? 'Sonraki eşleşmeyi de seç' : 'Kelimeyi seç', shortcut: 'Ctrl+D', run: run(selectNextOccurrence) },
      { label: 'Satıra git…', shortcut: 'Ctrl+G', run: () => void goToLine(v) },
      null,
      { label: 'Snippet ekle…', shortcut: 'Ctrl+J', disabled: readOnly || !currentLanguage(), run: run(listSnippetsCommand) },
      { label: 'Yorum satırı yap / kaldır', shortcut: 'Ctrl+/', disabled: readOnly, run: run(toggleComment) },
      { label: 'Satırı çoğalt', shortcut: 'Shift+Alt+↓', disabled: readOnly, run: run(copyLineDown) },
      { label: 'Satırı sil', shortcut: 'Ctrl+Shift+K', disabled: readOnly, run: run(deleteLine) },
      null,
      { label: 'Tümünü katla', shortcut: 'Ctrl+Alt+[', run: run(foldAll) },
      { label: 'Tümünü aç', shortcut: 'Ctrl+Alt+]', run: run(unfoldAll) },
      { label: 'Tümünü seç', shortcut: 'Ctrl+A', run: run(selectAll) },
    ];
    void menu.show(entries, e.clientX, e.clientY);
  }

  function createState(text: string, name: string): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter({ markerDOM: foldMarker }),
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
        phrases,
        findWidget,
        EditorView.domEventHandlers({ contextmenu: (e) => (onContextMenu(e), true) }),
        languageSlot.of(syntaxFor(name, mainExt, sqlDialect)),
        // Düz metin (notlar, .txt veriler): uzun satırlar kaydırılır, yatay kaydırma gerekmez
        name.toLowerCase().endsWith('.txt') ? EditorView.lineWrapping : [],
        readOnlySlot.of(EditorState.readOnly.of(docKey === null)),
        EditorState.languageData.of(() => completionData),
        linter(lintSource, { delay: 600 }),
        keymap.of([
          { key: 'Mod-Enter', run: () => (onrun(), true), preventDefault: true },
          { key: 'Tab', run: acceptCompletion },
          // Kısaltma + Tab: snippet (Visual Studio'daki "cw" + Tab gibi)
          { key: 'Tab', run: expandSnippetCommand },
          { key: 'Mod-h', run: openReplacePanel, preventDefault: true },
          { key: 'Mod-j', run: listSnippetsCommand, preventDefault: true },
          { key: 'Mod-F2', run: selectAllOccurrences, preventDefault: true },
          { key: 'Mod-g', run: (v) => (void goToLine(v), true), preventDefault: true },
          { key: 'Mod-Shift-k', run: deleteLine, preventDefault: true },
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
          if (update.selectionSet || update.docChanged) emitSelection(update.state);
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

  /** İmleç konumuna (veya seçimin yerine) kod ekler; CodeMirror geçmişinde tek adımda geri alınabilir. */
  export function insertAtCursor(code: string) {
    if (!view) return;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: code },
      selection: { anchor: from + code.length },
      scrollIntoView: true,
    });
    view.focus();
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
<EditorMenu bind:this={menu} onclose={() => {}} />
