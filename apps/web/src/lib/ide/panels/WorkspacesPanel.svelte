<script lang="ts">
  // Workspace'ler paneli: liste, yeni workspace (zip'ten açma Dosya menüsünde); satırda yeniden adlandır / kopyala / sil.
  import { languageById } from '../catalog.svelte.ts';
  import { databases } from '../databases.svelte.ts';
  import PanelHeader from '../dock/PanelHeader.svelte';
  import { workspaces, type Workspace } from '../workspaces.svelte.ts';
  import ItemIcon from './ItemIcon.svelte';
  import { keepVisible } from './keep-visible.ts';

  interface Props {
    oncreate: () => void;
    ondelete: (ws: Workspace) => void;
  }
  let { oncreate, ondelete }: Props = $props();

  let list: HTMLUListElement | undefined = $state();
  const active = $derived(workspaces.active);

  $effect(() => {
    void workspaces.activeKey;
    queueMicrotask(() => keepVisible(list, list?.querySelector('.is-active')));
  });

  /** Kopyala: SQL çalışma ortamında veritabanı da kopyalanır. */
  function copy(ws: Workspace) {
    const created = workspaces.copy(ws);
    if (created && languageById(ws.languageId)?.kind === 'sql') void databases.copy(ws, created);
  }
</script>

<section class="ide-list-pane" aria-label="Çalışma ortamları">
  <PanelHeader panel="workspaces" class="sidebar-head">
    <span class="pane-spacer"></span>
    <span class="sidebar-head-actions">
      <button type="button" class="icon-btn" title="Yeni çalışma ortamı" aria-label="Yeni çalışma ortamı" onclick={oncreate}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </span>
  </PanelHeader>
  <ul class="sidebar-list" id="workspaceList" bind:this={list}>
    {#each workspaces.list as ws (ws.key)}
      <li class="sidebar-item" class:is-active={ws === active}>
        <button type="button" class="sidebar-item-main" title={ws.name} aria-current={ws === active ? 'true' : undefined} onclick={() => workspaces.select(ws)}>
          <span class="item-name">{ws.name}</span>
          <span class="item-meta">{languageById(ws.languageId)?.name ?? 'Bilinmeyen dil'}</span>
        </button>
        <span class="item-actions">
          <button type="button" class="icon-btn" title="Yeniden adlandır: {ws.name}" aria-label="Yeniden adlandır: {ws.name}" onclick={() => workspaces.rename(ws)}><ItemIcon name="rename" /></button>
          <button type="button" class="icon-btn" title="Kopyasını oluştur: {ws.name}" aria-label="Kopyasını oluştur: {ws.name}" onclick={() => copy(ws)}><ItemIcon name="copy" /></button>
          <button type="button" class="icon-btn" title="Sil: {ws.name}" aria-label="Sil: {ws.name}" onclick={() => ondelete(ws)}><ItemIcon name="remove" /></button>
        </span>
      </li>
    {:else}
      {#if workspaces.loaded}<li class="sidebar-empty">Henüz çalışma ortamı yok.</li>{/if}
    {/each}
  </ul>
</section>
