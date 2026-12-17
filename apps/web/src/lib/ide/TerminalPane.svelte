<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { changeZoom, refreshSplitters, splitter, zoom } from './layout.svelte.ts';
  import { terminal } from './terminal.svelte.ts';
  import { downloadName, notify, saveBlob } from './ui.svelte.ts';
  import FigureViewer from './FigureViewer.svelte';
  import WrittenFilesCard from './WrittenFilesCard.svelte';
  import ChatPanel from './ChatPanel.svelte';
  import { chat, formatTokens } from './chat.svelte.ts';

  // Sağ panel: terminal (çıktı + girdi satırı + çıktıda arama) ve altında grafik paneli. Sunucuda bir yapay zekâ
  // anahtarı varsa terminalin yanında "AI Chat" sekmesi de vardır (ChatPanel.svelte).
  // Çıktı terminal.svelte.ts tarafından <pre>'ye yalnızca textContent ile yazılır.
  interface Props {
    workspaceName: () => string;
  }
  let { workspaceName }: Props = $props();

  let sidePane: HTMLElement;
  let terminalPane: HTMLElement;
  let output: HTMLPreElement;
  let input: HTMLInputElement;
  let findInput: HTMLInputElement;
  let viewer: FigureViewer;
  let inputValue = $state('');

  const session = $derived(terminal.current);
  const running = $derived(!!session.socket);
  const figures = $derived(session.figures);
  const figureIndex = $derived(Math.min(session.figureIndex, Math.max(0, figures.length - 1)));
  const figureUrl = $derived(figures.length ? `data:image/png;base64,${figures[figureIndex]}` : '');
  const figuresVisible = $derived(session.figuresOpen && figures.length > 0);
  const chatOpen = $derived(chat.enabled && chat.tab === 'chat');
  /** Yazı boyutu düğmeleri açık sekmeye uygulanır. */
  const zoomName = $derived(chatOpen ? 'chat' : 'terminal');
  const budgetLeft = $derived(chat.quota ? Math.max(0, 100 - chat.quota.percentUsed) : null);
  const budgetTitle = $derived.by(() => {
    const q = chat.quota;
    if (!q) return '';
    return (
      (q.loggedIn ? '' : 'Giriş yapmadan kullanılan deneme bütçesi. ') +
      `Son ${q.windowHours} saatte bütçenin %${q.percentUsed}'i kullanıldı (${formatTokens(q.used)} / ${formatTokens(q.budget)} birim).` +
      (q.resetText ? ` Yer açılmaya başlaması: ~${q.resetText}.` : '') +
      (q.loggedIn ? '' : ' Giriş yapınca daha büyük bir bütçe.')
    );
  });

  onMount(() => {
    terminal.attach(output);
    terminal.onRedraw = () => {
      inputValue = '';
      if (findOpen) search();
    };
    // Program çalışmaya başlayınca (Çalıştır, Ctrl+Enter) çıktı görünsün diye terminal sekmesine dönülür
    terminal.onRunning = () => {
      chat.showTab('terminal');
      queueMicrotask(() => input?.focus());
    };
  });
  onDestroy(() => terminal.attach(null));

  // Grafik paneli açılıp kapanınca ayırıcının sınırları yeniden hesaplansın
  $effect(() => {
    void figuresVisible;
    requestAnimationFrame(refreshSplitters);
  });

  export function focus() {
    if (chatOpen) (terminalPane.querySelector('.chat-input') as HTMLElement | null)?.focus();
    else if (!input.disabled) input.focus();
    else output.focus();
  }

  export function contains(element: Element | null): boolean {
    return !!element && terminalPane.contains(element);
  }

  function onInputKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (terminal.sendLine(inputValue)) inputValue = '';
    } else if (e.key === 'd' && e.ctrlKey) {
      e.preventDefault(); // tarayıcının yer imi kısayolu yerine EOF
      terminal.sendEof();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const value = terminal.browseHistory(e.key === 'ArrowUp' ? -1 : 1);
      if (value !== null) {
        inputValue = value;
        queueMicrotask(() => input.setSelectionRange(value.length, value.length));
      }
    }
  }

  // ------------------------------------------------------------------
  // Çıktıyı kopyala / .txt olarak indir
  // ------------------------------------------------------------------

  async function copyOutput() {
    const text = terminal.plainText();
    if (!text) return notify('Kopyalanacak çıktı yok.', 'info');
    try {
      await navigator.clipboard.writeText(text);
      notify('Terminal çıktısı panoya kopyalandı.', 'success');
    } catch {
      notify('Panoya kopyalanamadı.', 'error');
    }
  }

  function saveOutput() {
    const text = terminal.plainText();
    if (!text) return notify('İndirilecek çıktı yok.', 'info');
    saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), downloadName(workspaceName() || 'terminal') + '-cikti.txt');
  }

  // ------------------------------------------------------------------
  // Çıktıda arama. Eşleşmeler "CSS Custom Highlight" ile boyanır (metne dokunulmaz, HTML eklenmez).
  // Bu özellik yoksa yalnızca seçili eşleşme metin seçimi olarak gösterilir.
  // ------------------------------------------------------------------

  const MAX_MATCHES = 2000;
  const canHighlight = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
  let findOpen = $state(false);
  let findQuery = $state('');
  let matches: Range[] = [];
  let matchIndex = $state(-1);
  let matchCount = $state(0);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  function clearHighlights() {
    if (canHighlight) {
      CSS.highlights.delete('oc-find');
      CSS.highlights.delete('oc-find-current');
    }
  }

  function search() {
    terminal.flush();
    matches = [];
    matchIndex = -1;
    clearHighlights();
    const query = findQuery.toLocaleLowerCase('tr');
    if (query) {
      // Her <span> tek bir metin düğümü içerir
      const walker = document.createTreeWalker(output, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode()) && matches.length < MAX_MATCHES) {
        const textNode = node as Text;
        const text = textNode.data.toLocaleLowerCase('tr');
        let at = text.indexOf(query);
        while (at >= 0 && matches.length < MAX_MATCHES) {
          const range = document.createRange();
          range.setStart(textNode, at);
          range.setEnd(textNode, at + query.length);
          matches.push(range);
          at = text.indexOf(query, at + query.length);
        }
      }
    }
    matchCount = matches.length;
    if (canHighlight && matches.length) CSS.highlights.set('oc-find', new Highlight(...matches));
    if (matches.length) goTo(matches.length - 1); // en sondaki (en yeni) eşleşmeden başla
  }

  function goTo(index: number) {
    if (!matches.length) return;
    matchIndex = (index + matches.length) % matches.length;
    const range = matches[matchIndex]!;
    if (canHighlight) CSS.highlights.set('oc-find-current', new Highlight(range));
    else {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    // Eşleşme görünür olsun (yalnızca terminal kaydırılır, sayfa değil)
    const box = range.getBoundingClientRect();
    const view = output.getBoundingClientRect();
    if (box.top < view.top + 8 || box.bottom > view.bottom - 8) output.scrollTop += box.top - view.top - output.clientHeight / 2;
  }

  const findCountText = $derived(
    !findQuery ? '' : !matchCount ? 'Sonuç yok' : `${matchIndex + 1} / ${matchCount}${matchCount >= MAX_MATCHES ? '+' : ''}`,
  );

  function openFind() {
    findOpen = true;
    queueMicrotask(() => {
      findInput.focus();
      findInput.select();
      if (findQuery) search();
    });
  }

  function closeFind() {
    findOpen = false;
    matches = [];
    matchCount = 0;
    clearHighlights();
    if (!input.disabled) input.focus();
  }

  function onFindKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(searchTimer);
      if (!matches.length || matchIndex < 0) search();
      else goTo(matchIndex + (e.shiftKey ? -1 : 1));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeFind();
    }
  }

  function onPaneKey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      openFind();
    }
  }

  // ------------------------------------------------------------------
  // Grafikler
  // ------------------------------------------------------------------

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

