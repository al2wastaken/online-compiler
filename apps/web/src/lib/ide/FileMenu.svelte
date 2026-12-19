<script lang="ts">
  // Araç çubuğundaki "Dosya" menüsü: yeni dosya / klasör, yükleme (dosya / klasör), indirme (dosya / zip),
  // zip'ten workspace ve tüm workspace'lerin yedeği; SQL çalışma ortamında veritabanını indirme / yükleme / sıfırlama
  // ve hazır örnek veritabanı (Northwind).
  // İşlemler file-actions.ts ve databases.svelte.ts'te.
  import {
    downloadActiveFile,
    downloadBackup,
    downloadWorkspaceZip,
    importZipFile,
    uploadFolder,
  } from './file-actions.ts';
  import { languageById } from './catalog.svelte.ts';
  import { databases, SAMPLE_DATABASES } from './databases.svelte.ts';
  import { askConfirm } from './ui.svelte.ts';
  import ToolbarMenu from './ToolbarMenu.svelte';
  import { extensionsText, workspaces } from './workspaces.svelte.ts';

  interface Props {
    oncreate: () => void;
  }
  let { oncreate }: Props = $props();

  let fileInput: HTMLInputElement;
  let folderInput: HTMLInputElement;
  let zipInput: HTMLInputElement;
  let databaseInput: HTMLInputElement;

  const active = $derived(workspaces.active);
  /** Dosya seçme penceresi yalnızca dilin izin verdiği uzantıları önersin. */
  const accept = $derived(active ? extensionsText(languageById(active.languageId)).replace(/ /g, '') : '');
  const sqlMode = $derived(!!active && languageById(active.languageId)?.kind === 'sql');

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

  function onDatabase() {
    const file = databaseInput.files?.[0];
    databaseInput.value = '';
    const ws = workspaces.active;
    if (file && ws) void replaceDatabase(file, ws);
  }

  async function replaceDatabase(file: File, ws: NonNullable<typeof active>) {
    const ok = await askConfirm({
      title: 'Veritabanı değiştirilsin mi?',
      message: `"${ws.name}" çalışma ortamının veritabanı "${file.name}" ile değiştirilecek; şimdiki tablolar silinir.`,
      confirmText: 'Değiştir',
      danger: true,
    });
    if (ok) await databases.upload(ws, file);
  }

  async function installSample(sample: string) {
    const ws = workspaces.active;
    if (!ws) return;
    const current = await databases.load(ws).catch(() => null);
    const ok =
      !current ||
      (await askConfirm({
        title: 'Veritabanı değiştirilsin mi?',
        message: `"${ws.name}" çalışma ortamının veritabanı ${SAMPLE_DATABASES[sample]} örneğiyle değiştirilecek; şimdiki tablolar silinir.`,
        confirmText: 'Değiştir',
        danger: true,
      }));
    if (ok) await databases.installSample(ws, sample);
  }

  async function resetDatabase() {
    const ws = workspaces.active;
    if (!ws) return;
    const ok = await askConfirm({
      title: 'Veritabanı sıfırlansın mı?',
      message: `"${ws.name}" çalışma ortamının veritabanındaki tüm tablolar ve kayıtlar silinecek. Bu işlem geri alınamaz.`,
      confirmText: 'Sıfırla',
      danger: true,
    });
    if (ok) await databases.reset(ws);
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
<input type="file" class="visually-hidden" accept=".db,.sqlite,.sqlite3,.db3" tabindex="-1" aria-hidden="true" bind:this={databaseInput} onchange={onDatabase} />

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
    {#if sqlMode}
      <div class="oc-menu-sep" role="separator"></div>
      <div class="oc-menu-heading">Veritabanı</div>
      <button
        type="button"
        role="menuitem"
        class="oc-menu-item"
        title="Çalışma ortamının kalıcı veritabanını SQLite dosyası (.db) olarak indirir; DB Browser for SQLite gibi programlarla açılır"
        onclick={() => choose(() => active && void databases.download(active))}
      >
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Veritabanını indir (.db)</span>
      </button>
      <button
        type="button"
        role="menuitem"
        class="oc-menu-item"
        title="Bilgisayardaki bir SQLite veritabanını (.db, .sqlite; en fazla 2 MB) bu çalışma ortamının veritabanı yapar. SQL dökümü (.sql) için Dosya yükle'yi kullanıp dosyayı çalıştırın."
        onclick={() => choose(() => databaseInput.click())}
      >
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Veritabanı yükle (.db)…</span>
      </button>
      {#each Object.entries(SAMPLE_DATABASES) as [sample, title] (sample)}
        <button
          type="button"
          role="menuitem"
          class="oc-menu-item"
          title="Hazır örnek veritabanını bu çalışma ortamına yükler: müşteriler, siparişler, ürünler, çalışanlar (13 tablo, 16 görünüm)"
          onclick={() => choose(() => void installSample(sample))}
        >
          <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">{title} örneğini yükle…</span>
        </button>
      {/each}
      <button
        type="button"
        role="menuitem"
        class="oc-menu-item"
        title="Tüm tabloları ve kayıtları siler; veritabanı boş başlar"
        onclick={() => choose(() => void resetDatabase())}
      >
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Veritabanını sıfırla…</span>
      </button>
    {/if}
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
