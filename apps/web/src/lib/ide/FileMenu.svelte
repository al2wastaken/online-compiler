<script lang="ts">
  // Araç çubuğundaki "Dosya" menüsü: yeni dosya / klasör, yükleme (dosya / klasör), indirme (dosya / zip),
  // zip'ten workspace ve tüm workspace'lerin yedeği. İşlemler file-actions.ts'te.
  import {
    downloadActiveFile,
    downloadBackup,
    downloadWorkspaceZip,
    importZipFile,
    uploadFolder,
  } from './file-actions.ts';
  import { languageById } from './catalog.svelte.ts';
  import ToolbarMenu from './ToolbarMenu.svelte';
  import { extensionsText, workspaces } from './workspaces.svelte.ts';

  interface Props {
    oncreate: () => void;
  }
  let { oncreate }: Props = $props();

  let fileInput: HTMLInputElement;
  let folderInput: HTMLInputElement;
  let zipInput: HTMLInputElement;

  const active = $derived(workspaces.active);
  /** Dosya seçme penceresi yalnızca dilin izin verdiği uzantıları önersin. */
  const accept = $derived(active ? extensionsText(languageById(active.languageId)).replace(/ /g, '') : '');

  /** Kısayollar (Ctrl+O) de buradan açar. */
  export function openUpload() {
    if (workspaces.active) fileInput.click();
  }

  function onFiles() {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    if (files.length) void workspaces.upload(files);
  }

  function onFolder() {
    const files = [...(folderInput.files ?? [])];
    folderInput.value = '';
    uploadFolder(files);
  }

  function onZip() {
    const file = zipInput.files?.[0];
    zipInput.value = '';
    if (file) void importZipFile(file);
  }
</script>

<input type="file" class="visually-hidden" multiple {accept} tabindex="-1" aria-hidden="true" bind:this={fileInput} onchange={onFiles} />
<input type="file" class="visually-hidden" webkitdirectory tabindex="-1" aria-hidden="true" bind:this={folderInput} onchange={onFolder} />
<input type="file" class="visually-hidden" accept=".zip,application/zip" tabindex="-1" aria-hidden="true" bind:this={zipInput} onchange={onZip} />

<ToolbarMenu label="Dosya">
  {#snippet children(choose)}
    <button type="button" role="menuitem" class="oc-menu-item" disabled={!active} onclick={() => choose(oncreate)}>
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Yeni dosya…</span><span class="oc-menu-key">Alt+N</span>
    </button>
    <button type="button" role="menuitem" class="oc-menu-item" disabled={!active} onclick={() => choose(() => void workspaces.createFolder())}>
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Yeni klasör…</span>
    </button>
    <div class="oc-menu-sep" role="separator"></div>
    <div class="oc-menu-heading">Yükle</div>
    <button
      type="button"
      role="menuitem"
      class="oc-menu-item"
      title="Bilgisayardaki dosyaları açık çalışma ortamına ekler (Dosyalar paneline sürükleyip bırakabilirsiniz)"
      disabled={!active}
      onclick={() => choose(() => fileInput.click())}
    >
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Dosya yükle…</span><span class="oc-menu-key">Ctrl+O</span>
    </button>
    <button
      type="button"
      role="menuitem"
      class="oc-menu-item"
      title="Bir klasörü içindekilerle birlikte açık çalışma ortamına klasör olarak ekler"
      disabled={!active}
      onclick={() => choose(() => folderInput.click())}
    >
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Klasör yükle…</span>
    </button>
    <div class="oc-menu-sep" role="separator"></div>
    <div class="oc-menu-heading">İndir</div>
    <button type="button" role="menuitem" class="oc-menu-item" title="Editörde açık dosyayı indirir" disabled={!active} onclick={() => choose(downloadActiveFile)}>
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Dosyayı indir</span><span class="oc-menu-key">Ctrl+Shift+S</span>
    </button>
    <button
      type="button"
      role="menuitem"
      class="oc-menu-item"
      title="Açık çalışma ortamını .zip olarak indirir; dile göre requirements.txt, pom.xml / build.gradle, .csproj, Makefile veya package.json ve README.md eklenir"
      disabled={!active}
      onclick={() => choose(downloadWorkspaceZip)}
    >
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Çalışma ortamını zip olarak indir</span>
    </button>
    <div class="oc-menu-sep" role="separator"></div>
    <div class="oc-menu-heading">Çalışma ortamları</div>
    <button
      type="button"
      role="menuitem"
      class="oc-menu-item"
      title="Zip'teki dosyalardan yeni bir çalışma ortamı oluşturur; yedek zip'i ise içindeki tüm çalışma ortamlarını geri yükler"
      onclick={() => choose(() => zipInput.click())}
    >
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Zip'ten aç…</span>
    </button>
    <button
      type="button"
      role="menuitem"
      class="oc-menu-item"
      title="Tüm çalışma ortamlarını tek bir zip olarak indirir; aynı zip &quot;Zip'ten aç&quot; ile geri yüklenir"
      disabled={!workspaces.list.length}
      onclick={() => choose(downloadBackup)}
    >
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Tüm çalışma ortamlarını yedekle</span>
    </button>
  {/snippet}
</ToolbarMenu>