<section class="ide-side" class:has-figures={figuresVisible} id="sidePane" aria-label="Terminal ve grafikler" bind:this={sidePane}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="terminal" class:is-chat={chatOpen} id="terminalPane" bind:this={terminalPane} style:--term-scale={zoom.terminal} onkeydown={onPaneKey}>
    <div class="pane-bar terminal-bar">
      <div class="pane-tabs" role="tablist" aria-label="Alt panel">
        <button type="button" role="tab" id="tabTerminal" class="pane-tab" class:is-active={!chatOpen} aria-selected={!chatOpen} aria-controls="terminalOutput" onclick={() => chat.showTab('terminal')}>Terminal</button>
        {#if chat.enabled}
          <button type="button" role="tab" id="tabChat" class="pane-tab" class:is-active={chatOpen} aria-selected={chatOpen} aria-controls="chatPanel" onclick={() => chat.showTab('chat')}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>AI Chat
          </button>
        {/if}
      </div>
      <span class="terminal-meta">
        {#each ['status', 'exit', 'duration', 'compile'] as const as name (name)}
          {@const badge = session.badges[name]}
          {#if badge}<span class="badge {badge[1]}">{badge[0]}</span>{/if}
        {/each}
      </span>
      {#if chatOpen && budgetLeft !== null}
        <!-- AI Chat açıkken: kalan bütçe (yüzde) -->
        <span class="chat-usage" class:is-low={budgetLeft <= 10} role="status" title={budgetTitle}>Bütçe %{budgetLeft}</span>
      {/if}
      <span class="pane-spacer"></span>
      {#if !session.figuresOpen && figures.length && !chatOpen}
        <button type="button" class="btn btn-sm btn-ghost" onclick={() => (session.figuresOpen = true)}>Grafikleri göster</button>
      {/if}
      <span class="term-tools">
        <button type="button" class="icon-btn" title="Çıktıda ara (Ctrl+F)" aria-label="Çıktıda ara" onclick={() => (findOpen ? closeFind() : openFind())}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
        </button>
        <button type="button" class="icon-btn" title="Çıktıyı kopyala" aria-label="Çıktıyı kopyala" onclick={copyOutput}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
        </button>
        <button type="button" class="icon-btn" title="Çıktıyı .txt olarak indir" aria-label="Çıktıyı .txt olarak indir" onclick={saveOutput}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M5 21h14" /></svg>
        </button>
      </span>
      <div class="pane-zoom" role="group" aria-label={chatOpen ? 'AI Chat yazı boyutu' : 'Terminal yazı boyutu'}>
        <button type="button" class="zoom-btn" title="Küçült (Ctrl+-)" aria-label="Yazıyı küçült" onclick={() => changeZoom(zoomName, -1)}>A−</button>
        <button type="button" class="zoom-value" title="Varsayılan boyut (Ctrl+0)" onclick={() => changeZoom(zoomName, 0)}>{Math.round(zoom[zoomName] * 100)}%</button>
        <button type="button" class="zoom-btn" title="Büyüt (Ctrl++)" aria-label="Yazıyı büyüt" onclick={() => changeZoom(zoomName, 1)}>A+</button>
      </div>
    </div>

    <div class="terminal-find" class:no-match={!!findQuery && !matchCount} hidden={!findOpen}>
      <input
        bind:this={findInput}
        bind:value={findQuery}
        oninput={() => {
          clearTimeout(searchTimer);
          searchTimer = setTimeout(search, 120);
        }}
        onkeydown={onFindKey}
        type="text"
        class="terminal-find-input"
        placeholder="Çıktıda ara"
        aria-label="Terminal çıktısında ara"
        autocomplete="off"
        spellcheck="false"
      />
      <span class="terminal-find-count" role="status">{findCountText}</span>
      <button type="button" class="icon-btn" title="Önceki (Shift+Enter)" aria-label="Önceki eşleşme" disabled={matchCount < 2} onclick={() => goTo(matchIndex - 1)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6" /></svg>
      </button>
      <button type="button" class="icon-btn" title="Sonraki (Enter)" aria-label="Sonraki eşleşme" disabled={matchCount < 2} onclick={() => goTo(matchIndex + 1)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <button type="button" class="icon-btn" title="Kapat (Esc)" aria-label="Aramayı kapat" onclick={closeFind}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18" /><path d="M6 6l12 12" /></svg>
      </button>
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <pre
      bind:this={output}
      id="terminalOutput"
      class="terminal-output"
      aria-live="polite"
      tabindex="0"
      onclick={() => {
        // Terminale tıklayınca girdi kutusuna odaklan (metin seçilmiyorsa)
        if (!input.disabled && !window.getSelection()?.toString()) input.focus();
      }}></pre>
    <WrittenFilesCard {session} />
    <div class="terminal-input-row">
      <span class="terminal-prompt" aria-hidden="true">&gt;</span>
      <input
        bind:this={input}
        bind:value={inputValue}
        onkeydown={onInputKey}
        type="text"
        class="terminal-input"
        disabled={!running || session.eofSent}
        autocomplete="off"
        spellcheck="false"
        maxlength="4096"
        placeholder="Program çalışırken girdi yazıp Enter'a basın"
        aria-label="Terminal girdisi"
      />
      <button type="button" class="btn btn-sm btn-ghost terminal-eof" disabled={!running || session.eofSent} title="Girdiyi bitir (Ctrl+D)" onclick={() => terminal.sendEof()}>EOF</button>
    </div>
    {#if chat.enabled}<ChatPanel />{/if}
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex (sürüklenebilir ayırıcı klavyeyle de kullanılır) -->

  <div
    class="splitter splitter-y"
    role="separator"
    tabindex="0"
    aria-orientation="horizontal"
    aria-label="Terminal ile grafik paneli arasındaki ayırıcı"
    aria-controls="terminalPane"
    use:splitter={{ container: () => sidePane, axis: 'y', variable: '--split-y', defaultPercent: 50, min: 140 }}
  ></div>

  <!-- Grafik paneli: program PNG ürettiğinde açılır; görsel panele sığacak şekilde ölçeklenir -->
  <div class="figure-pane" id="figurePane">
    <div class="pane-bar">
      <span class="pane-title">Grafikler</span>
      {#if figures.length > 1}
        <div class="figure-tabs" role="group" aria-label="Grafik seçimi">
          {#each figures as _figure, index (index)}
            <button type="button" class="figure-tab" title="Grafik {index + 1}" aria-pressed={index === figureIndex} onclick={() => (session.figureIndex = index)}>{index + 1}</button>
          {/each}
        </div>
      {/if}
      <a class="btn btn-sm btn-ghost ms-auto" href={figureUrl || '#top'} download="grafik-{figureIndex + 1}.png">PNG indir</a>
      <button type="button" class="btn btn-sm btn-ghost" title="Grafiği tam ekran açar (grafiğe çift tıklamak da açar)" onclick={openFullscreen}>Tam ekran</button>
      <button type="button" class="btn btn-sm btn-ghost" onclick={() => (session.figuresOpen = false)}>Gizle</button>
    </div>
    <div class="figure-view">
      {#if figureUrl}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <img src={figureUrl} alt="Grafik {figureIndex + 1}" title="Tam ekran için çift tıklayın" ondblclick={openFullscreen} />
      {/if}
    </div>
  </div>
</section>

<FigureViewer bind:this={viewer} />
