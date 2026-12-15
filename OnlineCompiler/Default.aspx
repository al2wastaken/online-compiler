<%@ Page Title="Kod Editörü" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="Default.aspx.cs" Inherits="OnlineCompiler._Default" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- Çalışma alanı (IDE düzeni): üstte araç çubuğu; altında solda workspace kenar çubuğu, ortada editör,
         sağda terminal ve grafik paneli. Geniş ekranda sayfa kaydırılmaz; paneller arasındaki ayırıcılar
         sürüklenerek boyutlandırılır (Scripts/layout.js). Workspace ve dosya işlemleri Scripts/workspaces.js,
         çalıştırma Scripts/terminal.js içindedir. --%>
    <div class="ide" id="terminalApp" data-socket-url="<%: ResolveUrl("~/Terminal.ashx") %>"
        data-monaco-base="<%: ResolveUrl("~/Scripts/monaco/") %>">

        <div class="ide-toolbar">
            <%-- Workspace panelini gizler / gösterir; seçim tarayıcıda saklanır (Scripts/layout.js) --%>
            <div class="toolbar-group">
                <button type="button" id="workspacePanelToggle" class="icon-btn toolbar-icon" aria-pressed="true" aria-controls="sidebarPane"
                    title="Workspace panelini gizle (Ctrl+B)" aria-label="Workspace paneli">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>
                </button>
            </div>
            <span class="toolbar-divider"></span>
            <div class="toolbar-group">
                <label for="exampleList" class="toolbar-label">Örnek</label>
                <select id="exampleList" class="form-select form-select-sm w-auto"></select>
                <button type="button" id="openExampleButton" class="btn btn-sm btn-ghost" title="Örneği yeni bir workspace olarak açar">Örneği aç</button>
            </div>
            <span class="toolbar-divider"></span>
            <div class="toolbar-group">
                <input type="file" id="fileInput" class="visually-hidden" multiple tabindex="-1" aria-hidden="true" />
                <button type="button" id="uploadButton" class="btn btn-sm btn-ghost" title="Bilgisayardaki dosyaları açık workspace'e ekler">Dosya yükle</button>
                <button type="button" id="downloadButton" class="btn btn-sm btn-ghost" title="Editörde açık dosyayı indirir">Dosyayı indir</button>
                <button type="button" id="zipDownloadButton" class="btn btn-sm btn-ghost" title="Açık workspace'i .zip olarak indirir; dile göre requirements.txt, pom.xml / build.gradle, .csproj, Makefile veya package.json ve README eklenir">Zip indir</button>
            </div>

            <div class="toolbar-group ms-auto">
                <button type="button" id="clearButton" class="btn btn-sm btn-ghost">Temizle</button>
                <button type="button" id="stopButton" class="btn btn-sm btn-ghost btn-stop" disabled>Durdur</button>
                <%-- Çalıştırma sayfayı yenilemez: terminal WebSocket ile sunucuya bağlanır (Scripts/terminal.js) --%>
                <button type="button" id="runButton" class="btn btn-sm btn-primary btn-run" title="Çalıştır (Ctrl+Enter)">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.53.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>Çalıştır
                </button>
            </div>
        </div>

        <asp:Panel ID="ErrorPanel" runat="server" CssClass="ide-notice alert alert-danger" Visible="false" EnableViewState="false">
            <asp:Literal ID="ErrorText" runat="server" Mode="Encode" />
        </asp:Panel>
        <%-- Tarayıcı tarafı bildirimler (dosya yüklendi, ad geçersiz, workspace'ler aktarıldı ...) --%>
        <div id="ideNotice" class="ide-notice alert d-none" role="status">
            <span id="ideNoticeText"></span>
            <%-- İsteğe bağlı eylem (ör. yapay zekânın yaptığı değişikliği "Geri al") --%>
            <button type="button" id="ideNoticeAction" class="notice-close notice-action d-none"></button>
            <button type="button" id="ideNoticeClose" class="notice-close" aria-label="Bildirimi kapat">Kapat</button>
        </div>

        <div class="ide-main" id="ideMain">
            <%-- Workspace'ler ve açık workspace'in dosyaları. Kullanıcı tercihine göre solda (dikey liste) veya
                 editörün üstünde (iki sekme şeridi) durur ya da gizlenir (Scripts/layout.js, .ide.ws-top / .ws-hidden) --%>
            <aside class="ide-sidebar" id="sidebarPane" aria-label="Workspace'ler ve dosyalar">
                <div class="sidebar-section">
                    <div class="sidebar-head">
                        <h2 class="sidebar-title">Workspace'ler</h2>
                        <span class="sidebar-head-actions">
                            <button type="button" id="workspacePositionButton" class="icon-btn" title="Üste taşı" aria-label="Workspace panelini üste taşı">
                                <svg class="icon-to-top" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/></svg>
                                <svg class="icon-to-side" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>
                            </button>
                            <input type="file" id="zipInput" class="visually-hidden" accept=".zip,application/zip" tabindex="-1" aria-hidden="true" />
                            <button type="button" id="zipImportButton" class="icon-btn" title="Zip'ten yeni workspace oluştur" aria-label="Zip'ten yeni workspace oluştur">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M7 8l5-5 5 5"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>
                            </button>
                            <button type="button" id="newWorkspaceButton" class="icon-btn" title="Yeni workspace" aria-label="Yeni workspace">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                            </button>
                        </span>
                    </div>
                    <ul id="workspaceList" class="sidebar-list"></ul>
                </div>
                <div class="sidebar-section sidebar-files">
                    <div class="sidebar-head">
                        <h2 class="sidebar-title">Dosyalar</h2>
                        <button type="button" id="newFileButton" class="icon-btn" title="Yeni dosya" aria-label="Yeni dosya">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                        </button>
                    </div>
                    <ul id="fileList" class="sidebar-list"></ul>
                </div>
            </aside>

            <div class="splitter splitter-x" role="separator" tabindex="0" aria-orientation="vertical"
                aria-label="Kenar çubuğu ile editör arasındaki ayırıcı" aria-controls="sidebarPane"
                data-container="ideMain" data-axis="x" data-var="--split-s" data-default="17" data-min="180" data-min-after="560"></div>

            <div class="ide-work" id="workArea">
                <%-- Orta: kod editörü --%>
                <section class="ide-pane" id="editorPane" aria-label="Kod editörü">
                    <div class="pane-bar">
                        <span class="pane-title" id="editorFileName">Yükleniyor…</span>
                        <span class="pane-meta" id="editorLanguage"></span>
                        <%-- Tarayıcıdaki hata denetiminin bulduğu sorun sayısı; tıklanınca sıradaki hataya gider (Scripts/editor.js) --%>
                        <button type="button" id="editorProblems" class="editor-problems d-none" title=""></button>
                        <%-- Yalnızca editörün yazı boyutu (Scripts/zoom.js); Ctrl+tekerlek ve Ctrl+ +/-/0 de aynısını yapar --%>
                        <div class="pane-zoom" data-zoom-target="editor" role="group">
                            <button type="button" class="zoom-btn" data-zoom="-1" title="Küçült (Ctrl+-)" aria-label="Yazıyı küçült">A−</button>
                            <button type="button" class="zoom-value" data-zoom="0">100%</button>
                            <button type="button" class="zoom-btn" data-zoom="1" title="Büyüt (Ctrl++)" aria-label="Yazıyı büyüt">A+</button>
                        </div>
                    </div>
                    <%-- Kod içinde < > gibi karakterler olabilir; çıktılar her zaman textContent ile gösterilir. --%>
                    <div class="editor-wrap">
                        <div id="editorGutter" class="editor-gutter" aria-hidden="true">1</div>
                        <textarea id="CodeBox" class="code-editor" spellcheck="false" autocomplete="off"
                            autocapitalize="off" aria-label="Kod" disabled="disabled"></textarea>
                    </div>
                </section>

                <div class="splitter splitter-x" role="separator" tabindex="0" aria-orientation="vertical"
                    aria-label="Editör ile terminal arasındaki ayırıcı" aria-controls="editorPane"
                    data-container="workArea" data-axis="x" data-var="--split-x" data-default="58" data-min="280"></div>

                <%-- Sağ: terminal / AI Chat sekmeleri ve altında grafik paneli. AI Chat terminalin yerine açılır
                     (Scripts/chat.js); program çalışmaya başlayınca terminal sekmesine dönülür. --%>
                <section class="ide-side" id="sidePane" aria-label="Terminal, AI Chat ve grafikler">
                    <div class="terminal" id="terminalPane">
                        <div class="pane-bar terminal-bar">
                            <div class="pane-tabs" role="tablist" aria-label="Alt panel">
                                <button type="button" role="tab" id="tabTerminal" class="pane-tab is-active" aria-selected="true" aria-controls="terminalOutput">Terminal</button>
                                <%-- Sunucuda Gemini anahtarı yoksa gizli kalır --%>
                                <button type="button" role="tab" id="tabChat" class="pane-tab d-none" aria-selected="false" aria-controls="chatPanel">
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>AI Chat
                                </button>
                            </div>
                            <span class="terminal-meta">
                                <span id="statusBadge" class="badge bg-secondary">Hazır</span>
                                <span id="exitBadge" class="badge bg-secondary d-none"></span>
                                <span id="durationBadge" class="badge bg-secondary d-none"></span>
                                <span id="compileBadge" class="badge bg-secondary d-none"></span>
                            </span>
                            <%-- AI Chat açıkken: kullanılan bütçe (yüzde) --%>
                            <span id="chatUsage" class="chat-usage d-none" role="status"></span>
                            <span class="pane-spacer"></span>
                            <button type="button" id="figureShowButton" class="btn btn-sm btn-ghost d-none">Grafikleri göster</button>
                            <%-- Çıktıyı kopyala / .txt indir / ara (Scripts/terminal.js) --%>
                            <span class="term-tools">
                                <button type="button" id="terminalFindButton" class="icon-btn" title="Çıktıda ara (Ctrl+F)" aria-label="Çıktıda ara">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
                                </button>
                                <button type="button" id="terminalCopyButton" class="icon-btn" title="Çıktıyı kopyala" aria-label="Çıktıyı kopyala">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                                </button>
                                <button type="button" id="terminalSaveButton" class="icon-btn" title="Çıktıyı .txt olarak indir" aria-label="Çıktıyı .txt olarak indir">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>
                                </button>
                            </span>
                            <%-- Terminal veya AI Chat (hangisi açıksa) yazı boyutu (Scripts/zoom.js) --%>
                            <div class="pane-zoom" data-zoom-target="side" role="group">
                                <button type="button" class="zoom-btn" data-zoom="-1" title="Küçült (Ctrl+-)" aria-label="Yazıyı küçült">A−</button>
                                <button type="button" class="zoom-value" data-zoom="0">100%</button>
                                <button type="button" class="zoom-btn" data-zoom="1" title="Büyüt (Ctrl++)" aria-label="Yazıyı büyüt">A+</button>
                            </div>
                        </div>
                        <%-- Çıktıda arama çubuğu: Ctrl+F veya büyüteç düğmesiyle açılır --%>
                        <div id="terminalFind" class="terminal-find" hidden>
                            <input type="text" id="terminalFindInput" class="terminal-find-input" placeholder="Çıktıda ara" aria-label="Terminal çıktısında ara"
                                autocomplete="off" spellcheck="false" />
                            <span id="terminalFindCount" class="terminal-find-count" role="status"></span>
                            <button type="button" id="terminalFindPrev" class="icon-btn" title="Önceki (Shift+Enter)" aria-label="Önceki eşleşme">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>
                            </button>
                            <button type="button" id="terminalFindNext" class="icon-btn" title="Sonraki (Enter)" aria-label="Sonraki eşleşme">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                            </button>
                            <button type="button" id="terminalFindClose" class="icon-btn" title="Kapat (Esc)" aria-label="Aramayı kapat">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>
                        <pre id="terminalOutput" class="terminal-output" aria-live="polite"><span class="term-system">Çalıştır'a basın. Program çıktısı burada anlık görünür; program girdi beklerken aşağıya yazıp Enter'a basın.</span></pre>
                        <div class="terminal-input-row">
                            <span class="terminal-prompt" aria-hidden="true">&gt;</span>
                            <input type="text" id="terminalInput" class="terminal-input" disabled="disabled" autocomplete="off" spellcheck="false"
                                maxlength="4096" placeholder="Program çalışırken girdi yazıp Enter'a basın" aria-label="Terminal girdisi" />
                            <button type="button" id="eofButton" class="btn btn-sm btn-ghost terminal-eof" disabled title="Girdiyi bitir (Ctrl+D)">EOF</button>
                        </div>

                        <%-- AI Chat (Scripts/chat.js). Mesajlar, düşünme süreci, araç adımları ve önerilen değişiklikler
                             yalnızca textContent ile çizilir (yapay zekâ cevabındaki HTML hiçbir zaman yorumlanmaz). --%>
                        <div id="chatPanel" class="chat" role="tabpanel" aria-labelledby="tabChat" hidden>
                            <div class="chat-head">
                                <select id="chatConversation" class="chat-select" aria-label="Sohbet seçimi"></select>
                                <button type="button" id="chatNew" class="btn btn-sm btn-ghost" title="Bu workspace için yeni bir sohbet başlatır (bağlam sıfırlanır)">Yeni sohbet</button>
                                <button type="button" id="chatDelete" class="btn btn-sm btn-ghost" title="Seçili sohbeti siler">Sil</button>
                            </div>
                            <div id="chatLog" class="chat-log" aria-live="polite"></div>
                            <div class="chat-compose">
                                <textarea id="chatInput" class="chat-input" rows="2" spellcheck="true" aria-label="AI Chat mesajı"
                                    placeholder="Kodu sor, hata buldur veya yazdır… (Enter gönderir, Shift+Enter yeni satır)"></textarea>
                                <div class="chat-compose-bar">
                                    <select id="chatModel" class="chat-select chat-model" aria-label="Yapay zekâ modeli"></select>
                                    <span id="chatHint" class="chat-hint"></span>
                                    <button type="button" id="chatStop" class="btn btn-sm btn-ghost" hidden>Durdur</button>
                                    <button type="button" id="chatSend" class="btn btn-sm btn-primary">Gönder</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="splitter splitter-y" role="separator" tabindex="0" aria-orientation="horizontal"
                        aria-label="Terminal ile grafik paneli arasındaki ayırıcı" aria-controls="terminalPane"
                        data-container="sidePane" data-axis="y" data-var="--split-y" data-default="50" data-min="140"></div>

                    <%-- Grafik paneli: program PNG ürettiğinde açılır; görsel panele sığacak şekilde ölçeklenir --%>
                    <div class="figure-pane" id="figurePane">
                        <div class="pane-bar">
                            <span class="pane-title">Grafikler</span>
                            <div id="figureTabs" class="figure-tabs" role="group" aria-label="Grafik seçimi"></div>
                            <a id="figureDownload" class="btn btn-sm btn-ghost ms-auto" href="#" download="grafik-1.png">PNG indir</a>
                            <button type="button" id="figureFullscreenButton" class="btn btn-sm btn-ghost" title="Grafiği tam ekran açar (grafiğe çift tıklamak da açar)">Tam ekran</button>
                            <button type="button" id="figureHideButton" class="btn btn-sm btn-ghost">Gizle</button>
                        </div>
                        <div class="figure-view">
                            <img id="figureImage" alt="" title="Tam ekran için çift tıklayın" />
                        </div>
                    </div>
                </section>
            </div>
        </div>

        <%-- Alt durum çubuğu: kaydetme durumu, kısayollar ve sınırlar --%>
        <div class="ide-status">
            <span id="saveStatus" class="status-save" role="status"></span>
            <asp:Panel ID="LoginRequiredPanel" runat="server" CssClass="status-note" Visible="false">
                Workspace'ler bu tarayıcıda saklanır. Buluta kaydetmek için <a runat="server" href="~/Login">giriş yapın</a>.
            </asp:Panel>
            <span class="status-keys">
                <span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> çalıştır</span>
                <span><kbd>Ctrl</kbd>+<kbd>S</kbd> kaydet</span>
                <span><kbd>Ctrl</kbd>+<kbd>P</kbd> dosya aç</span>
                <span>Süre sınırı <%: InteractiveTimeoutSeconds %> sn</span>
            </span>
            <button type="button" id="shortcutsButton" class="status-link" title="Tüm klavye kısayolları (?)">Kısayollar <kbd>?</kbd></button>
        </div>

        <%-- Hızlı açma (Ctrl+P): açık workspace'in dosyaları ve diğer workspace'ler; yazdıkça süzülür (Scripts/shortcuts.js) --%>
        <dialog id="quickOpen" class="oc-dialog quick-open" aria-label="Dosya veya workspace aç">
            <input type="text" id="quickOpenInput" class="form-control" placeholder="Dosya veya workspace adı yazın…" autocomplete="off"
                spellcheck="false" role="combobox" aria-expanded="true" aria-controls="quickOpenList" aria-autocomplete="list" />
            <ul id="quickOpenList" class="quick-open-list" role="listbox" aria-label="Sonuçlar"></ul>
            <div class="quick-open-hint"><kbd>↑</kbd><kbd>↓</kbd> seç · <kbd>Enter</kbd> aç · <kbd>Esc</kbd> kapat</div>
        </dialog>

        <%-- Klavye kısayolları listesi (? tuşu veya durum çubuğundaki "Kısayollar") --%>
        <dialog id="shortcutsDialog" class="oc-dialog shortcuts-dialog" aria-labelledby="shortcutsTitle">
            <h2 id="shortcutsTitle" class="oc-dialog-title">Klavye kısayolları</h2>
            <dl class="shortcut-list">
                <dt><kbd>Ctrl</kbd>+<kbd>Enter</kbd></dt><dd>Programı çalıştır</dd>
                <dt><kbd>Ctrl</kbd>+<kbd>S</kbd></dt><dd>Hemen kaydet</dd>
                <dt><kbd>Ctrl</kbd>+<kbd>P</kbd></dt><dd>Dosya veya workspace aç</dd>
                <dt><kbd>Ctrl</kbd>+<kbd>B</kbd></dt><dd>Workspace panelini gizle / göster</dd>
                <dt><kbd>Ctrl</kbd>+<kbd>`</kbd></dt><dd>Editör ile terminal arasında geç</dd>
                <dt><kbd>Ctrl</kbd>+<kbd>F</kbd></dt><dd>Terminaldeyken çıktıda ara (editörde: kodda ara)</dd>
                <dt><kbd>Ctrl</kbd>+tekerlek, <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd></dt><dd>Fare veya odak hangi paneldeyse (editör, terminal, AI Chat) yalnızca onun yazısını büyüt / küçült / sıfırla</dd>
                <dt><kbd>↑</kbd> / <kbd>↓</kbd></dt><dd>Terminal girdisinde önceki satırları geri getir</dd>
                <dt><kbd>Ctrl</kbd>+<kbd>D</kbd></dt><dd>Programın girdisini bitir (EOF)</dd>
                <dt><kbd>Tab</kbd></dt><dd>Editörde öneriyi seç</dd>
                <dt><kbd>F1</kbd></dt><dd>Editör komutları (Monaco)</dd>
                <dt>Grafiğe çift tıklama</dt><dd>Tam ekran; <kbd>←</kbd> <kbd>→</kbd> grafikler arası, tekerlek yakınlaştırır, sürükleyerek kaydır, <kbd>Esc</kbd> kapat</dd>
            </dl>
            <div class="oc-dialog-actions">
                <button type="button" id="shortcutsClose" class="btn btn-primary">Tamam</button>
            </div>
        </dialog>

        <%-- Grafik tam ekran görüntüleyici (Scripts/figure-viewer.js) --%>
        <dialog id="figureViewer" class="figure-viewer" aria-label="Grafik görüntüleyici">
            <div class="figure-viewer-bar">
                <button type="button" id="viewerPrev" class="btn btn-sm btn-ghost" title="Önceki grafik (←)" aria-label="Önceki grafik">←</button>
                <span id="viewerTitle" class="figure-viewer-title"></span>
                <button type="button" id="viewerNext" class="btn btn-sm btn-ghost" title="Sonraki grafik (→)" aria-label="Sonraki grafik">→</button>
                <span class="pane-spacer"></span>
                <button type="button" id="viewerZoomOut" class="btn btn-sm btn-ghost" title="Uzaklaştır (-)" aria-label="Uzaklaştır">−</button>
                <button type="button" id="viewerFit" class="btn btn-sm btn-ghost figure-viewer-zoom" title="Ekrana sığdır (0)"></button>
                <button type="button" id="viewerZoomIn" class="btn btn-sm btn-ghost" title="Yakınlaştır (+)" aria-label="Yakınlaştır">+</button>
                <a id="viewerDownload" class="btn btn-sm btn-ghost" href="#" download="grafik-1.png">PNG indir</a>
                <button type="button" id="viewerClose" class="btn btn-sm btn-primary" title="Kapat (Esc)">Kapat</button>
            </div>
            <div id="viewerStage" class="figure-viewer-stage">
                <img id="viewerImage" alt="" draggable="false" />
            </div>
        </dialog>

        <%-- Ad / dil sorma penceresi: yeni workspace, yeni dosya, yeniden adlandırma --%>
        <dialog id="nameDialog" class="oc-dialog" aria-labelledby="nameDialogTitle">
            <h2 id="nameDialogTitle" class="oc-dialog-title"></h2>
            <div class="mb-3">
                <label for="nameDialogInput" id="nameDialogLabel" class="form-label"></label>
                <input type="text" id="nameDialogInput" class="form-control" autocomplete="off" spellcheck="false" />
                <div id="nameDialogHint" class="form-text"></div>
            </div>
            <div class="mb-3" id="nameDialogLanguageRow">
                <label for="nameDialogLanguage" class="form-label">Dil</label>
                <select id="nameDialogLanguage" class="form-select"></select>
            </div>
            <div id="nameDialogError" class="oc-dialog-error" role="alert"></div>
            <div class="oc-dialog-actions">
                <button type="button" id="nameDialogCancel" class="btn btn-ghost">Vazgeç</button>
                <button type="button" id="nameDialogConfirm" class="btn btn-primary"></button>
            </div>
        </dialog>

        <%-- Diller, örnekler ve sınırlar (Default.aspx.cs yazar; "<" kaçışlıdır) --%>
        <script type="application/json" id="appData"><asp:Literal ID="AppDataJson" runat="server" Mode="PassThrough" /></script>
    </div>

    <script src="<%: ResolveUrl("~/Scripts/layout.js") %>"></script>
    <%-- editor.js, workspaces.js ve terminal.js'ten önce yüklenmeli: ikisi de window.OcEditor'ı kullanır --%>
    <script src="<%: ResolveUrl("~/Scripts/editor-lint.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/editor.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/zoom.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/zip.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/project-files.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/workspaces.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/figure-viewer.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/terminal.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/fingerprint.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/chat.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/shortcuts.js") %>"></script>
</asp:Content>
