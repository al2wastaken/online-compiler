<script lang="ts">
  // Karşılama ekranı: "Merhaba, bugün ne üzerinde çalışıyorsun?" + workspace'siz genel AI sohbeti,
  // Yeni workspace, Zip'ten aç, Devam et kartı, dil kısayolları, son workspace'ler ve son genel sohbetler.
  import SponsorCard from '../components/SponsorCard.svelte';
  import { unzipSync } from 'fflate';
  import { onMount } from 'svelte';
  import { enterItem, staggerChildren } from '../motion.ts';
  import { session } from '../session.svelte.ts';
  import { catalog, languageById } from './catalog.svelte.ts';
  import { formatShortDate } from './chat-helpers.ts';
  import { chat, type ChatBlock, type ChatMessage } from './chat.svelte.ts';
  import GuestBudgetCard from './GuestBudgetCard.svelte';
  import Markdown from './Markdown.svelte';
  import ModelPicker from './ModelPicker.svelte';
  import { notify } from './ui.svelte.ts';
  import { generalChat, openIde } from './welcome.svelte.ts';
  import { workspaces, type Workspace } from './workspaces.svelte.ts';

  let zipInput: HTMLInputElement;
  let textarea: HTMLTextAreaElement | undefined = $state();
  let chatLog: HTMLDivElement | undefined = $state();

  const greetingName = $derived(session.user?.username ? `, ${session.user.username}` : '');
  const recentWorkspaces = $derived(workspaces.list.slice(0, 6));
  const lastWorkspace = $derived(workspaces.active ?? workspaces.list[0] ?? null);
  const budgetLeft = $derived(chat.quota ? Math.max(0, 100 - chat.quota.percentUsed) : null);
  const quotaEmpty = $derived(!!chat.quota?.message);

  onMount(() => {
    if (chat.enabled) {
      if (!chat.quota) void chat.loadQuota();
      void generalChat.loadRecent();
    }
  });

  // Oturum sonradan gelirse son genel sohbetleri yükle
  $effect(() => {
    if (session.loaded && chat.enabled) {
      void generalChat.loadRecent();
    }
  });

  // Yeni mesaj / blok gelince sohbeti en alta kaydır
  $effect(() => {
    void generalChat.messages.length;
    void generalChat.job?.blocks.length;
    if (chatLog) {
      queueMicrotask(() => {
        if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
      });
    }
  });

  function autoGrow() {
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 180) + 'px';
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void generalChat.send();
    }
  }

  async function createNewWorkspace() {
    if (await workspaces.create()) openIde();
  }

  function quickStartLanguage(languageId: number) {
    if (workspaces.createQuickLanguage(languageId)) openIde();
  }

  function openWorkspace(ws: Workspace) {
    workspaces.select(ws);
    openIde();
  }

  async function onZipSelected() {
    const file = zipInput.files?.[0];
    zipInput.value = '';
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const unpacked = unzipSync(bytes);
      const entries = Object.entries(unpacked).map(([name, data]) => ({ name, bytes: data }));
      const before = workspaces.list.length;
      await workspaces.importZip(file.name, entries);
      if (workspaces.list.length > before) openIde();
    } catch (error) {
      notify('Zip açılamadı: ' + (error as Error).message, 'error');
    }
  }

  function blocksOf(m: ChatMessage): ChatBlock[] {
    const steps = m.steps?.length ? m.steps : null;
    if (!steps) {
      const list: ChatBlock[] = [];
      if (m.thought) list.push({ type: 'thought', text: m.thought });
      list.push({ type: 'text', text: m.text || '' });
      return list;
    }
    if (!steps.some((b) => b.type === 'text') && m.text && !m.text.startsWith('⚠')) {
      return [...steps, { type: 'text', text: m.text }];
    }
    return steps;
  }

  const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
  const TOOL_ICONS: Record<string, string> = { write: '✎', delete: '🗑', run: '▶', ok: '✓', error: '✗' };
</script>

