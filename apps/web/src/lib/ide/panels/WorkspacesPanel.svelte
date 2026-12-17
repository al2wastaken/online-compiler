<script lang="ts">
  // Workspace'ler paneli: liste, yeni workspace, zip'ten workspace; satırda yeniden adlandır / kopyala / sil.
  import { unzipSync } from 'fflate';
  import { languageById } from '../catalog.svelte.ts';
  import PanelHeader from '../dock/PanelHeader.svelte';
  import { notify } from '../ui.svelte.ts';
  import { workspaces, type Workspace } from '../workspaces.svelte.ts';
  import ItemIcon from './ItemIcon.svelte';
  import { keepVisible } from './keep-visible.ts';

  interface Props {
    oncreate: () => void;
    ondelete: (ws: Workspace) => void;
  }
  let { oncreate, ondelete }: Props = $props();

  let list: HTMLUListElement | undefined = $state();
  let zipInput: HTMLInputElement;
  const active = $derived(workspaces.active);

  $effect(() => {
    void workspaces.activeKey;
    queueMicrotask(() => keepVisible(list, list?.querySelector('.is-active')));
  });

  async function onZipImport() {
    const file = zipInput.files?.[0];
    zipInput.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      notify(`"${file.name}" çok büyük (zip en fazla 5 MB olabilir).`, 'error');
      return;
    }
    try {
      const unzipped = unzipSync(new Uint8Array(await file.arrayBuffer()));
      const entries = Object.entries(unzipped).map(([name, bytes]) => ({ name, bytes }));
      await workspaces.importZip(file.name, entries);
    } catch (error) {
      notify(`"${file.name}" açılamadı: ${error instanceof Error ? error.message : 'bozuk zip'}`, 'error');
    }
  }
</script>

<section class="ide-list-pane" aria-label="Workspace'ler">
  <PanelHeader panel="workspaces" class="sidebar-head">
    <span class="pane-spacer"></span>
    <span class="sidebar-head-actions">
      <input type="file" class="visually-hidden" accept=".zip,application/zip" tabindex="-1" aria-hidden="true" bind:this={zipInput} onchange={onZipImport} />
      <button type="button" class="icon-btn" title="Zip'ten yeni workspace oluştur" aria-label="Zip'ten yeni workspace oluştur" onclick={() => zipInput.click()}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
          ><path d="M12 15V3" /><path d="M7 8l5-5 5 5" /><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></svg
        >
      </button>
      <button type="button" class="icon-btn" title="Yeni workspace" aria-label="Yeni workspace" onclick={oncreate}>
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
          <button type="button" class="icon-btn" title="Kopyasını oluştur: {ws.name}" aria-label="Kopyasını oluştur: {ws.name}" onclick={() => workspaces.copy(ws)}><ItemIcon name="copy" /></button>
          <button type="button" class="icon-btn" title="Sil: {ws.name}" aria-label="Sil: {ws.name}" onclick={() => ondelete(ws)}><ItemIcon name="remove" /></button>
        </span>
      </li>
    {:else}
      {#if workspaces.loaded}<li class="sidebar-empty">Henüz workspace yok.</li>{/if}
    {/each}
  </ul>
</section>
