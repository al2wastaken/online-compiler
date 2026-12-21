<script lang="ts">
  // Kod editörü (IDE düzeni): üstte araç çubuğu; altında paneller (Workspace'ler, Dosyalar, Editör, Terminal, AI Chat,
  // Grafikler). Panellerin yeri kullanıcının düzenine göredir (lib/ide/dock): düzenleme modunda sürüklenerek
  // değiştirilir, ayırıcılarla boyutlandırılır. Her panel aşağıdaki havuzda bir kez oluşturulur ve yerine taşınır.
  import { MAX_DATABASE_BYTES, sourceExtension } from '@oc/shared';
  import { onMount, untrack } from 'svelte';
  import { api, errorText } from '#lib/api.ts';
  import { dialogMotion, noticeMotion, tabReveal } from '#lib/motion.ts';
  import { session } from '#lib/session.svelte.ts';
  import { catalog, languageById, loadCatalog } from '#lib/ide/catalog.svelte.ts';
  import { databases, formatBytes } from '#lib/ide/databases.svelte.ts';
  import { chat } from '#lib/ide/chat.svelte.ts';
  import Editor from '#lib/ide/Editor.svelte';
  import { changeZoom, zoom, type ZoomTarget } from '#lib/ide/layout.svelte.ts';
  import { dockPanel } from '#lib/ide/dock/actions.ts';
  import { dock } from '#lib/ide/dock/dock.svelte.ts';
  import DockLayout from '#lib/ide/dock/DockLayout.svelte';
  import EditBar from '#lib/ide/dock/EditBar.svelte';
  import PanelHeader from '#lib/ide/dock/PanelHeader.svelte';
  import PanelMenu from '#lib/ide/dock/PanelMenu.svelte';
  import PresetsDialog from '#lib/ide/dock/PresetsDialog.svelte';
  import { flushLayout, layoutStore, startLayoutStore } from '#lib/ide/dock/store.svelte.ts';
  import ViewMenu from '#lib/ide/dock/ViewMenu.svelte';
  import { downloadActiveFile, openLaunchedFiles } from '#lib/ide/file-actions.ts';
  import { setLaunchHandler, type LaunchItem } from '#lib/pwa.ts';
  import FileMenu from '#lib/ide/FileMenu.svelte';
  import ChatPanel from '#lib/ide/ChatPanel.svelte';
  import FiguresPanel from '#lib/ide/panels/FiguresPanel.svelte';
  import FilesPanel from '#lib/ide/panels/FilesPanel.svelte';
  import WorkspacesPanel from '#lib/ide/panels/WorkspacesPanel.svelte';
  import ConfirmDialog from '#lib/ide/ConfirmDialog.svelte';
  import NameDialog from '#lib/ide/NameDialog.svelte';
  import QuickOpen from '#lib/ide/QuickOpen.svelte';
  import ShareDialog from '#lib/ide/ShareDialog.svelte';
  import { languagePage } from '#lib/seo/languages.ts';
  import { SITE_URL } from '#lib/seo/site.ts';
  import { replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { terminal } from '#lib/ide/terminal.svelte.ts';
  import TerminalPane from '#lib/ide/TerminalPane.svelte';
  import { hideNotice, notice, notify } from '#lib/ide/ui.svelte.ts';
  import { navTools } from '#lib/ide/nav-tools.svelte.ts';
  import WelcomeScreen from '#lib/ide/WelcomeScreen.svelte';
  import { openIde, openWelcome, welcome } from '#lib/ide/welcome.svelte.ts';
  import { copyFiles, displayName, findFile, isNotesWorkspace, workspaces, type Workspace } from '#lib/ide/workspaces.svelte.ts';

  // Panel düzeni (yerel kayıttan) ilk çizimden önce yüklenir
  startLayoutStore();

  let ide: HTMLDivElement;
  let pool: HTMLDivElement;
  let editorPane: HTMLElement;
  let editor: Editor | undefined = $state();
  let terminalPane: TerminalPane | undefined = $state();
  let quickOpen: QuickOpen;
  let shortcutsDialog: HTMLDialogElement;
  let fileMenu: FileMenu | undefined = $state();

  // Araç çubuğu üst menüde durur (yalnızca editörde)
  $effect(() => {
    navTools.snippet = ideTools;
    return () => {
      navTools.snippet = null;
    };
  });
  let loadError = $state('');
  let problems = $state({ count: 0, first: '' });

  const active = $derived(workspaces.active);
  const activeLanguage = $derived(active ? languageById(active.languageId) : undefined);
  const activeFile = $derived(active ? findFile(active, active.activeFile) : undefined);
  /** Not workspace'i: çalıştırma, terminal ve grafikler yok; AI Chat kalır. */
  const notesMode = $derived(isNotesWorkspace(active));
  const sqlMode = $derived(activeLanguage?.kind === 'sql');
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
      flushLayout();
      if (workspaces.flushOnUnload()) e.preventDefault(); // kaydedilemeyen değişiklik var: tarayıcı onay sorsun
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    // Ctrl+tekerlek: preventDefault çağrılabilsin diye pasif olmayan dinleyici
    ide.addEventListener('wheel', onWheel, { passive: false });
    dock.setPool(pool);
    chat.onInsertCode = (code) => {
      dock.reveal('editor');
      editor?.insertAtCursor(code);
    };
    return () => {
      ide.removeEventListener('wheel', onWheel);
      window.removeEventListener('beforeunload', onBeforeUnload);
      dock.setPool(null);
      chat.onInsertCode = null;
      // Başka bir sayfaya geçiliyor (Hesabım ...): kayıtlar gönderilsin, çalışan program durdurulsun
      terminal.saveAll();
      flushLayout();
      workspaces.flushOnUnload();
      terminal.runningSession()?.socket?.close();
      setLaunchHandler(null);
    };
  });

  async function start() {
    // Kullanım ölçümü: editör açıldı (kişi başına günde tek satır; hata kullanıcıya gösterilmez)
    api.post('/api/visit').catch(() => {});
    // Hesaptaki kayıtlı panel düzeni ve kullanıcı preset'leri (misafirde yerel preset'ler)
    void layoutStore.sync(session.user);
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
    const { openedShared } = await workspaces.start(session.user, async (imported) => {
      let total = 0;
      for (const item of imported) total += await chat.importGuestChats(item.uid, item.id);
      await databases.migrateGuest(imported); // SQL çalışma ortamlarının veritabanları da hesaba geçer
      return total;
    });
    // Dil sayfasındaki "editörü aç" bağlantısı (/?dil=python) veya paylaşım kopyası doğrudan IDE'ye gider
    const target = languagePage(page.url.searchParams.get('dil') ?? '');
    if (target) {
      workspaces.openLanguage(target.languageId);
      void replaceState('/', {});
      openIde();
    } else if (openedShared) {
      openIde();
    }
    // Kurulmuş uygulamada "Birlikte aç" ile gelen dosyalar ve görev çubuğu kısayolları (lib/pwa.ts)
    setLaunchHandler(handleLaunch);
  }

  function handleLaunch(item: LaunchItem) {
    if (item.kind === 'files') {
      openIde();
      void openLaunchedFiles(item.files);
      return;
    }
    const target = languagePage(item.slug);
    if (!target) return;
    workspaces.openLanguage(target.languageId);
    openIde();
  }

  // Terminal açık workspace'in oturumunu göstersin
  $effect(() => {
    const key = workspaces.activeKey;
    untrack(() => terminal.show(key));
  });
  // AI anahtarı yoksa AI Chat paneli hiç gösterilmez
  $effect(() => {
    dock.unavailable = [...(chat.enabled ? [] : (['chat'] as const)), ...(notesMode ? (['terminal', 'figures'] as const) : [])];
  });

  // ------------------------------------------------------------------
  // Çalıştırma
  // ------------------------------------------------------------------

  function run() {
    if (running || notesMode) return;
    const ws = workspaces.active;
    if (dock.mobile) dock.reveal('terminal');
    if (!ws) return void terminal.run(null);
    void terminal.run({
      key: ws.key,
      name: ws.name,
      languageId: ws.languageId,
      files: copyFiles(ws.files),
      // SQL: editörde açık .sql dosyası çalışır; veritabanı gönderilir, değiştiyse yenisi saklanır
      ...(languageById(ws.languageId)?.kind === 'sql'
        ? {
            sql: {
              entry: ws.activeFile,
              load: () => databases.load(ws),
              save: (data: Uint8Array) => void databases.save(ws, data),
            },
          }
        : {}),
    });
  }

  // ------------------------------------------------------------------
  // Workspace ve dosya işlemleri
  // ------------------------------------------------------------------

  function selectFile(name: string) {
    workspaces.selectFile(name);
    if (dock.mobile) dock.selectMobile('editor');
    editor?.focus();
  }

  function deleteWorkspace(ws: Workspace) {
    void workspaces.remove(ws, (removed) => {
      terminal.remove(removed.key, workspaces.storageKeyOf(removed));
      chat.forgetWorkspace(workspaces.storageKeyOf(removed)); // sunucudaki sohbetler workspace ile birlikte silinir
      editor?.forget(removed.key);
      databases.forget(removed);
    });
  }

  async function newWorkspace() {
    if (await workspaces.create()) editor?.focus();
  }

  async function newFile(folder = '') {
    if (await workspaces.createFile(folder)) editor?.focus();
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
  function panelZoom(element: Element | null): ZoomTarget | null {
    const panel = element?.closest<HTMLElement>('[data-panel]')?.dataset.panel;
    return panel === 'editor' || panel === 'terminal' || panel === 'chat' ? panel : null;
  }
  function zoomTarget(): ZoomTarget | null {
    return panelZoom(document.activeElement) ?? hovered;
  }

  function onKeyDown(e: KeyboardEvent) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (welcome.open || dialogOpen()) return;
    // Düzenleme modunda Esc vazgeçer (sürükleme sırasındaki Esc yalnızca sürüklemeyi bırakır)
    if (e.key === 'Escape' && dock.editing && !dock.drag && !document.querySelector('.oc-menu')) {
      e.preventDefault();
      dock.cancelEditing();
      return;
    }
    const key = e.key.toLowerCase();
    if (ctrl && !e.altKey && !e.shiftKey && key === 's') {
      e.preventDefault(); // tarayıcının "sayfayı kaydet" penceresi yerine hemen kaydet
      workspaces.saveNow();
    } else if (ctrl && e.shiftKey && !e.altKey && key === 's') {
      e.preventDefault();
      e.stopPropagation();
      downloadActiveFile();
    } else if (ctrl && !e.altKey && !e.shiftKey && key === 'o') {
      e.preventDefault(); // tarayıcının "dosya aç" penceresi yerine workspace'e yükle
      e.stopPropagation();
      fileMenu?.openUpload();
    } else if (e.altKey && !ctrl && !e.shiftKey && e.code === 'KeyN') {
      e.preventDefault();
      e.stopPropagation();
      if (workspaces.active) void newFile();
    } else if (ctrl && !e.altKey && !e.shiftKey && key === 'p') {
      e.preventDefault(); // tarayıcının "yazdır" penceresi yerine
      e.stopPropagation();
      quickOpen.open();
    } else if (ctrl && !e.altKey && !e.shiftKey && key === 'b') {
      e.preventDefault();
      e.stopPropagation();
      dock.toggleMany(['workspaces', 'files']);
    } else if (ctrl && !e.altKey && !e.shiftKey && key === 'j') {
      e.preventDefault(); // tarayıcının "indirilenler" penceresi yerine
      e.stopPropagation();
      dock.toggle('terminal');
    } else if (ctrl && e.shiftKey && !e.altKey && key === 'l' && chat.enabled) {
      e.preventDefault();
      e.stopPropagation();
      dock.reveal('chat');
      if (!chat.busy) void chat.select(null);
    } else if (ctrl && !e.altKey && (e.code === 'Backquote' || e.key === '`')) {
      // Fiziksel tuş (Türkçe klavyede " tuşu) veya ` karakteri: klavye düzeninden bağımsız
      e.preventDefault();
      e.stopPropagation();
      if (terminalPane?.contains(document.activeElement)) editor?.focus();
      else {
        dock.reveal('terminal');
        queueMicrotask(() => terminalPane?.focus());
      }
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

  function onPointerOver(e: PointerEvent) {
    hovered = panelZoom(e.target instanceof Element ? e.target : null);
  }
  function onWheel(e: WheelEvent) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const target = hovered;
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

{#if loadError}
  <div class="ide-notice alert alert-danger" role="alert" use:noticeMotion>{loadError}</div>
{/if}
{#if notice.current}
  {@const n = notice.current}
  <div class="ide-notice alert {n.kind === 'error' ? 'alert-danger' : n.kind === 'success' ? 'alert-success' : 'alert-info'}" role="status" use:noticeMotion>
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

<!-- Editör araçları: üst menüde (routes/+layout.svelte) yalnızca IDE açıkken çizilir -->
{#snippet ideTools()}
  <div class="toolbar-group">
    <ViewMenu />
    <span class="toolbar-divider"></span>
    <FileMenu bind:this={fileMenu} oncreate={() => void newFile()} />
  </div>
  <span class="toolbar-divider"></span>
  <div class="toolbar-group">
    <button
      type="button"
      class="btn btn-sm btn-ghost"
      title="Açık çalışma ortamı için salt okunur bir paylaşım bağlantısı oluşturur"
      disabled={!active}
      onclick={() => (shareTarget = active)}>Paylaş</button
    >
  </div>
  {#if notesMode}
    <span class="toolbar-note ms-auto">Not çalışma ortamı: çalıştırılmaz, notlar kendiliğinden kaydedilir</span>
  {:else}
  <div class="toolbar-group ms-auto">
    <button type="button" class="btn btn-sm btn-ghost" disabled={running} onclick={() => terminal.clear()}>Temizle</button>
    <button type="button" class="btn btn-sm btn-ghost btn-stop" disabled={!running} onclick={() => terminal.stop()}>Durdur</button>
    <button
      type="button"
      class="btn btn-sm btn-primary btn-run"
      title={sqlMode ? 'Editörde açık .sql dosyasını çalıştır (Ctrl+Enter)' : 'Çalıştır (Ctrl+Enter)'}
      disabled={running || !active}
      onclick={run}
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.53.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z" /></svg>Çalıştır
    </button>
  </div>
  {/if}
{/snippet}

{#if welcome.open}
  <WelcomeScreen />
{/if}

<!-- svelte-ignore a11y_no_static_element_interactions (fare hangi panelde: yakınlaştırma için) -->
<div class="ide" hidden={welcome.open} use:tabReveal={!welcome.open} class:is-running={running} class:is-editing-layout={!!dock.editing} id="terminalApp" bind:this={ide} onpointerover={onPointerOver}>
  {#if dock.editing}<EditBar />{/if}

  <div class="ide-main" id="ideMain">
    <DockLayout />
  </div>

  <!-- Panel havuzu: her panel burada bir kez oluşturulur, düzendeki yerine taşınır (gizli paneller burada bekler) -->
  <div class="dock-pool" bind:this={pool} hidden>
    <div class="dock-panel" use:dockPanel={'workspaces'}>
      <WorkspacesPanel oncreate={newWorkspace} ondelete={deleteWorkspace} />
    </div>
    <div class="dock-panel" use:dockPanel={'files'}>
      <FilesPanel onselect={selectFile} oncreate={newFile} />
    </div>
    <div class="dock-panel" use:dockPanel={'editor'}>
      <section class="ide-pane" id="editorPane" aria-label="Kod editörü" bind:this={editorPane}>
        <PanelHeader panel="editor">
          {#snippet title()}
            <span class="pane-title">{active ? displayName(active, activeFile?.name ?? '') : workspaces.loaded ? 'Çalışma ortamı yok' : 'Yükleniyor…'}</span>
            <span class="pane-meta">{active ? (activeLanguage?.name ?? '') : workspaces.loaded ? 'Yeni bir çalışma ortamı oluşturun.' : ''}</span>
          {/snippet}
          {#if problems.count > 0}
            <button type="button" class="editor-problems" title={problems.first} onclick={() => editor?.nextProblem()}>{problems.count} sorun</button>
          {/if}
          <div class="pane-zoom" role="group" aria-label="Editör yazı boyutu">
            <button type="button" class="zoom-btn" title="Küçült (Ctrl+-)" aria-label="Yazıyı küçült" onclick={() => changeZoom('editor', -1)}>A−</button>
            <button type="button" class="zoom-value" title="Varsayılan boyut (Ctrl+0)" onclick={() => changeZoom('editor', 0)}>{Math.round(zoom.editor * 100)}%</button>
            <button type="button" class="zoom-btn" title="Büyüt (Ctrl++)" aria-label="Yazıyı büyüt" onclick={() => changeZoom('editor', 1)}>A+</button>
          </div>
        </PanelHeader>
        <Editor
          bind:this={editor}
          docKey={active?.key ?? null}
          fileName={activeFile?.name ?? ''}
          mainExt={activeLanguage ? sourceExtension(activeLanguage) : ''}
          sqlDialect={activeLanguage?.sqlDialect ?? null}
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
          onselection={(sel) => chat.setSelection(sel)}
        />
      </section>
    </div>
    <div class="dock-panel" use:dockPanel={'terminal'}>
      <TerminalPane bind:this={terminalPane} workspaceName={() => workspaces.active?.name ?? ''} />
    </div>
    <div class="dock-panel" use:dockPanel={'chat'}>
      {#if chat.enabled}<ChatPanel />{/if}
    </div>
    <div class="dock-panel" use:dockPanel={'figures'}>
      <FiguresPanel />
    </div>
  </div>

  <div class="ide-status">
    <span class="status-save is-{workspaces.saveStatus.kind}" role="status">{workspaces.saveStatus.text}</span>
    {#if session.loaded && !session.user}
      <span class="status-note">Çalışma ortamları bu tarayıcıda saklanır. Buluta kaydetmek için <a href="/giris">giriş yapın</a>.</span>
    {/if}
    <span class="status-keys">
      {#if !notesMode}<span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> çalıştır</span>{/if}
      <span><kbd>Ctrl</kbd>+<kbd>S</kbd> kaydet</span>
      <span><kbd>Ctrl</kbd>+<kbd>P</kbd> dosya aç</span>
      {#if !notesMode}<span>Süre sınırı {catalog.limits.interactiveTimeoutSeconds} sn</span>{/if}
      {#if sqlMode && active && databases.sizes[active.key] !== undefined}
        <span title="Bu çalışma ortamının kalıcı veritabanı (en fazla {formatBytes(MAX_DATABASE_BYTES)})"
          >Veritabanı {databases.sizes[active.key] ? formatBytes(databases.sizes[active.key]!) : 'boş'}</span
        >
      {/if}
    </span>
    <button type="button" class="status-link" title="Tüm klavye kısayolları (?)" onclick={openShortcuts}>Kısayollar <kbd>?</kbd></button>
  </div>

  <QuickOpen bind:this={quickOpen} onopen={() => editor?.focus()} />

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <dialog
    bind:this={shortcutsDialog}
    use:dialogMotion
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
      <dt><kbd>Ctrl</kbd>+<kbd>P</kbd></dt><dd>Dosya veya çalışma ortamı aç</dd>
      <dt><kbd>Alt</kbd>+<kbd>N</kbd></dt><dd>Yeni dosya</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>O</kbd></dt><dd>Bilgisayardan dosya yükle (veya dosyaları Dosyalar paneline sürükleyin)</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd></dt><dd>Editörde açık dosyayı indir</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>B</kbd></dt><dd>Çalışma ortamları ve Dosyalar panellerini gizle / göster</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>J</kbd></dt><dd>Terminal panelini gizle / göster</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd></dt><dd>AI Chat panelini aç ve yeni sohbet başlat</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>`</kbd></dt><dd>Editör ile terminal arasında geç</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>F</kbd></dt><dd>Terminaldeyken çıktıda ara (editörde: kodda ara)</dd>
      <dt><kbd>Ctrl</kbd>+tekerlek, <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd></dt><dd>Fare veya odak hangi paneldeyse (editör, terminal, AI Chat) yalnızca onun yazısını büyüt / küçült</dd>
      <dt><kbd>↑</kbd> / <kbd>↓</kbd></dt><dd>Terminal girdisinde önceki satırları geri getir</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>D</kbd></dt><dd>Programın girdisini bitir (EOF)</dd>
      <dt><kbd>Tab</kbd></dt><dd>Editörde öneriyi seç</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>Space</kbd></dt><dd>Editörde önerileri göster</dd>
      <dt><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd></dt><dd>Editördeki sorunların listesi</dd>
      <dt>Panel başlığına sağ tıklama</dt><dd>Paneli gizle, sekmeyi ayır, düzeni düzenle (Görünüm menüsünden de)</dd>
      <dt><kbd>Esc</kbd></dt><dd>Düzenleme modundan değişiklikleri kaydetmeden çık</dd>
      <dt>Grafiğe çift tıklama</dt><dd>Tam ekran; <kbd>←</kbd> <kbd>→</kbd> grafikler arası, tekerlek yakınlaştırır, sürükleyerek kaydır, <kbd>Esc</kbd> kapat</dd>
    </dl>
    <div class="oc-dialog-actions">
      <button type="button" class="btn btn-primary" onclick={() => shortcutsDialog.close()}>Tamam</button>
    </div>
  </dialog>
</div>

<NameDialog />
<ConfirmDialog />
<PresetsDialog />
<ShareDialog bind:target={shareTarget} />
<PanelMenu />