{#snippet renderBlocks(list: ChatBlock[], live: boolean)}
  {#each list as block, index (index)}
    {@const last = index === list.length - 1}
    {#if block.type === 'thought'}
      <details class="chat-thought" open={live && last}>
        <summary>{live && last ? 'Düşünüyor… ' : 'Düşünme süreci '}({wordCount(block.text)} kelime)</summary>
        <div class="chat-thought-body"><Markdown text={block.text} /></div>
      </details>
    {:else if block.type === 'text'}
      {#if block.text.trim()}<div class="chat-md"><Markdown text={block.text} /></div>{/if}
    {:else if block.type === 'tool'}
      {@const status = block.status || 'ok'}
      <div class="chat-tool is-{status}">
        <div class="chat-tool-line">
          <span class="chat-tool-icon">{TOOL_ICONS[status] ?? '•'}</span>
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

{#snippet workspaceCard(m: ChatMessage)}
  {@const p = m.proposedWorkspace}
  {#if p}
    <div class="ws-proposal-card" class:is-applied={m.applied === true} class:is-rejected={m.applied === false} use:enterItem={{ y: 6, scale: 0.985 }}>
      <div class="ws-proposal-head">
        <div>
          <div class="ws-proposal-title">{p.name}</div>
          <div class="ws-proposal-meta">{p.languageName} · {p.files.length} dosya</div>
        </div>
        <div class="ws-proposal-actions">
          {#if m.applied === true}
            <span class="chat-changes-state">Oluşturuldu ✓</span>
          {:else if m.applied === false}
            <span class="chat-changes-state">Yok sayıldı</span>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              disabled={generalChat.creatingWorkspace}
              onclick={() => void generalChat.acceptWorkspace(m)}>Yine de oluştur</button
            >
          {:else}
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              disabled={generalChat.creatingWorkspace}
              onclick={() => generalChat.dismissWorkspace(m)}>Yok say</button
            >
            <button
              type="button"
              class="btn btn-sm btn-primary"
              disabled={generalChat.creatingWorkspace}
              onclick={() => void generalChat.acceptWorkspace(m)}>{generalChat.creatingWorkspace ? 'Oluşturuluyor…' : "Workspace'i oluştur"}</button
            >
          {/if}
        </div>
      </div>
      <div class="ws-proposal-files">
        {#each p.files as file, i (file.name)}
          <details class="ws-proposal-file" open={i === 0 && p.files.length <= 2}>
            <summary><code>{file.name}</code></summary>
            <pre><code>{file.content}</code></pre>
          </details>
        {/each}
      </div>
    </div>
  {/if}
{/snippet}

<input type="file" class="visually-hidden" accept=".zip,application/zip" tabindex="-1" aria-hidden="true" bind:this={zipInput} onchange={onZipSelected} />

<div class="welcome-page" class:is-chat={generalChat.active}>
  {#if generalChat.active}
    <div class="welcome-chat-shell" use:enterItem={{ y: 8, scale: 0.99, duration: 0.2 }}>
      <div class="welcome-chat-bar">
        <button type="button" class="btn btn-sm btn-ghost" onclick={() => generalChat.reset()}>← Karşılama</button>
        <span class="welcome-chat-label">Genel sohbet</span>
        <span class="pane-spacer"></span>
        {#if lastWorkspace}
          <button type="button" class="btn btn-sm btn-ghost" onclick={openIde}>Editöre dön</button>
        {/if}
        <button type="button" class="btn btn-sm btn-ghost" disabled={generalChat.busy} onclick={() => generalChat.reset()}>Yeni sohbet</button>
      </div>

      <div class="welcome-chat-log" bind:this={chatLog} aria-live="polite">
        {#if generalChat.loadNotice}
          <p class="chat-empty">{generalChat.loadNotice}</p>
        {:else}
          {#each generalChat.messages as m, index (index)}
            {#if m.role === 'user'}
              <div class="chat-msg is-user" use:enterItem={{ y: 6 }}><div class="chat-bubble">{m.text}</div></div>
            {:else}
              <div class="chat-msg is-model" use:enterItem={{ y: 8 }}>
                {@render renderBlocks(blocksOf(m), false)}
                {#if m.proposedWorkspace}{@render workspaceCard(m)}{/if}
              </div>
            {/if}
          {/each}
          {#if generalChat.job}
            <div class="chat-msg is-model is-live" use:enterItem={{ y: 6 }}>
              <div class="chat-msg-head">
                <span class="chat-spinner"></span>
                {generalChat.job.blocks.length ? ' Yapay zekâ çalışıyor…' : ' Yapay zekâ düşünüyor…'}
              </div>
              {@render renderBlocks(generalChat.job.blocks, true)}
            </div>
          {/if}
        {/if}
      </div>

      <div class="welcome-chat-compose">
        {#if chat.quota && !chat.quota.loggedIn}
          <GuestBudgetCard quota={chat.quota} />
        {/if}
        <div class="welcome-compose-box">
          <textarea
            bind:this={textarea}
            bind:value={generalChat.draft}
            oninput={autoGrow}
            onkeydown={onKey}
            rows="2"
            maxlength={catalog.limits.aiMaxMessage}
            class="welcome-textarea"
            aria-label="Genel sohbet mesajı"
            placeholder="Bir şey sor veya bir proje başlatmak istediğini söyle…"
          ></textarea>
          <div class="welcome-compose-bar">
            <ModelPicker models={chat.quota?.models ?? []} value={chat.model} onchange={(id) => chat.setModel(id)} />
            {#if budgetLeft !== null}
              <span class="welcome-budget" class:is-low={budgetLeft <= 10}>Bütçe %{budgetLeft}</span>
            {/if}
            {#if generalChat.sendError}
              <span class="welcome-err">{generalChat.sendError}</span>
            {/if}
            <span class="pane-spacer"></span>
            {#if generalChat.busy}
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => generalChat.stop()}>Durdur</button>
            {:else}
              <button type="button" class="btn btn-sm btn-primary" disabled={quotaEmpty || !generalChat.draft.trim()} onclick={() => generalChat.send()}>Gönder</button>
            {/if}
          </div>
        </div>
      </div>
    </div>
  {:else}
    <div class="welcome-home" use:staggerChildren={{ y: 10, step: 0.035 }}>
      <h1 class="welcome-heading">Merhaba{greetingName}, bugün ne üzerinde çalışıyorsun?</h1>

      {#if chat.enabled}
        <div class="welcome-compose-wrap">
          {#if chat.quota && !chat.quota.loggedIn}
            <GuestBudgetCard quota={chat.quota} />
          {/if}
          <div class="welcome-compose-box">
            <textarea
              bind:this={textarea}
              bind:value={generalChat.draft}
              oninput={autoGrow}
              onkeydown={onKey}
              rows="3"
              maxlength={catalog.limits.aiMaxMessage}
              class="welcome-textarea"
              aria-label="Yapay zekâya sor"
              placeholder="Bir soru sor, algoritma tartış ya da 'Python ile sayı tahmin oyunu yapalım' de…"
            ></textarea>
            <div class="welcome-compose-bar">
              <ModelPicker models={chat.quota?.models ?? []} value={chat.model} onchange={(id) => chat.setModel(id)} />
              {#if budgetLeft !== null}
                <span class="welcome-budget" class:is-low={budgetLeft <= 10}>Bütçe %{budgetLeft}</span>
              {/if}
              {#if generalChat.sendError}
                <span class="welcome-err">{generalChat.sendError}</span>
              {/if}
              <span class="pane-spacer"></span>
              <button type="button" class="btn btn-sm btn-primary" disabled={quotaEmpty || !generalChat.draft.trim()} onclick={() => generalChat.send()}>Gönder</button>
            </div>
          </div>
        </div>
      {/if}

      <div class="welcome-actions">
        <button type="button" class="btn btn-primary" onclick={() => void createNewWorkspace()}>Yeni workspace</button>
        <button type="button" class="btn btn-ghost" onclick={() => zipInput.click()}>Zip'ten aç</button>
      </div>

      {#if lastWorkspace}
        {@const lang = languageById(lastWorkspace.languageId)}
        <button type="button" class="welcome-continue" onclick={() => openWorkspace(lastWorkspace)}>
          <div class="welcome-continue-left">
            <span class="welcome-continue-kicker">Devam et</span>
            <span class="welcome-continue-name">{lastWorkspace.name}</span>
            <span class="welcome-continue-meta">{lang?.name ?? ''} · {lastWorkspace.files.length} dosya</span>
          </div>
          <span class="welcome-continue-arrow" aria-hidden="true">→</span>
        </button>
      {/if}

      {#if catalog.languages.length}
        <section class="welcome-section" aria-label="Hızlı başla">
          <h2 class="welcome-section-title">Hızlı başla</h2>
          <div class="welcome-langs">
            {#each catalog.languages as lang (lang.id)}
              <button type="button" class="welcome-lang-btn" onclick={() => quickStartLanguage(lang.id)}>{lang.name}</button>
            {/each}
          </div>
        </section>
      {/if}

      {#if recentWorkspaces.length > 0}
        <section class="welcome-section" aria-label="Son workspace'ler">
          <h2 class="welcome-section-title">Son workspace'ler</h2>
          <div class="welcome-cards">
            {#each recentWorkspaces as ws (ws.key)}
              {@const lang = languageById(ws.languageId)}
              <button type="button" class="welcome-card" onclick={() => openWorkspace(ws)}>
                <span class="welcome-card-title">{ws.name}</span>
                <span class="welcome-card-meta">{lang?.name ?? ''} · {ws.files.length} dosya</span>
              </button>
            {/each}
          </div>
        </section>
      {/if}

      {#if generalChat.conversations.length > 0}
        <section class="welcome-section" aria-label="Son genel sohbetler">
          <h2 class="welcome-section-title">Son genel sohbetler</h2>
          <div class="welcome-chat-list">
            {#each generalChat.conversations as conv (conv.id)}
              <button type="button" class="welcome-chat-item" onclick={() => void generalChat.open(conv)}>
                <span class="welcome-chat-item-title">{conv.title}</span>
                <span class="welcome-chat-item-date">{formatShortDate(conv.updated)}</span>
              </button>
            {/each}
          </div>
        </section>
      {/if}

      <SponsorCard compact />
    </div>
  {/if}
</div>
