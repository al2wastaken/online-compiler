<script lang="ts">
  // Dosyalar paneli: açık workspace'in dosyaları, klasörler açılıp kapanan bir ağaç olarak.
  // Ana dosya dışındaki dosyalar ve klasörler yeniden adlandırılır / silinir.
  // Bilgisayardan sürüklenen dosya ve klasörler panele (veya bir klasör satırına) bırakılınca yüklenir.
  import { MAX_FOLDER_DEPTH, baseName, folderOf, parentFolders, type SourceFile } from '@oc/shared';
  import { untrack } from 'svelte';
  import PanelHeader from '../dock/PanelHeader.svelte';
  import { uploadDropped } from '../file-actions.ts';
  import { displayName, entryName, foldersOf, isNotesWorkspace, workspaces } from '../workspaces.svelte.ts';
  import ItemIcon from './ItemIcon.svelte';
  import { keepVisible } from './keep-visible.ts';

  interface Props {
    onselect: (name: string) => void;
    /** folder: dosyanın konacağı klasör ("" = kök). */
    oncreate: (folder?: string) => void;
  }
  let { onselect, oncreate }: Props = $props();

  type Row =
    | { kind: 'folder'; path: string; depth: number; open: boolean; count: number }
    | { kind: 'file'; file: SourceFile; depth: number };

  let list: HTMLUListElement | undefined = $state();
  const active = $derived(workspaces.active);
  /** Not workspace'i: "dosya" yerine "not" denir, uzantılar gizlenir. */
  const notes = $derived(isNotesWorkspace(active));
  /** Kapalı klasörler (workspace anahtarı → yollar); yalnızca bu sayfada tutulur. */
  let collapsed = $state<Record<string, string[]>>({});
  /** Bilgisayardan dosya sürükleniyor ve panelin üzerinde; dropFolder: bırakılacak klasör ("" = kök). */
  let dropping = $state(false);
  let dropFolder = $state('');
  /** İç içe öğelere girip çıkarken dragleave yanlışlıkla bitirmesin diye sayaç. */
  let dragDepth = 0;

  const rows = $derived.by((): Row[] => {
    const ws = active;
    if (!ws) return [];
    const closed = new Set(collapsed[ws.key] ?? []);
    const folders = foldersOf(ws, workspaces.emptyFolders[ws.key] ?? []);
    const entry = entryName(ws);
    const out: Row[] = [];
    // Ana dosya her zaman en üstte (program ondan başlar); sonra klasörler, sonra dosyalar
    const main = ws.files.find((f) => f.name === entry);
    if (main) out.push({ kind: 'file', file: main, depth: 0 });
    const walk = (parent: string, depth: number) => {
      for (const path of folders.filter((f) => folderOf(f) === parent)) {
        const open = !closed.has(path);
        const count = ws.files.filter((f) => f.name.startsWith(path + '/')).length;
        out.push({ kind: 'folder', path, depth, open, count });
        if (open) walk(path, depth + 1);
      }
      for (const file of ws.files) if (file !== main && folderOf(file.name) === parent) out.push({ kind: 'file', file, depth });
    };
    walk('', 0);
    return out;
  });

  function setOpen(path: string, open: boolean) {
    const ws = active;
    if (!ws) return;
    const current = collapsed[ws.key] ?? [];
    collapsed[ws.key] = open ? current.filter((p) => p !== path) : [...current.filter((p) => p !== path), path];
  }

  // Açık dosyanın klasörleri açılsın ve satırı görünür kalsın
  $effect(() => {
    const ws = active;
    const file = ws?.activeFile ?? '';
    // Yalnızca açık dosya değişince: kullanıcı sonradan o klasörü kapatabilsin
    untrack(() => {
      if (!ws || !file.includes('/')) return;
      const parents = new Set(parentFolders(file));
      const current = collapsed[ws.key];
      if (current?.some((p) => parents.has(p))) collapsed[ws.key] = current.filter((p) => !parents.has(p));
    });
    queueMicrotask(() => keepVisible(list, list?.querySelector('.is-active')));
  });

  async function newFolder(parent = '') {
    const path = await workspaces.createFolder(parent);
    if (path) setOpen(parent, true);
  }

  /** Klasör satırında ok tuşları: sağ açar, sol kapatır. */
  function onFolderKey(e: KeyboardEvent, row: Extract<Row, { kind: 'folder' }>) {
    if (e.key === 'ArrowRight' && !row.open) {
      e.preventDefault();
      setOpen(row.path, true);
    } else if (e.key === 'ArrowLeft' && row.open) {
      e.preventDefault();
      setOpen(row.path, false);
    }
  }

  function carriesFiles(e: DragEvent): boolean {
    return !!active && !!e.dataTransfer?.types.includes('Files');
  }
  /** Fare hangi klasör satırının (veya o klasördeki bir dosyanın) üzerindeyse oraya bırakılır. */
  function targetOf(e: DragEvent): string {
    const row = (e.target as Element | null)?.closest?.<HTMLElement>('[data-folder]');
    return row?.dataset.folder ?? '';
  }
  function onDragEnter(e: DragEvent) {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    dropping = true;
  }
  function onDragOver(e: DragEvent) {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
    dropFolder = targetOf(e);
  }
  function onDragLeave(e: DragEvent) {
    if (!carriesFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropping = false;
  }
  function onDrop(e: DragEvent) {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    dropping = false;
    const target = targetOf(e);
    if (target) setOpen(target, true);
    void uploadDropped(e.dataTransfer!, target);
  }
</script>

<section
  class="ide-list-pane"
  class:is-drop-target={dropping}
  aria-label={notes ? 'Notlar' : 'Dosyalar'}
  ondragenter={onDragEnter}
  ondragover={onDragOver}
  ondragleave={onDragLeave}
  ondrop={onDrop}
>
  <PanelHeader panel="files" class="sidebar-head">
    <span class="pane-spacer"></span>
    <span class="sidebar-head-actions">
      <button type="button" class="icon-btn" title="Yeni klasör" aria-label="Yeni klasör" disabled={!active} onclick={() => void newFolder()}>
        <ItemIcon name="new-folder" />
      </button>
      <button type="button" class="icon-btn" title={notes ? 'Yeni not' : 'Yeni dosya'} aria-label={notes ? 'Yeni not' : 'Yeni dosya'} disabled={!active} onclick={() => oncreate()}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </span>
  </PanelHeader>
  <ul class="sidebar-list" class:has-folders={rows.some((r) => r.kind === 'folder')} id="fileList" role="tree" aria-label="Dosyalar" bind:this={list}>
    {#if active}
      {@const entry = entryName(active)}
      {#each rows as row (row.kind === 'folder' ? 'd:' + row.path : row.file)}
        {#if row.kind === 'folder'}
          <li
            class="sidebar-item tree-folder"
            class:is-drop-folder={dropping && dropFolder === row.path}
            role="treeitem"
            aria-expanded={row.open}
            aria-selected="false"
            data-folder={row.path}
            style="--depth: {row.depth}"
          >
            <button
              type="button"
              class="sidebar-item-main"
              title={row.path}
              onclick={() => setOpen(row.path, !row.open)}
              onkeydown={(e) => onFolderKey(e, row)}
            >
              <svg class="tree-chevron" class:is-open={row.open} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
                ><path d="M9 6l6 6-6 6" /></svg
              >
              <svg class="tree-folder-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"
                ><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></svg
              >
              <span class="item-name">{baseName(row.path)}</span>
              {#if row.count === 0}<span class="item-tag">boş</span>{/if}
            </button>
            <span class="item-actions">
              <button type="button" class="icon-btn" title={notes ? 'Bu klasörde yeni not' : 'Bu klasörde yeni dosya'} aria-label="Yeni dosya: {row.path}" onclick={() => oncreate(row.path)}><ItemIcon name="new-file" /></button>
              {#if row.path.split('/').length < MAX_FOLDER_DEPTH}
                <button type="button" class="icon-btn" title="Bu klasörde yeni klasör" aria-label="Yeni klasör: {row.path}" onclick={() => void newFolder(row.path)}><ItemIcon name="new-folder" /></button>
              {/if}
              <button type="button" class="icon-btn" title="Yeniden adlandır: {row.path}" aria-label="Yeniden adlandır: {row.path}" onclick={() => void workspaces.renameFolder(active, row.path)}><ItemIcon name="rename" /></button>
              <button type="button" class="icon-btn" title="Sil: {row.path}" aria-label="Sil: {row.path}" onclick={() => void workspaces.deleteFolder(active, row.path)}><ItemIcon name="remove" /></button>
            </span>
          </li>
        {:else}
          {@const file = row.file}
          <li
            class="sidebar-item"
            class:is-entry={file.name === entry}
            class:is-active={file.name === active.activeFile}
            role="treeitem"
            aria-selected={file.name === active.activeFile}
            data-folder={folderOf(file.name) || undefined}
            style="--depth: {row.depth}"
          >
            <button
              type="button"
              class="sidebar-item-main"
              title={displayName(active, file.name)}
              aria-current={file.name === active.activeFile ? 'true' : undefined}
              onclick={() => onselect(file.name)}
            >
              <span class="item-name" class:item-file={!notes}>{displayName(active, baseName(file.name))}</span>
              {#if file.name === entry}<span class="item-tag">ana dosya</span>{/if}
            </button>
            {#if file.name !== entry}
              <span class="item-actions">
                <button type="button" class="icon-btn" title="Yeniden adlandır veya taşı: {displayName(active, file.name)}" aria-label="Yeniden adlandır: {displayName(active, file.name)}" onclick={() => workspaces.renameFile(active, file)}><ItemIcon name="rename" /></button>
                <button type="button" class="icon-btn" title="Sil: {displayName(active, file.name)}" aria-label="Sil: {displayName(active, file.name)}" onclick={() => void workspaces.deleteFile(active, file)}><ItemIcon name="remove" /></button>
              </span>
            {/if}
          </li>
        {/if}
      {/each}
    {:else if workspaces.loaded}
      <li class="sidebar-empty">Açık çalışma ortamı yok.</li>
    {/if}
  </ul>
  {#if dropping}
    <div class="files-drop-hint" aria-hidden="true">
      {dropFolder ? `Bırakın, "${dropFolder}" klasörüne yüklensin` : "Dosya veya klasörleri bırakın, bu çalışma ortamına yüklensin"}
      {#if notes}<br /><small>Metin dosyaları not olarak eklenir.</small>{/if}
    </div>
  {/if}
</section>
