<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { enterItem, fadeBackdrop, slideDrawer } from '../motion.ts';
  import { session } from '../session.svelte.ts';
  import { catalog, languageById } from './catalog.svelte.ts';
  import {
    chat,
    formatTokens,
    NOTE_SUGGESTIONS,
    SQL_SUGGESTIONS,
    SUGGESTIONS,
    type ChatBlock,
    type ChatMessage,
  } from './chat.svelte.ts';
  import ChatSidebar from './ChatSidebar.svelte';
  import { collapsedDiff } from './diff.ts';
  import GuestBudgetCard from './GuestBudgetCard.svelte';
  import ModelPicker, { providerName } from './ModelPicker.svelte';
  import { dock } from './dock/dock.svelte.ts';
  import PanelHeader from './dock/PanelHeader.svelte';
  import { changeZoom, zoom } from './layout.svelte.ts';
  import Markdown from './Markdown.svelte';
  import { notify } from './ui.svelte.ts';
  import { displayName, isNotesWorkspace, workspaces } from './workspaces.svelte.ts';

  // AI Chat paneli. Durum ve sunucu iletişimi chat.svelte.ts'te; burada yalnızca
  // çizim var. Yapay zekâdan gelen her metin düz metin olarak yazılır.

  let log: HTMLDivElement;
  let input: HTMLTextAreaElement;
  let paneEl: HTMLElement | undefined = $state();
  /** Kullanıcı yukarı kaydırmadıysa yeni içerik gelince en alta kaydırılır. */
  let stick = true;
  /** Panel genişliği >= 520 px mi (genişse solda liste, darsa çekmece). */
  let wide = $state(false);
  let sidebarOpen = $state(true);
  let drawerOpen = $state(false);
  let renamingHead = $state(false);
  let headTitleValue = $state('');
  let headInput: HTMLInputElement | undefined = $state();
  /** Son kullanıcı mesajı düzenleniyorsa: indeksi ve taslak metni. */
  let editingMsgIndex = $state<number | null>(null);
  let editingMsgText = $state('');
  let copiedMsgIndex = $state<number | null>(null);
  let copyMsgTimer: ReturnType<typeof setTimeout> | undefined;

  const ws = $derived(workspaces.active);
  /** Not workspace'i: metinler ve öneriler notlara göre. */
  const notes = $derived(isNotesWorkspace(ws));
  const sqlMode = $derived(!!ws && languageById(ws.languageId)?.kind === 'sql');
  const visible = $derived(dock.isShown('chat'));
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
  const liveHere = $derived(
    !!chat.job && !!ws && chat.job.workspaceKey === ws.key && chat.job.conversationId === chat.conversationId,
  );
  const quotaEmpty = $derived(!!chat.quota?.message);
  // Menüdeki seçim: kayıtlı model listede yoksa ilk model (ModelPicker ile aynı kural)
  const selectedModel = $derived(chat.quota?.models.find((m) => m.id === chat.model) ?? chat.quota?.models[0]);
  const lastUserIndex = $derived.by(() => {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i]?.role === 'user') return i;
    }
    return -1;
  });
  const lastModelIndex = $derived.by(() => {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i]?.role === 'model') return i;
    }
    return -1;
  });

  // Açık dosya değişince açık dosya bağlam çipi tekrar etkin olsun
  $effect(() => {
    void ws?.activeFile;
    chat.includeActiveFile = true;
  });

  // Yazma kutusu içerikle büyüsün (en fazla 180 px)
  function autoGrow() {
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  }
  $effect(() => {
    void chat.draft;
    queueMicrotask(autoGrow);
  });

  async function copyMessage(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      copiedMsgIndex = index;
      clearTimeout(copyMsgTimer);
      copyMsgTimer = setTimeout(() => {
        if (copiedMsgIndex === index) copiedMsgIndex = null;
      }, 1500);
    } catch {
      notify('Panoya kopyalanamadı.', 'error');
    }
  }

  function insertCode(code: string) {
    if (!chat.onInsertCode) return;
    chat.onInsertCode(code);
    notify('Kod editöre eklendi (Ctrl+Z ile geri alınabilir).', 'info');
  }

  // Açık workspace değişince (veya ilk kez kaydedilince) o workspace'in sohbetleri yüklenir
  $effect(() => {
    void chat.sync(ws);
  });

  // Sekme açılınca veya sohbet değişince en alta in ve yazı kutusuna odaklan
  $effect(() => {
    void chat.conversationId;
    if (!visible) return;
    stick = true;
    queueMicrotask(() => {
      log.scrollTop = log.scrollHeight;
      if (!input.disabled) input.focus();
    });
  });

  let observer: MutationObserver | undefined;
  let resizeObserver: ResizeObserver | undefined;
  onMount(() => {
    if (chat.enabled) void chat.loadQuota();
    observer = new MutationObserver(() => {
      if (stick) log.scrollTop = log.scrollHeight;
    });
    observer.observe(log, { childList: true, subtree: true, characterData: true });
    if (paneEl && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width ?? 0;
        wide = width >= 520;
        if (wide) drawerOpen = false;
      });
      resizeObserver.observe(paneEl);
    }
  });
  onDestroy(() => {
    observer?.disconnect();
    resizeObserver?.disconnect();
    chat.dispose();
  });

  function toggleHistory() {
    if (wide) sidebarOpen = !sidebarOpen;
    else drawerOpen = !drawerOpen;
  }

  async function startHeadRename() {
    const conv = chat.activeConversation;
    if (!conv || chat.busy) return;
    renamingHead = true;
    headTitleValue = conv.title;
    await tick();
    headInput?.focus();
    headInput?.select();
  }

  async function commitHeadRename() {
    if (!renamingHead) return;
    renamingHead = false;
    const conv = chat.activeConversation;
    if (conv) await chat.renameConversation(conv, headTitleValue);
  }

  function onKey(e: KeyboardEvent) {
    // Enter gönderir, Shift+Enter yeni satır
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void chat.send();
    }
  }

  /** Mesajın gösterilecek blokları: kayıtlı adımlar, yoksa düşünce + cevap. */
  function blocksOf(m: ChatMessage): ChatBlock[] {
    const steps = m.steps?.length ? m.steps : null;
    if (!steps) {
      const blocks: ChatBlock[] = [];
      if (m.thought) blocks.push({ type: 'thought', text: m.thought });
      blocks.push({ type: 'text', text: m.text || '' });
      return blocks;
    }
    if (!steps.some((b) => b.type === 'text') && m.text && !m.text.startsWith('⚠')) {
      return [...steps, { type: 'text', text: m.text }];
    }
    return steps;
  }

  function footOf(m: ChatMessage): { text: string; title: string } | null {
    const meta: string[] = [];
    if (m.modelLabel) meta.push(m.modelLabel);
    const t = m.tokens;
    if (t && (t.input || t.output)) {
      meta.push(formatTokens(t.input + t.output + t.thoughts) + ' token');
      const budget = chat.quota?.budget;
      if (t.units && budget) {
        const percent = (t.units * 100) / budget;
        meta.push(`bütçenin %${percent < 1 ? percent.toFixed(1).replace('.', ',') : Math.round(percent)}'i`);
      }
    }
    if (!meta.length) return null;
    return {
      text: meta.join(' · '),
      title: `Girdi ${t?.input ?? 0}, çıktı ${t?.output ?? 0}, düşünme ${t?.thoughts ?? 0} token; ${t?.units ?? 0} bütçe birimi`,
    };
  }

  const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
  const TOOL_ICONS: Record<string, string> = { write: '✎', delete: '🗑', run: '▶', ok: '✓', error: '✗' };
  const STATUS_LABELS: Record<string, string> = { added: 'yeni', modified: 'değişti', deleted: 'silinecek' };
