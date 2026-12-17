<script lang="ts">
  // Kod editörü (IDE düzeni): üstte araç çubuğu; altında solda workspace kenar çubuğu, ortada editör, sağda terminal
  // ve grafik paneli. Geniş ekranda sayfa kaydırılmaz; paneller arasındaki ayırıcılar sürüklenerek boyutlandırılır.
  import { sourceExtension } from '@oc/shared';
  import { strToU8, unzipSync, zipSync } from 'fflate';
  import { onMount, untrack } from 'svelte';
  import { api, errorText } from '#lib/api.ts';
  import { session } from '#lib/session.svelte.ts';
  import { catalog, languageById, loadCatalog } from '#lib/ide/catalog.svelte.ts';
  import { chat } from '#lib/ide/chat.svelte.ts';
  import Editor from '#lib/ide/Editor.svelte';
  import { changeZoom, panel, savePanel, splitter, toggleWorkspacePanel, zoom, type ZoomTarget } from '#lib/ide/layout.svelte.ts';
  import ConfirmDialog from '#lib/ide/ConfirmDialog.svelte';
  import NameDialog from '#lib/ide/NameDialog.svelte';
  import { build as buildProjectFiles } from '#lib/ide/project-files.js';
  import QuickOpen from '#lib/ide/QuickOpen.svelte';
  import ShareDialog from '#lib/ide/ShareDialog.svelte';
  import { languagePage } from '#lib/seo/languages.ts';
  import { SITE_URL } from '#lib/seo/site.ts';
  import { replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { terminal } from '#lib/ide/terminal.svelte.ts';
  import TerminalPane from '#lib/ide/TerminalPane.svelte';
  import { downloadName, hideNotice, notice, notify, saveBlob } from '#lib/ide/ui.svelte.ts';
  import { copyFiles, entryName, extensionsText, findFile, workspaces, type Workspace } from '#lib/ide/workspaces.svelte.ts';

  let ide: HTMLDivElement;
  let ideMain: HTMLDivElement;
  let workArea: HTMLDivElement;
  let editorPane: HTMLElement;
  let editor: Editor | undefined = $state();
  let terminalPane: TerminalPane | undefined = $state();
  let quickOpen: QuickOpen;
  let shortcutsDialog: HTMLDialogElement;
  let fileInput: HTMLInputElement;
  let zipInput: HTMLInputElement;
  let workspaceList: HTMLUListElement | undefined = $state();
  let fileList: HTMLUListElement | undefined = $state();
  let loadError = $state('');
  let problems = $state({ count: 0, first: '' });
  let exampleId = $state('');

  const active = $derived(workspaces.active);
  const activeLanguage = $derived(active ? languageById(active.languageId) : undefined);
  const activeFile = $derived(active ? findFile(active, active.activeFile) : undefined);
  /** "Paylaş" penceresi açıkken paylaşılan workspace. */
  let shareTarget = $state<Workspace | null>(null);
  const running = $derived(!!terminal.current.socket);

  // Oturum bilgisi gelince (misafir mi, kullanıcı mı) diller ve workspace'ler yüklenir
  let started = false;
  $effect(() => {
    if (!session.loaded || started) return;
    started = true;
    void start();
  });

  onMount(() => {
    // Sayfadan ayrılırken bekleyen kayıtlar hemen gönderilsin
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      terminal.saveAll();
      if (workspaces.flushOnUnload()) e.preventDefault(); // kaydedilemeyen değişiklik var: tarayıcı onay sorsun
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    // Ctrl+tekerlek: preventDefault çağrılabilsin diye pasif olmayan dinleyici
    ide.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ide.removeEventListener('wheel', onWheel);
      window.removeEventListener('beforeunload', onBeforeUnload);
      // Başka bir sayfaya geçiliyor (Hesabım ...): kayıtlar gönderilsin, çalışan program durdurulsun
      terminal.saveAll();
      workspaces.flushOnUnload();
      terminal.runningSession()?.socket?.close();
    };
  });

  async function start() {
    // Kullanım ölçümü: editör açıldı (kişi başına günde tek satır; hata kullanıcıya gösterilmez)
    api.post('/api/visit').catch(() => {});
    try {
      await loadCatalog();
    } catch (error) {
      loadError = `Diller yüklenemedi: ${errorText(error)} Sayfayı yenileyin.`;
      return;
    }
    if (!catalog.languages.length) {
      loadError = 'Veritabanında etkin dil yok. Sunucuda seed çalıştırılmalı.';
      return;
    }
    terminal.info = (key) => {
      const ws = workspaces.byKey(key);
      return ws ? { name: ws.name, storeKey: workspaces.storageKeyOf(ws) } : null;
    };
    await workspaces.start(session.user);
    // Dil sayfasındaki "editörü aç" bağlantısı: /?dil=python
    const target = languagePage(page.url.searchParams.get('dil') ?? '');
    if (target) {
      workspaces.openLanguage(target.languageId);
      void replaceState('/', {});
    }
  }

  // Terminal açık workspace'in oturumunu göstersin; örnek listesi açık workspace'in dilini seçsin
  $effect(() => {
    const key = workspaces.activeKey;
    untrack(() => terminal.show(key));
  });
  $effect(() => {
    const languageId = active?.languageId;
    const example = catalog.languages.find((l) => l.id === languageId)?.examples[0];
    if (example) exampleId = String(example.id);
  });
  // Seçili satırlar listenin görünen kısmında kalsın
  $effect(() => {
    void workspaces.activeKey;
    void active?.activeFile;
    void panel.position;
    queueMicrotask(() => {
      keepVisible(workspaceList, workspaceList?.querySelector('.is-active'));
      keepVisible(fileList, fileList?.querySelector('.is-active'));
    });
  });

  /** Panel solda dururken liste dikey, üstte dururken yatay kayar (scrollIntoView sayfayı da kaydırabilir). */
  function keepVisible(list: HTMLElement | undefined, item: Element | null | undefined) {
    if (!list || !(item instanceof HTMLElement)) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top - 6;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 6;
    const left = item.offsetLeft;
    const right = left + item.offsetWidth;
    if (left < list.scrollLeft) list.scrollLeft = left - 6;
    else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 6;
  }

  // ------------------------------------------------------------------
  // Çalıştırma
  // ------------------------------------------------------------------

  function run() {
    if (running) return;
    const ws = workspaces.active;
    void terminal.run(ws ? { key: ws.key, name: ws.name, languageId: ws.languageId, files: copyFiles(ws.files) } : null);
  }

  // ------------------------------------------------------------------
  // Workspace ve dosya işlemleri
  // ------------------------------------------------------------------

  function selectWorkspace(ws: Workspace) {
    workspaces.select(ws);
  }

  function selectFile(name: string) {
    workspaces.selectFile(name);
    editor?.focus();
  }

  function deleteWorkspace(ws: Workspace) {
    void workspaces.remove(ws, (removed) => {
      terminal.remove(removed.key, workspaces.storageKeyOf(removed));
      chat.forgetWorkspace(workspaces.storageKeyOf(removed)); // sunucudaki sohbetler workspace ile birlikte silinir
      editor?.forget(removed.key);
    });
  }

  async function newWorkspace() {
    if (await workspaces.create()) editor?.focus();
  }

  async function newFile() {
    if (await workspaces.createFile()) editor?.focus();
  }

  function openExample() {
    const id = Number(exampleId);
    for (const language of catalog.languages) {
      const example = language.examples.find((e) => e.id === id);
      if (example) return workspaces.openExample(example, language);
    }
  }

  function onUpload() {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    if (files.length) void workspaces.upload(files);
  }

  function downloadFile() {
    if (!activeFile) return;
    saveBlob(new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' }), activeFile.name);
  }

  /** Workspace'in tüm dosyaları .zip olarak; dile göre requirements.txt, pom.xml, Makefile, README.md ... eklenir. */
  function downloadZip() {
    const ws = workspaces.active;
    if (!ws) return;
    const files = buildProjectFiles({ name: ws.name, mainFile: entryName(ws), files: ws.files });
    const entries: Record<string, Uint8Array> = {};
    for (const file of files) entries[file.name] = strToU8(file.content);
    const data = zipSync(entries, { level: 6 });
    saveBlob(new Blob([data.slice()], { type: 'application/zip' }), downloadName(ws.name) + '.zip');
  }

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

  function togglePosition() {
    panel.position = panel.position === 'top' ? 'side' : 'top';
    savePanel();
  }

  // ------------------------------------------------------------------
  // Kısayollar ve panel bazlı yakınlaştırma
  // ------------------------------------------------------------------

  function dialogOpen(): boolean {
    return !!document.querySelector('dialog[open]');
  }

  function isTyping(element: EventTarget | null): boolean {
    if (!(element instanceof HTMLElement)) return false;
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) || element.isContentEditable;
  }

  function openShortcuts() {
    if (dialogOpen()) return;
    shortcutsDialog.showModal();
  }

  /** Klavyede odaktaki panel; odak bir panelde değilse farenin üzerinde olduğu panel. */
  let hovered: ZoomTarget | null = null;
  function zoomTarget(): ZoomTarget | null {
    const focused = document.activeElement;
    if (focused && editorPane.contains(focused)) return 'editor';
    if (terminalPane?.contains(focused)) return sideTarget();
    return hovered === 'terminal' ? sideTarget() : hovered;
  }

  function onKeyDown(e: KeyboardEvent) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (dialogOpen()) return;
    const key = e.key.toLowerCase();
    if (ctrl && !e.altKey && !e.shiftKey && key === 's') {
      e.preventDefault(); // tarayıcının "sayfayı kaydet" penceresi yerine hemen kaydet
      workspaces.saveNow();
    } else if (ctrl && !e.altKey && !e.shiftKey && key === 'p') {
      e.preventDefault(); // tarayıcının "yazdır" penceresi yerine
      e.stopPropagation();
      quickOpen.open();
    } else if (ctrl && !e.altKey && !e.shiftKey && key === 'b') {
      e.preventDefault();
      e.stopPropagation();
      toggleWorkspacePanel();
    } else if (ctrl && !e.altKey && (e.code === 'Backquote' || e.key === '`')) {
      // Fiziksel tuş (Türkçe klavyede " tuşu) veya ` karakteri: klavye düzeninden bağımsız
      e.preventDefault();
      e.stopPropagation();
      if (terminalPane?.contains(document.activeElement)) editor?.focus();
      else terminalPane?.focus();
    } else if (ctrl && e.key === 'Enter' && !editorPane.contains(document.activeElement)) {
      e.preventDefault();
      run();
    } else if (ctrl && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
      const target = zoomTarget();
      if (!target) return; // tarayıcının normal yakınlaştırması
      e.preventDefault();
      e.stopPropagation();
      changeZoom(target, e.key === '0' ? 0 : e.key === '-' ? -1 : 1);
    } else if (e.key === '?' && !ctrl && !e.altKey && !isTyping(e.target) && !(e.target as Element)?.closest?.('.cm-editor')) {
      e.preventDefault();
      openShortcuts();
    }
  }

  /** Sağ panelde açık sekme: terminal veya AI Chat. */
  function sideTarget(): ZoomTarget {
    return chat.enabled && chat.tab === 'chat' ? 'chat' : 'terminal';
  }

  function onPointerOver(e: PointerEvent) {
    const element = e.target instanceof Element ? e.target : null;
    hovered = element?.closest('#editorPane') ? 'editor' : element?.closest('#sidePane') ? 'terminal' : null;
  }

  function onWheel(e: WheelEvent) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const target = hovered === 'terminal' ? sideTarget() : hovered;
    if (!target) return; // tarayıcının normal yakınlaştırması
    e.preventDefault();
    changeZoom(target, e.deltaY < 0 ? 1 : -1);
  }

