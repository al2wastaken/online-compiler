<%@ Page Title="Kod Editörü" Language="C#" MasterPageFile="~/Site.Master" AutoEventWireup="true" CodeBehind="Default.aspx.cs" Inherits="OnlineCompiler._Default" %>

<asp:Content ID="BodyContent" ContentPlaceHolderID="MainContent" runat="server">
    <%-- Çalışma alanı (IDE düzeni): üstte araç çubuğu; altında solda workspace kenar çubuğu, ortada editör,
         sağda terminal ve grafik paneli. Geniş ekranda sayfa kaydırılmaz; paneller arasındaki ayırıcılar
         sürüklenerek boyutlandırılır (Scripts/layout.js). Workspace ve dosya işlemleri Scripts/workspaces.js,
         çalıştırma Scripts/terminal.js içindedir. --%>
    <div class="ide" id="terminalApp" data-socket-url="<%: ResolveUrl("~/Terminal.ashx") %>"
        data-monaco-base="<%: ResolveUrl("~/Scripts/monaco/") %>">

        <div class="ide-toolbar">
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
            <%-- Sol: workspace'ler ve açık workspace'in dosyaları --%>
            <aside class="ide-sidebar" id="sidebarPane" aria-label="Workspace'ler ve dosyalar">
                <div class="sidebar-section">
                    <div class="sidebar-head">
                        <h2 class="sidebar-title">Workspace'ler</h2>
                        <button type="button" id="newWorkspaceButton" class="icon-btn" title="Yeni workspace" aria-label="Yeni workspace">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                        </button>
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
                        <%-- Editör renk teması; Monaco yüklenince görünür ve seçim tarayıcıda saklanır --%>
                        <select id="editorTheme" class="form-select form-select-sm editor-theme ms-auto d-none" aria-label="Editör teması" disabled="disabled"></select>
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
                            <button type="button" id="figureShowButton" class="btn btn-sm btn-ghost ms-auto d-none">Grafikleri göster</button>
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
                            <button type="button" id="figureHideButton" class="btn btn-sm btn-ghost">Gizle</button>
                        </div>
                        <div class="figure-view">
                            <img id="figureImage" alt="" />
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
                <span><kbd>Tab</kbd> öneriyi seç</span>
                <span><kbd>Ctrl</kbd>+<kbd>D</kbd> girdiyi bitir</span>
                <span>Süre sınırı <%: InteractiveTimeoutSeconds %> sn</span>
            </span>
        </div>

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
    <script src="<%: ResolveUrl("~/Scripts/workspaces.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/terminal.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/fingerprint.js") %>"></script>
    <script src="<%: ResolveUrl("~/Scripts/chat.js") %>"></script>
</asp:Content>