</script>

{#snippet blocks(list: ChatBlock[], live: boolean)}
  {#each list as block, index (index)}
    {@const last = index === list.length - 1}
    {#if block.type === 'thought'}
      <details class="chat-thought" open={live && last}>
        <summary>{live && last ? 'Düşünüyor… ' : 'Düşünme süreci '}({wordCount(block.text)} kelime)</summary>
        <div class="chat-thought-body"><Markdown text={block.text} /></div>
      </details>
    {:else if block.type === 'text'}
      {#if block.text.trim()}<div class="chat-md"><Markdown text={block.text} oninsert={chat.onInsertCode ? insertCode : undefined} /></div>{/if}
    {:else if block.type === 'tool'}
      {@const status = block.status || 'ok'}
      <div class="chat-tool is-{status}">
        <div class="chat-tool-line">
          <span class="chat-tool-icon" class:is-active={status === 'run' && live && last}>{TOOL_ICONS[status] ?? '•'}</span>
          <span>{block.text}</span>
        </div>
        {#if block.detail}
          <details class="chat-tool-detail" open={status === 'error'}>
            <summary>Ayrıntı</summary>
            <pre>{block.detail}</pre>
          </details>
        {/if}
      </div>
    {:else}
      <div class={block.type === 'error' ? 'chat-error' : 'chat-info'}>{block.text}</div>
    {/if}
  {/each}
{/snippet}

{#snippet changesCard(m: ChatMessage)}
  {@const changes = m.changes ?? []}
  <div class="chat-changes" class:is-applied={m.applied === true} class:is-rejected={m.applied === false} use:enterItem={{ y: 6, scale: 0.985 }}>
    <div class="chat-changes-head">
      <span class="chat-changes-title">Önerilen değişiklikler ({changes.length} dosya)</span>
      <span class="chat-changes-actions">
        {#if m.applied === true}
          <span class="chat-changes-state">Uygulandı ✓</span>
          {#if chat.hasUndo(m)}<button type="button" class="btn btn-sm btn-ghost" onclick={() => chat.revert(m)}>Geri al</button>{/if}
        {:else if m.applied === false}
          <span class="chat-changes-state">Uygulanmadı</span>
          <button type="button" class="btn btn-sm btn-ghost" onclick={() => void chat.apply(m)}>Yine de uygula</button>
        {:else}
          <button type="button" class="btn btn-sm btn-ghost" onclick={() => chat.setApplied(m, false)}>Reddet</button>
          <button type="button" class="btn btn-sm btn-primary" onclick={() => void chat.apply(m)}>Uygula</button>
        {/if}
      </span>
    </div>
    {#each changes as change, index (change.name)}
      {@const diff = collapsedDiff(change.before ?? '', change.content ?? '')}
      <details class="chat-file" open={m.applied !== true && changes.length <= 2 && index === 0}>
        <summary>
          <code>{change.name}</code>
          <span class="chat-file-tag is-{change.status}">{STATUS_LABELS[change.status] ?? change.status}</span>
          <span class="chat-file-stats">+{diff.added} −{diff.removed}</span>
        </summary>
        <pre class="chat-diff">{#each diff.lines as line, i (i)}<span class="diff-line is-{line.type}">{line.text}</span>{/each}</pre>
      </details>
    {/each}
  </div>
{/snippet}

<section class="chat-pane" id="chatPanel" aria-label="AI Chat" bind:this={paneEl}>
  <PanelHeader panel="chat" class="terminal-bar">
    <span class="pane-spacer"></span>
    <div class="pane-zoom" role="group" aria-label="AI Chat yazı boyutu">
      <button type="button" class="zoom-btn" title="Küçült (Ctrl+-)" aria-label="Yazıyı küçült" onclick={() => changeZoom('chat', -1)}>A−</button>
      <button type="button" class="zoom-value" title="Varsayılan boyut (Ctrl+0)" onclick={() => changeZoom('chat', 0)}>{Math.round(zoom.chat * 100)}%</button>
      <button type="button" class="zoom-btn" title="Büyüt (Ctrl++)" aria-label="Yazıyı büyüt" onclick={() => changeZoom('chat', 1)}>A+</button>
    </div>
  </PanelHeader>
<div class="chat-shell" style:--chat-scale={zoom.chat}>
  {#if wide && sidebarOpen}
    <ChatSidebar />
  {/if}
  {#if !wide && drawerOpen}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="chat-drawer-backdrop" use:fadeBackdrop onclick={() => (drawerOpen = false)}></div>
    <div class="chat-drawer" use:slideDrawer={{ from: 'left' }}>
      <ChatSidebar closable onclose={() => (drawerOpen = false)} onpick={() => (drawerOpen = false)} />
    </div>
  {/if}
<div class="chat">
  <div class="chat-head">
    <button
      type="button"
      class="btn btn-sm btn-ghost chat-history-btn"
      class:is-active={wide ? sidebarOpen : drawerOpen}
      title="Sohbet geçmişi"
      aria-expanded={wide ? sidebarOpen : drawerOpen}
      onclick={toggleHistory}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
        ><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg
      >Geçmiş
    </button>
    {#if renamingHead}
      <input
        bind:this={headInput}
        bind:value={headTitleValue}
        type="text"
        maxlength="120"
        class="chat-head-input"
        aria-label="Sohbet başlığı"
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void commitHeadRename();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            renamingHead = false;
          }
        }}
        onblur={() => void commitHeadRename()}
      />
    {:else if chat.activeConversation}
      <button
        type="button"
        class="chat-head-title"
        title="Başlığı değiştirmek için tıklayın"
        disabled={chat.busy}
        onclick={() => void startHeadRename()}>{chat.activeConversation.title}</button
      >
    {:else}
      <span class="chat-head-title is-empty">Yeni sohbet</span>
    {/if}
    <button
      type="button"
      class="btn btn-sm btn-ghost"
      title="Yeni sohbet başlat (Ctrl+Shift+L)"
      disabled={!ws || chat.busy || chat.conversationId === null}
      onclick={() => {
        void chat.select(null);
        input.focus();
      }}>Yeni sohbet</button
    >
  </div>

  <div class="chat-log" aria-live="polite" bind:this={log} onscroll={() => (stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80)}>
    {#if chat.loadNotice}
      <p class="chat-empty">{chat.loadNotice}</p>
    {:else if !chat.messages.length && !liveHere}
      <div class="chat-empty">
        <p class="chat-empty-title">{ws ? 'Bu çalışma ortamı hakkında sor' : 'Önce bir çalışma ortamı seç'}</p>
        {#if ws}
          <p>
            {#if notes}
              Yapay zekâ bu çalışma ortamındaki notları okur; özetler, açıklar, çalışma soruları hazırlar ve istersen notları
              düzenler. Değişiklikler önce fark olarak gösterilir, "Uygula" demeden notlar değişmez.
            {:else if sqlMode}
              Yapay zekâ bu çalışma ortamının .sql dosyalarını görür; sorguları açıklar, hata bulur, SQL yazar ve
              veritabanının bir kopyasında dener (asıl veritabanın değişmez). Dosya değişiklikleri önce fark olarak
              gösterilir, "Uygula" demeden çalışma ortamı değişmez.
            {:else}
              Yapay zekâ bu çalışma ortamının dosyalarını görür; kodu açıklar, hata bulur, kod yazar ve yazdığını çalıştırıp dener.
              Dosya değişiklikleri önce fark olarak gösterilir, "Uygula" demeden çalışma ortamı değişmez.
            {/if}
          </p>
          <div class="chat-chips">
            {#each notes ? NOTE_SUGGESTIONS : sqlMode ? SQL_SUGGESTIONS : SUGGESTIONS as text (text)}
              <button
                type="button"
                class="chat-chip"
                onclick={() => {
                  chat.draft = text;
                  input.focus();
                }}>{text}</button
              >
            {/each}
          </div>
          {#if !session.user}
            <p class="chat-empty-note">
              Giriş yapmadan küçük bir deneme bütçen var ve sohbetler yalnızca bu tarayıcıda saklanır. <a href="/giris">Giriş yap</a>
            </p>
          {/if}
          <p class="chat-empty-note">
            Mesajlar ve çalışma ortamı dosyaları seçili modelin sağlayıcısına ({providerName(selectedModel?.provider)}) gönderilir;
            gizli bilgi paylaşma.
          </p>
        {/if}
      </div>
    {:else}
      {#each chat.messages as m, index (index)}
        {#if m.role === 'user'}
          <div class="chat-msg is-user" use:enterItem={{ y: 6 }}>
            {#if editingMsgIndex === index}
              <div class="chat-msg-edit">
                <textarea
                  class="chat-input"
                  rows="3"
                  bind:value={editingMsgText}
                  maxlength={catalog.limits.aiMaxMessage}
                  aria-label="Mesajı düzenle"
                ></textarea>
                <div class="chat-msg-edit-actions">
                  <button type="button" class="btn btn-sm btn-ghost" onclick={() => (editingMsgIndex = null)}>Vazgeç</button>
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    disabled={!editingMsgText.trim() || chat.busy || quotaEmpty}
                    onclick={() => {
                      const next = editingMsgText;
                      editingMsgIndex = null;
                      void chat.editAndResend(index, next);
                    }}>Gönder</button
                  >
                </div>
              </div>
            {:else}
              <div class="chat-bubble">{m.text}</div>
              {#if index === lastUserIndex && !chat.busy && !quotaEmpty}
                <div class="chat-msg-actions is-user">
                  <button
                    type="button"
                    class="chat-msg-btn"
                    onclick={() => {
                      editingMsgIndex = index;
                      editingMsgText = m.text;
                    }}>Düzenle</button
                  >
                </div>
              {/if}
            {/if}
          </div>
        {:else}
          {@const foot = footOf(m)}
          <div class="chat-msg is-model" use:enterItem={{ y: 8 }}>
            {@render blocks(blocksOf(m), false)}
            {#if m.changes?.length}{@render changesCard(m)}{/if}
            <div class="chat-msg-footer-row">
              <div class="chat-msg-actions">
                {#if m.text}
                  <button type="button" class="chat-msg-btn" onclick={() => void copyMessage(m.text, index)}>
                    {copiedMsgIndex === index ? 'Kopyalandı ✓' : 'Kopyala'}
                  </button>
                {/if}
                {#if index === lastModelIndex && !chat.busy && !quotaEmpty}
                  <button type="button" class="chat-msg-btn" onclick={() => void chat.regenerate()}>Yeniden üret</button>
                {/if}
              </div>
              {#if foot}<div class="chat-msg-foot" title={foot.title}>{foot.text}</div>{/if}
            </div>
          </div>
        {/if}
      {/each}
      {#if liveHere && chat.job}
        <div class="chat-msg is-model is-live" use:enterItem={{ y: 6 }}>
          <div class="chat-msg-head">
            <span class="chat-spinner"></span>
            {chat.job.blocks.length ? ' Yapay zekâ çalışıyor…' : ' Yapay zekâ düşünüyor…'}
          </div>
          {@render blocks(chat.job.blocks, true)}
        </div>
      {/if}
    {/if}
  </div>

  {#if chat.quota && !chat.quota.loggedIn}
    <GuestBudgetCard quota={chat.quota} />
  {/if}

  <div class="chat-compose">
    {#if ws}
      <div class="chat-ctx-chips">
        {#if ws.activeFile}
          {#if chat.includeActiveFile}
            <span class="chat-ctx-chip">
              <span>{notes ? 'açık not' : 'açık dosya'}: <code>{displayName(ws, ws.activeFile)}</code></span>
              <button type="button" class="chat-ctx-x" aria-label="Açık dosya bağlamını kaldır" onclick={() => (chat.includeActiveFile = false)}>×</button>
            </span>
          {:else}
            <button type="button" class="chat-ctx-chip is-off" onclick={() => (chat.includeActiveFile = true)}>+ {ws.activeFile}</button>
          {/if}
        {/if}
        {#if chat.selection && chat.includeSelection}
          <span class="chat-ctx-chip is-selection">
            <span>seçim ({chat.selection.lines} satır)</span>
            <button type="button" class="chat-ctx-x" aria-label="Seçili kod bağlamını kaldır" onclick={() => (chat.includeSelection = false)}>×</button>
          </span>
        {/if}
      </div>
    {/if}
    <textarea
      bind:this={input}
      bind:value={chat.draft}
      oninput={autoGrow}
      onkeydown={onKey}
      class="chat-input"
      rows="2"
      spellcheck="true"
      maxlength={catalog.limits.aiMaxMessage}
      disabled={!ws}
      aria-label="AI Chat mesajı"
      placeholder={notes
        ? 'Notların hakkında sor, özetlet veya düzenlet… (Enter gönderir, Shift+Enter yeni satır)'
        : sqlMode
          ? 'Tabloları, sorguları sor veya SQL yazdır… (Enter gönderir, Shift+Enter yeni satır)'
          : 'Kodu sor, hata buldur veya yazdır… (Enter gönderir, Shift+Enter yeni satır)'}
    ></textarea>
    <div class="chat-compose-bar">
      <ModelPicker models={chat.quota?.models ?? []} value={chat.model} onchange={(id) => chat.setModel(id)} />
      {#if budgetLeft !== null}
        <span class="chat-usage" class:is-low={budgetLeft <= 10} role="status" title={budgetTitle}>Bütçe %{budgetLeft}</span>
      {/if}
      {#if quotaEmpty && chat.quota?.loggedIn}
        <span class="chat-hint is-error">{chat.quota?.message}</span>
      {:else if chat.sendError || chat.quotaError}
        <span class="chat-hint is-error">{chat.sendError || chat.quotaError}</span>
      {:else}
        <span class="chat-hint">{chat.busy ? 'Yapay zekâ çalışıyor…' : ''}</span>
      {/if}
      {#if chat.busy}
        <button type="button" class="btn btn-sm btn-ghost" onclick={() => chat.stop()}>Durdur</button>
      {:else}
        <button type="button" class="btn btn-sm btn-primary" disabled={quotaEmpty || !ws || !chat.draft.trim()} onclick={() => chat.send()}>Gönder</button>
      {/if}
    </div>
  </div>
</div>
</div>
</section>