</script>

<svelte:head>
  <title>Online Compiler: tarayıcıda Python, C, C++, Java, C#, JavaScript ve Rust çalıştır</title>
  <meta
    name="description"
    content="Ücretsiz online derleyici: Python (NumPy, Pandas, Matplotlib), C, C++, Java, C#, JavaScript ve Rust kodunu kurulum yapmadan tarayıcıda yaz, çalıştır ve paylaş."
  />
  <link rel="canonical" href="{SITE_URL}/" />
</svelte:head>
<svelte:window onkeydowncapture={onKeyDown} />

{#snippet icon(name: 'rename' | 'copy' | 'remove')}
  <!-- Sabit SVG; kullanıcı verisi içermez -->
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if name === 'rename'}<path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    {:else if name === 'copy'}<rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    {:else}<path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" />{/if}
  </svg>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions (fare hangi panelde: yakınlaştırma için) -->
<div class="ide" class:ws-top={panel.position === 'top'} class:ws-hidden={panel.hidden} class:is-running={running} id="terminalApp" bind:this={ide} onpointerover={onPointerOver}>
  <div class="ide-toolbar">
    <div class="toolbar-group">
      <button
        type="button"
        class="icon-btn toolbar-icon"
        aria-pressed={!panel.hidden}
        aria-controls="sidebarPane"
        title="{panel.hidden ? 'Workspace panelini göster' : 'Workspace panelini gizle'} (Ctrl+B)"
        aria-label="Workspace paneli"
        onclick={toggleWorkspacePanel}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
      </button>
    </div>
    <span class="toolbar-divider"></span>
    <div class="toolbar-group">
      <label for="exampleList" class="toolbar-label">Örnek</label>
      <select id="exampleList" class="form-select form-select-sm w-auto" bind:value={exampleId}>
        {#each catalog.languages as language (language.id)}
          {#if language.examples.length}
            <optgroup label={language.name}>
              {#each language.examples as example (example.id)}
                <option value={String(example.id)}>{example.title}</option>
              {/each}
            </optgroup>
          {/if}
        {/each}
      </select>
      <button type="button" class="btn btn-sm btn-ghost" title="Örneği yeni bir workspace olarak açar" disabled={!exampleId} onclick={openExample}>Örneği aç</button>
    </div>
    <span class="toolbar-divider"></span>
    <div class="toolbar-group">
      <input type="file" class="visually-hidden" multiple tabindex="-1" aria-hidden="true" bind:this={fileInput} onchange={onUpload}
        accept={activeLanguage ? extensionsText(activeLanguage).replace(/ /g, '') : ''} />
      <button type="button" class="btn btn-sm btn-ghost" title="Bilgisayardaki dosyaları açık workspace'e ekler" disabled={!active} onclick={() => fileInput.click()}>Dosya yükle</button>
      <button type="button" class="btn btn-sm btn-ghost" title="Editörde açık dosyayı indirir" disabled={!active} onclick={downloadFile}>Dosyayı indir</button>
      <button
        type="button"
        class="btn btn-sm btn-ghost"
        title="Açık workspace'i .zip olarak indirir; dile göre requirements.txt, pom.xml / build.gradle, .csproj, Makefile veya package.json ve README.md eklenir"
        disabled={!active}
        onclick={downloadZip}>Zip indir</button
      >
    </div>
    <span class="toolbar-divider"></span>
    <div class="toolbar-group">
      <button
        type="button"
        class="btn btn-sm btn-ghost"
        title="Açık workspace için salt okunur bir paylaşım bağlantısı oluşturur"
        disabled={!active}
        onclick={() => (shareTarget = active)}>Paylaş</button
      >
    </div>
    <div class="toolbar-group ms-auto">
      <button type="button" class="btn btn-sm btn-ghost" disabled={running} onclick={() => terminal.clear()}>Temizle</button>
      <button type="button" class="btn btn-sm btn-ghost btn-stop" disabled={!running} onclick={() => terminal.stop()}>Durdur</button>
      <button type="button" class="btn btn-sm btn-primary btn-run" title="Çalıştır (Ctrl+Enter)" disabled={running || !active} onclick={run}>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.53.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z" /></svg>Çalıştır
      </button>
    </div>
  </div>

  {#if loadError}
    <div class="ide-notice alert alert-danger" role="alert">{loadError}</div>
  {/if}
  {#if notice.current}
    {@const n = notice.current}
    <div class="ide-notice alert {n.kind === 'error' ? 'alert-danger' : n.kind === 'success' ? 'alert-success' : 'alert-info'}" role="status">
      <span>{n.text}</span>
      {#if n.action}
        <button
          type="button"
          class="notice-close notice-action"
          onclick={() => {
            const action = n.action;
            hideNotice();
            action?.onClick();
          }}>{n.action.label}</button
        >
      {/if}
      <button type="button" class="notice-close" aria-label="Bildirimi kapat" onclick={hideNotice}>Kapat</button>
    </div>
  {/if}

  <div class="ide-main" id="ideMain" bind:this={ideMain}>
    <aside class="ide-sidebar" id="sidebarPane" aria-label="Workspace'ler ve dosyalar">
      <div class="sidebar-section">
        <div class="sidebar-head">
          <h2 class="sidebar-title">Workspace'ler</h2>
          <span class="sidebar-head-actions">
            <button
              type="button"
              class="icon-btn"
              title={panel.position === 'side' ? 'Üste taşı' : 'Sola taşı'}
              aria-label={panel.position === 'side' ? 'Workspace panelini üste taşı' : 'Workspace panelini sola taşı'}
              onclick={togglePosition}
            >
              {#if panel.position === 'side'}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18" /></svg>
              {:else}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
              {/if}
            </button>
            <input type="file" class="visually-hidden" accept=".zip,application/zip" tabindex="-1" aria-hidden="true" bind:this={zipInput} onchange={onZipImport} />
            <button type="button" class="icon-btn" title="Zip'ten yeni workspace oluştur" aria-label="Zip'ten yeni workspace oluştur" onclick={() => zipInput.click()}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3" /><path d="M7 8l5-5 5 5" /><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></svg>
            </button>
            <button type="button" class="icon-btn" title="Yeni workspace" aria-label="Yeni workspace" onclick={newWorkspace}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          </span>
        </div>
        <ul class="sidebar-list" bind:this={workspaceList}>
          {#each workspaces.list as ws (ws.key)}
            <li class="sidebar-item" class:is-active={ws === active}>
              <button type="button" class="sidebar-item-main" title={ws.name} aria-current={ws === active ? 'true' : undefined} onclick={() => selectWorkspace(ws)}>
                <span class="item-name">{ws.name}</span>
                <span class="item-meta">{languageById(ws.languageId)?.name ?? 'Bilinmeyen dil'}</span>
              </button>
              <span class="item-actions">
                <button type="button" class="icon-btn" title="Yeniden adlandır: {ws.name}" aria-label="Yeniden adlandır: {ws.name}" onclick={() => workspaces.rename(ws)}>{@render icon('rename')}</button>
                <button type="button" class="icon-btn" title="Kopyasını oluştur: {ws.name}" aria-label="Kopyasını oluştur: {ws.name}" onclick={() => workspaces.copy(ws)}>{@render icon('copy')}</button>
                <button type="button" class="icon-btn" title="Sil: {ws.name}" aria-label="Sil: {ws.name}" onclick={() => deleteWorkspace(ws)}>{@render icon('remove')}</button>
              </span>
            </li>
          {:else}
            {#if workspaces.loaded}<li class="sidebar-empty">Henüz workspace yok.</li>{/if}
          {/each}
        </ul>
      </div>
      <div class="sidebar-section sidebar-files">
        <div class="sidebar-head">
          <h2 class="sidebar-title">Dosyalar</h2>
          <button type="button" class="icon-btn" title="Yeni dosya" aria-label="Yeni dosya" disabled={!active} onclick={newFile}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        </div>
        <ul class="sidebar-list" bind:this={fileList}>
          {#if active}
            {@const entry = entryName(active)}
            {#each active.files as file (file)}
              <li class="sidebar-item" class:is-active={file.name === active.activeFile}>
                <button type="button" class="sidebar-item-main" aria-current={file.name === active.activeFile ? 'true' : undefined} onclick={() => selectFile(file.name)}>
                  <span class="item-name item-file">{file.name}</span>
                  {#if file.name === entry}<span class="item-tag">ana dosya</span>{/if}
                </button>
                {#if file.name !== entry}
                  <span class="item-actions">
                    <button type="button" class="icon-btn" title="Yeniden adlandır: {file.name}" aria-label="Yeniden adlandır: {file.name}" onclick={() => workspaces.renameFile(active, file)}>{@render icon('rename')}</button>
                    <button type="button" class="icon-btn" title="Sil: {file.name}" aria-label="Sil: {file.name}" onclick={() => void workspaces.deleteFile(active, file)}>{@render icon('remove')}</button>
                  </span>
                {/if}
              </li>
            {/each}
          {/if}
        </ul>
      </div>
    </aside>

    <!-- svelte-ignore a11y_no_noninteractive_tabindex (sürüklenebilir ayırıcı klavyeyle de kullanılır) -->

    <div
      class="splitter splitter-x"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      aria-label="Kenar çubuğu ile editör arasındaki ayırıcı"
      aria-controls="sidebarPane"
      use:splitter={{ container: () => ideMain, axis: 'x', variable: '--split-s', defaultPercent: 17, min: 180, minAfter: 560 }}
    ></div>

    <div class="ide-work" id="workArea" bind:this={workArea}>
      <section class="ide-pane" id="editorPane" aria-label="Kod editörü" bind:this={editorPane}>
        <div class="pane-bar">
          <span class="pane-title">{active ? (activeFile?.name ?? '') : workspaces.loaded ? 'Workspace yok' : 'Yükleniyor…'}</span>
          <span class="pane-meta">{active ? (activeLanguage?.name ?? '') : workspaces.loaded ? 'Soldan yeni bir workspace oluşturun.' : ''}</span>
          {#if problems.count > 0}
            <button type="button" class="editor-problems" title={problems.first} onclick={() => editor?.nextProblem()}>{problems.count} sorun</button>
          {/if}
          <div class="pane-zoom" role="group" aria-label="Editör yazı boyutu">
            <button type="button" class="zoom-btn" title="Küçült (Ctrl+-)" aria-label="Yazıyı küçült" onclick={() => changeZoom('editor', -1)}>A−</button>
            <button type="button" class="zoom-value" title="Varsayılan boyut (Ctrl+0)" onclick={() => changeZoom('editor', 0)}>{Math.round(zoom.editor * 100)}%</button>
            <button type="button" class="zoom-btn" title="Büyüt (Ctrl++)" aria-label="Yazıyı büyüt" onclick={() => changeZoom('editor', 1)}>A+</button>
          </div>
        </div>
        <Editor
          bind:this={editor}
          docKey={active?.key ?? null}
          fileName={activeFile?.name ?? ''}
          mainExt={activeLanguage ? sourceExtension(activeLanguage) : ''}
          content={activeFile?.content ?? ''}
          revision={workspaces.revision}
          files={() => workspaces.active?.files ?? []}
          fontSize={Math.round(14 * zoom.editor)}
          onchange={(value) => {
            const ws = workspaces.active;
            if (ws && activeFile) workspaces.setContent(ws, activeFile.name, value);
          }}
          onrun={run}
          onproblems={(value) => (problems = value)}
        />
      </section>

      <!-- svelte-ignore a11y_no_noninteractive_tabindex (sürüklenebilir ayırıcı klavyeyle de kullanılır) -->

      <div
        class="splitter splitter-x"
        role="separator"
        tabindex="0"
        aria-orientation="vertical"
        aria-label="Editör ile terminal arasındaki ayırıcı"
        aria-controls="editorPane"
        use:splitter={{ container: () => workArea, axis: 'x', variable: '--split-x', defaultPercent: 58, min: 280 }}
      ></div>

      <TerminalPane bind:this={terminalPane} workspaceName={() => workspaces.active?.name ?? ''} />
    </div>
  </div>

  <div class="ide-status">
    <span class="status-save is-{workspaces.saveStatus.kind}" role="status">{workspaces.saveStatus.text}</span>
    {#if session.loaded && !session.user}
      <span class="status-note">Workspace'ler bu tarayıcıda saklanır. Buluta kaydetmek için <a href="/giris">giriş yapın</a>.</span>
    {/if}
    <span class="status-keys">
      <span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> çalıştır</span>
      <span><kbd>Ctrl</kbd>+<kbd>S</kbd> kaydet</span>
      <span><kbd>Ctrl</kbd>+<kbd>P</kbd> dosya aç</span>
      <span>Süre sınırı {catalog.limits.interactiveTimeoutSeconds} sn</span>
    </span>
    <button type="button" class="status-link" title="Tüm klavye kısayolları (?)" onclick={openShortcuts}>Kısayollar <kbd>?</kbd></button>
  </div>

  <QuickOpen bind:this={quickOpen} onopen={() => editor?.focus()} />

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <dialog
    bind:this={shortcutsDialog}
    class="oc-dialog shortcuts-dialog"
    aria-labelledby="shortcutsTitle"
    onclick={(e) => {
      if (e.target === shortcutsDialog) shortcutsDialog.close();
    }}
  >
    <h2 id="shortcutsTitle" class="oc-dialog-title">Klavye kısayolları</h2>
    <dl class="shortcut-list">
      <dt><kbd>Ctrl</kbd>+<kbd>Enter</kbd></dt><dd>Programı çalıştır</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>S</kbd></dt><dd>Hemen kaydet</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>P</kbd></dt><dd>Dosya veya workspace aç</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>B</kbd></dt><dd>Workspace panelini gizle / göster</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>`</kbd></dt><dd>Editör ile terminal arasında geç</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>F</kbd></dt><dd>Terminaldeyken çıktıda ara (editörde: kodda ara)</dd>
      <dt><kbd>Ctrl</kbd>+tekerlek, <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd></dt><dd>Fare veya odak hangi paneldeyse (editör, terminal) yalnızca onun yazısını büyüt / küçült</dd>
      <dt><kbd>↑</kbd> / <kbd>↓</kbd></dt><dd>Terminal girdisinde önceki satırları geri getir</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>D</kbd></dt><dd>Programın girdisini bitir (EOF)</dd>
      <dt><kbd>Tab</kbd></dt><dd>Editörde öneriyi seç</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>Space</kbd></dt><dd>Editörde önerileri göster</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd></dt><dd>Editördeki sorunların listesi</dd>
      <dt>Grafiğe çift tıklama</dt><dd>Tam ekran; <kbd>←</kbd> <kbd>→</kbd> grafikler arası, tekerlek yakınlaştırır, sürükleyerek kaydır, <kbd>Esc</kbd> kapat</dd>
    </dl>
    <div class="oc-dialog-actions">
      <button type="button" class="btn btn-primary" onclick={() => shortcutsDialog.close()}>Tamam</button>
    </div>
  </dialog>

  <NameDialog />
  <ConfirmDialog />
  <ShareDialog bind:target={shareTarget} />
</div>
