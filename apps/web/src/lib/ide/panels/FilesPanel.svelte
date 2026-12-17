<script lang="ts">
  // Dosyalar paneli: açık workspace'in dosyaları; ana dosya dışındakiler yeniden adlandırılır / silinir.
  import PanelHeader from '../dock/PanelHeader.svelte';
  import { entryName, workspaces } from '../workspaces.svelte.ts';
  import ItemIcon from './ItemIcon.svelte';
  import { keepVisible } from './keep-visible.ts';

  interface Props {
    onselect: (name: string) => void;
    oncreate: () => void;
  }
  let { onselect, oncreate }: Props = $props();

  let list: HTMLUListElement | undefined = $state();
  const active = $derived(workspaces.active);

  $effect(() => {
    void workspaces.activeKey;
    void active?.activeFile;
    queueMicrotask(() => keepVisible(list, list?.querySelector('.is-active')));
  });
</script>

<section class="ide-list-pane" aria-label="Dosyalar">
  <PanelHeader panel="files" class="sidebar-head">
    <span class="pane-spacer"></span>
    <button type="button" class="icon-btn" title="Yeni dosya" aria-label="Yeni dosya" disabled={!active} onclick={oncreate}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
    </button>
  </PanelHeader>
  <ul class="sidebar-list" id="fileList" bind:this={list}>
    {#if active}
      {@const entry = entryName(active)}
      {#each active.files as file (file)}
        <li class="sidebar-item" class:is-active={file.name === active.activeFile}>
          <button type="button" class="sidebar-item-main" aria-current={file.name === active.activeFile ? 'true' : undefined} onclick={() => onselect(file.name)}>
            <span class="item-name item-file">{file.name}</span>
            {#if file.name === entry}<span class="item-tag">ana dosya</span>{/if}
          </button>
          {#if file.name !== entry}
            <span class="item-actions">
              <button type="button" class="icon-btn" title="Yeniden adlandır: {file.name}" aria-label="Yeniden adlandır: {file.name}" onclick={() => workspaces.renameFile(active, file)}><ItemIcon name="rename" /></button>
              <button type="button" class="icon-btn" title="Sil: {file.name}" aria-label="Sil: {file.name}" onclick={() => void workspaces.deleteFile(active, file)}><ItemIcon name="remove" /></button>
            </span>
          {/if}
        </li>
      {/each}
    {:else if workspaces.loaded}
      <li class="sidebar-empty">Açık workspace yok.</li>
    {/if}
  </ul>
</section>
