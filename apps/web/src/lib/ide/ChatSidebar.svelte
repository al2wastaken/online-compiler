<script lang="ts">
  // AI Chat sohbet listesi (geniş panelde sol sütun, dar panelde açılır çekmece).
  // Tarih grupları (Sabitlenmiş, Bugün, Dün, Son 7 gün, Daha eski), arama, kapsam ve satır işlemleri.
  import { tick } from 'svelte';
  import { formatShortDate, groupConversations } from './chat-helpers.ts';
  import { chat, type Conversation } from './chat.svelte.ts';

  interface Props {
    /** Dar ekranda bir sohbet seçilince çekmeceyi kapatmak için. */
    onpick?: () => void;
    /** Çekmece modunda kapatma düğmesi gösterilsin mi. */
    closable?: boolean;
    onclose?: () => void;
  }
  let { onpick, closable = false, onclose }: Props = $props();

  let searchInput = $state(chat.searchQuery);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let editingId = $state<number | string | null>(null);
  let editValue = $state('');
  let editEl: HTMLInputElement | undefined = $state();

  const groups = $derived(groupConversations(chat.conversations));

  function onSearchInput() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      chat.setSearch(searchInput);
    }, 240);
  }

  function clearSearch() {
    clearTimeout(searchTimer);
    searchInput = '';
    chat.setSearch('');
  }

  async function startRename(conv: Conversation) {
    editingId = conv.id;
    editValue = conv.title;
    await tick();
    editEl?.focus();
    editEl?.select();
  }

  async function commitRename(conv: Conversation) {
    if (editingId !== conv.id) return;
    const value = editValue;
    editingId = null;
    await chat.renameConversation(conv, value);
  }

  function cancelRename() {
    editingId = null;
  }
</script>

<aside class="chat-sidebar" aria-label="Sohbet geçmişi">
  <div class="chat-sidebar-top">
    <div class="chat-search">
      <input
        type="search"
        class="chat-search-input"
        placeholder="Sohbetlerde ara…"
        aria-label="Sohbetlerde ara"
        bind:value={searchInput}
        oninput={onSearchInput}
      />
      {#if searchInput}
        <button type="button" class="chat-search-clear" aria-label="Aramayı temizle" onclick={clearSearch}>×</button>
      {/if}
    </div>
    {#if closable && onclose}
      <button type="button" class="icon-btn" title="Geçmişi kapat" aria-label="Geçmişi kapat" onclick={onclose}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
          ><path d="M18 6L6 18M6 6l12 12" /></svg
        >
      </button>
    {/if}
  </div>

  <div class="chat-scope" role="group" aria-label="Sohbet kapsamı">
    <button
      type="button"
      class="chat-scope-btn"
      class:is-active={chat.scope === 'workspace'}
      aria-pressed={chat.scope === 'workspace'}
      onclick={() => chat.setScope('workspace')}>Bu çalışma ortamı</button
    >
    <button
      type="button"
      class="chat-scope-btn"
      class:is-active={chat.scope === 'all'}
      aria-pressed={chat.scope === 'all'}
      onclick={() => chat.setScope('all')}>Tümü</button
    >
  </div>

  <div class="chat-sidebar-list">
    {#if chat.listLoading && !chat.conversations.length}
      <p class="chat-sidebar-empty">Yükleniyor…</p>
    {:else if !groups.length}
      <p class="chat-sidebar-empty">{chat.searchQuery.trim() ? 'Eşleşen sohbet yok.' : 'Henüz sohbet yok.'}</p>
    {:else}
      {#each groups as group (group.label)}
        <div class="chat-group-label">{group.label}</div>
        {#each group.items as conv (conv.id)}
          {@const active = conv.id === chat.conversationId}
          <div class="chat-conv-row" class:is-active={active}>
            {#if editingId === conv.id}
              <input
                bind:this={editEl}
                bind:value={editValue}
                type="text"
                maxlength="120"
                class="chat-conv-edit"
                aria-label="Sohbet başlığı"
                onkeydown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitRename(conv);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelRename();
                  }
                }}
                onblur={() => void commitRename(conv)}
              />
            {:else}
              <button
                type="button"
                class="chat-conv-main"
                disabled={chat.busy}
                onclick={() => {
                  chat.openConversation(conv);
                  onpick?.();
                }}
              >
                <span class="chat-conv-title">{conv.title}</span>
                <span class="chat-conv-meta">
                  {#if chat.scope === 'all' && conv.workspaceName}
                    <span class="chat-conv-ws">{conv.workspaceName}</span>
                    <span>·</span>
                  {/if}
                  <span>{formatShortDate(conv.updated)}</span>
                </span>
              </button>
              <span class="chat-conv-actions">
                <button
                  type="button"
                  class="chat-conv-act"
                  class:is-pinned={conv.pinned}
                  title={conv.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}
                  aria-label={conv.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}
                  onclick={() => void chat.togglePin(conv)}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill={conv.pinned ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
                    ><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></svg
                  >
                </button>
                <button
                  type="button"
                  class="chat-conv-act"
                  title="Yeniden adlandır"
                  aria-label="Yeniden adlandır"
                  onclick={() => void startRename(conv)}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
                    ><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" /></svg
                  >
                </button>
                <button
                  type="button"
                  class="chat-conv-act is-danger"
                  title="Sil"
                  aria-label="Sohbeti sil"
                  disabled={chat.busy}
                  onclick={() => void chat.deleteConversationById(conv)}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
                    ><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg
                  >
                </button>
              </span>
            {/if}
          </div>
        {/each}
      {/each}
      {#if chat.hasMore}
        <button
          type="button"
          class="btn btn-sm btn-ghost chat-load-more"
          disabled={chat.listLoading}
          onclick={() => void chat.refreshList(true)}>{chat.listLoading ? 'Yükleniyor…' : 'Daha fazla yükle'}</button
        >
      {/if}
    {/if}
  </div>
</aside>
