// Online Compiler - etkileşimli terminal.
//
// "Çalıştır"a basılınca Terminal.ashx'e WebSocket ile bağlanılır ve açık workspace'in tüm dosyaları gönderilir.
// Programın çıktısı geldikçe terminale yazılır; program girdi beklerken kullanıcının yazdığı
// her satır (Enter) anında programın stdin'ine gider. Mesaj biçimi: Terminal/TerminalSession.cs
//
// Her workspace'in kendi terminal oturumu vardır (çıktı, rozetler, grafikler, bağlantı):
//   - Başka bir workspace'e geçince çalışan program arka planda sürer; geri dönünce çıktı kaldığı yerden görünür.
//   - Çıktı bu tarayıcıda (localStorage) workspace'e göre saklanır; sayfa yenilense de son çıktı görünür.
//     (Grafikler yalnızca sayfa açıkken bellekte tutulur.)
//   - Sunucu bir kullanıcının aynı anda yalnızca bir program çalıştırmasına izin verir (MaxSessionsPerClient).
//     Başka bir workspace'te program çalışırken "Çalıştır"a basılırsa onu durdurmak için onay sorulur.
//
// Güvenlik: program çıktısı ve kullanıcı metinleri her zaman textContent ile eklenir (HTML olarak
// yorumlanmaz), bu yüzden çıktıda <script> gibi ifadeler olsa bile çalışmaz.
(function () {
    'use strict';

    var app = document.getElementById('terminalApp');
    if (!app) return;

    var runButton = document.getElementById('runButton');
    var stopButton = document.getElementById('stopButton');
    var clearButton = document.getElementById('clearButton');
    var eofButton = document.getElementById('eofButton');
    var output = document.getElementById('terminalOutput');
    var input = document.getElementById('terminalInput');
    var badges = {
        status: document.getElementById('statusBadge'),
        exit: document.getElementById('exitBadge'),
        duration: document.getElementById('durationBadge'),
        compile: document.getElementById('compileBadge')
    };
    // Grafik paneli (terminalin altında; Scripts/layout.js boyutlandırır)
    var sidePane = document.getElementById('sidePane');
    var figureTabs = document.getElementById('figureTabs');
    var figureImage = document.getElementById('figureImage');
    var figureDownload = document.getElementById('figureDownload');
    var figureHideButton = document.getElementById('figureHideButton');
    var figureShowButton = document.getElementById('figureShowButton');
    var figureFullscreenButton = document.getElementById('figureFullscreenButton');
    var figureSplitter = document.querySelector('.splitter-y');
    // Terminal araçları: kopyala, .txt indir, ara
    var terminalPane = document.getElementById('terminalPane');
    var copyButton = document.getElementById('terminalCopyButton');
    var saveButton = document.getElementById('terminalSaveButton');
    var findButton = document.getElementById('terminalFindButton');
    var findBar = document.getElementById('terminalFind');
    var findInput = document.getElementById('terminalFindInput');
    var findCount = document.getElementById('terminalFindCount');
    var findPrev = document.getElementById('terminalFindPrev');
    var findNext = document.getElementById('terminalFindNext');
    var findClose = document.getElementById('terminalFindClose');

    var STORE_PREFIX = 'oc-terminal:';
    var MAX_KEPT_CHARS = 200000;    // bellekte workspace başına en fazla bu kadar çıktı tutulur (eskisi silinir)
    var MAX_STORED_CHARS = 50000;   // tarayıcıya kaydedilen kısım (localStorage alanı sınırlı)
    var WELCOME = 'Çalıştır\'a basın. Program çıktısı burada anlık görünür; program girdi beklerken aşağıya yazıp Enter\'a basın.';

    // ------------------------------------------------------------------
    // Oturumlar: workspace anahtarı -> oturum
    // ------------------------------------------------------------------

    var sessions = {};
    var current = null;          // ekranda gösterilen oturum

    function newSession(key) {
        return {
            key: key,
            segments: [],            // ekrana yazılmış çıktı: [metin, css sınıfı]
            length: 0,
            badges: { status: ['Hazır', 'bg-secondary'], exit: null, duration: null, compile: null },
            figures: [],             // bu çalıştırmada üretilen PNG'ler (base64)
            figureIndex: 0,
            figuresOpen: false,
            socket: null,
            finished: false,         // sunucu son mesajı (result/error) gönderdi mi?
            eofSent: false,
            history: [],             // gönderilen girdi satırları (↑ / ↓ ile geri getirilir; yalnızca bellekte)
            historyIndex: 0,
            afterClose: null         // bağlantı kapanınca çalışacak iş (başka workspace'i başlatmak)
        };
    }

    function info(key) {
        return window.OcWorkspaces ? window.OcWorkspaces.workspaceInfo(key) : null;
    }

    function sessionFor(key) {
        if (!sessions[key]) {
            sessions[key] = newSession(key);
            restore(sessions[key]);
        }
        return sessions[key];
    }

    function runningSession() {
        for (var key in sessions) if (sessions[key].socket) return sessions[key];
        return null;
    }

    // ------------------------------------------------------------------
    // Tarayıcıda saklama
    // ------------------------------------------------------------------

    function storeKeyOf(session) {
        var ws = info(session.key);
        return ws && ws.terminalKey ? STORE_PREFIX + ws.terminalKey : null;
    }

    function save(session) {
        var storeKey = storeKeyOf(session);
        if (!storeKey) return;
        try {
            if (!session.segments.length) {
                localStorage.removeItem(storeKey);
                return;
            }
            // Son MAX_STORED_CHARS karakter saklanır
            var kept = [], total = 0;
            for (var i = session.segments.length - 1; i >= 0 && total < MAX_STORED_CHARS; i--) {
                var text = session.segments[i][0];
                if (total + text.length > MAX_STORED_CHARS) text = text.slice(text.length - (MAX_STORED_CHARS - total));
                kept.unshift([text, session.segments[i][1]]);
                total += text.length;
            }
            localStorage.setItem(storeKey, JSON.stringify({
                version: 1,
                segments: kept,
                badges: session.badges,
                running: !!session.socket,       // sayfa kapanırken program çalışıyordu
                savedAt: new Date().toISOString()
            }));
        } catch (e) { /* depolama dolu veya kapalı: çıktı yalnızca bellekte kalır */ }
    }

    var CLASSES = { 'term-out': 1, 'term-err': 1, 'term-warn': 1, 'term-system': 1, 'term-error': 1, 'term-input': 1 };
    var BADGE_CLASSES = /^[a-z0-9 -]*$/;

    function restore(session) {
        var storeKey = storeKeyOf(session);
        if (!storeKey) return;
        var stored = null;
        try { stored = JSON.parse(localStorage.getItem(storeKey) || 'null'); } catch (e) { }
        if (!stored || !Array.isArray(stored.segments)) return;
        stored.segments.forEach(function (s) {
            if (Array.isArray(s) && typeof s[0] === 'string' && CLASSES[s[1]]) append(session, s[0], s[1]);
        });
        if (stored.badges) {
            Object.keys(session.badges).forEach(function (name) {
                var b = stored.badges[name];
                if (Array.isArray(b) && typeof b[0] === 'string' && BADGE_CLASSES.test(b[1])) session.badges[name] = b;
            });
        }
        if (stored.running) {
            append(session, '\n[Sayfa kapatıldığı için program durduruldu.]\n', 'term-system');
            session.badges.status = ['Durduruldu', 'bg-secondary'];
        }
    }

    function forget(terminalKey) {
        if (!terminalKey) return;
        try { localStorage.removeItem(STORE_PREFIX + terminalKey); } catch (e) { }
    }

    // ------------------------------------------------------------------
    // Ekrana yazma
    // ------------------------------------------------------------------

    // Çıktı ekrana hemen değil, kısa aralıklarla (saniyede en fazla ~40 kez) toplu yazılır.
    // Aksi halde "while True: print(...)" gibi bir program saniyede yüzlerce küçük parça gönderir;
    // her parça için ayrı <span> ekleyip aşağı kaydırmak tarayıcıyı saniyelerce dondurur ve
    // bu sırada "Durdur" düğmesine basılamaz.
    var pending = [];          // ekrandaki oturumun henüz yazılmamış parçaları: [metin, css sınıfı]
    var flushScheduled = false;
    var FlushDelayMs = 25;

    /// Oturumun çıktısına ekler; oturum ekrandaysa ekrana da yazar
    function write(session, text, cssClass) {
        if (!text) return;
        append(session, text, cssClass);
        if (session !== current) return;
        pending.push([text, cssClass]);
        if (!flushScheduled) {
            flushScheduled = true;
            // requestAnimationFrame yerine setTimeout: sekme arka plandayken rAF hiç çalışmaz,
            // setTimeout ise yavaşlasa da çalışmaya devam eder.
            setTimeout(flush, FlushDelayMs);
        }
    }

    // Oturumun bellekteki çıktısına ekler (aynı sınıftaki ardışık parçalar birleşir)
    function append(session, text, cssClass) {
        var last = session.segments[session.segments.length - 1];
        if (last && last[1] === cssClass) last[0] += text;
        else session.segments.push([text, cssClass]);
        session.length += text.length;
        // Çok uzayan çıktının başı atılır
        while (session.length > MAX_KEPT_CHARS && session.segments.length > 1) {
            session.length -= session.segments.shift()[0].length;
        }
    }

    function flush() {
        flushScheduled = false;
        if (pending.length === 0) return;
        output.appendChild(fragmentOf(pending));
        pending = [];
        output.scrollTop = output.scrollHeight;   // tek seferde en alta kaydır
    }

    function fragmentOf(parts) {
        var fragment = document.createDocumentFragment();
        var text = parts[0][0], cssClass = parts[0][1];
        for (var i = 1; i < parts.length; i++) {
            if (parts[i][1] === cssClass) {
                text += parts[i][0];
            } else {
                fragment.appendChild(makeSpan(text, cssClass));
                text = parts[i][0];
                cssClass = parts[i][1];
            }
        }
        fragment.appendChild(makeSpan(text, cssClass));
        return fragment;
    }

    function makeSpan(text, cssClass) {
        var span = document.createElement('span');
        span.className = cssClass;
        span.textContent = text;
        return span;
    }

    /// Ekranı oturumun tüm çıktısıyla yeniden çizer (workspace değişince)
    function redraw() {
        pending = [];
        output.textContent = '';
        if (current.segments.length) output.appendChild(fragmentOf(current.segments));
        else output.appendChild(makeSpan(WELCOME, 'term-system'));
        output.scrollTop = output.scrollHeight;
        Object.keys(badges).forEach(function (name) { drawBadge(name); });
        drawFigures();
        setRunning();
        if (!findBar.hidden) search();   // arama açıksa yeni çıktıda yeniden ara
    }

    // Terminal yeni satırda değilse bir satır atlar (sistem mesajları programın çıktısına yapışmasın)
    function newLineIfNeeded(session) {
        var last = session.segments[session.segments.length - 1];
        if (last && last[0].slice(-1) !== '\n') write(session, '\n', 'term-system');
    }

    function setBadge(session, name, text, cssClass) {
        session.badges[name] = text === null ? null : [text, cssClass];
        if (session === current) drawBadge(name);
    }

    function drawBadge(name) {
        var value = current.badges[name];
        badges[name].textContent = value ? value[0] : '';
        badges[name].className = 'badge ' + (value ? value[1] : 'd-none');
    }

    function resetSession(session) {
        session.segments = [];
        session.length = 0;
        session.figures = [];
        session.figureIndex = 0;
        session.figuresOpen = false;
        setBadge(session, 'exit', null);
        setBadge(session, 'duration', null);
        setBadge(session, 'compile', null);
        if (session === current) {
            pending = [];
            output.textContent = '';
            drawFigures();
            if (!findBar.hidden) search();
        }
    }

    /// Düğmeler ekrandaki oturumun durumunu gösterir
    function setRunning() {
        var running = !!(current && current.socket);
        app.classList.toggle('is-running', running);
        runButton.disabled = running || !window.OcWorkspaces || !window.OcWorkspaces.runPayload();
        stopButton.disabled = !running;
        clearButton.disabled = running;
        input.disabled = !running || current.eofSent;
        eofButton.disabled = !running || current.eofSent;
    }

    // Derleme hataları / uyarıları terminale, program çıktısından önce yazılır
    function showCompile(session, text, failed) {
        if (!text) return;
        write(session, '[' + (failed ? 'Derleme hataları' : 'Derleme uyarıları') + ']\n', 'term-system');
        write(session, text + (/\n$/.test(text) ? '' : '\n'), failed ? 'term-err' : 'term-warn');
    }

    // Çıktı kesildi vb. uyarılar
    function addWarning(session, text) {
        newLineIfNeeded(session);
        write(session, '[' + text + ']\n', 'term-warn');
    }

    // ------------------------------------------------------------------
    // Grafik paneli
    // ------------------------------------------------------------------

    function figureUrl(index) {
        return 'data:image/png;base64,' + current.figures[index];
    }

    function setFigurePane(open) {
        current.figuresOpen = open;
        var hasFigures = current.figures.length > 0;
        sidePane.classList.toggle('has-figures', open && hasFigures);
        figureShowButton.classList.toggle('d-none', open || !hasFigures);
        if (figureSplitter && figureSplitter.refresh) figureSplitter.refresh();
    }

    function selectFigure(index) {
        current.figureIndex = index;
        figureImage.src = figureUrl(index);
        figureImage.alt = 'Grafik ' + (index + 1);
        figureDownload.href = figureUrl(index);
        figureDownload.setAttribute('download', 'grafik-' + (index + 1) + '.png');
        var buttons = figureTabs.querySelectorAll('button');
        for (var i = 0; i < buttons.length; i++)
            buttons[i].setAttribute('aria-pressed', i === index ? 'true' : 'false');
    }

    function addFigureTab(index) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'figure-tab';
        button.textContent = String(index + 1);
        button.title = 'Grafik ' + (index + 1);
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', function () { selectFigure(index); });
        figureTabs.appendChild(button);
    }

    /// Grafik panelini ekrandaki oturumun grafikleriyle çizer
    function drawFigures() {
        figureTabs.textContent = '';
        current.figures.forEach(function (f, index) { addFigureTab(index); });
        figureTabs.classList.toggle('d-none', current.figures.length < 2);   // tek grafikte numara gerekmez
        if (current.figures.length) {
            selectFigure(Math.min(current.figureIndex, current.figures.length - 1));
        } else {
            figureImage.removeAttribute('src');
            figureDownload.setAttribute('href', '#');
        }
        setFigurePane(current.figuresOpen);
    }

    function addImage(session, base64) {
        // Yalnızca geçerli base64 karakterleri kabul edilir
        if (!/^[A-Za-z0-9+\/]+={0,2}$/.test(base64)) return;
        session.figures.push(base64);
        session.figuresOpen = true;    // yeni grafik gelince panel açılır
        if (session !== current) return;
        addFigureTab(session.figures.length - 1);
        figureTabs.classList.toggle('d-none', session.figures.length < 2);
        if (session.figures.length === 1) selectFigure(0);
        setFigurePane(true);
    }

    figureHideButton.addEventListener('click', function () { setFigurePane(false); });
    figureShowButton.addEventListener('click', function () { setFigurePane(true); });

    // Tam ekran (Scripts/figure-viewer.js). Görüntüleyicide seçilen grafik paneldekiyle aynı kalır.
    function openFullscreen() {
        if (!window.OcFigureViewer || !current.figures.length) return;
        var session = current;
        window.OcFigureViewer.open({
            count: function () { return session.figures.length; },
            url: function (index) { return 'data:image/png;base64,' + session.figures[index]; },
            onSelect: function (index) {
                session.figureIndex = index;
                if (session === current) selectFigure(index);
            }
        }, current.figureIndex);
    }

    figureFullscreenButton.addEventListener('click', openFullscreen);
    figureImage.addEventListener('dblclick', openFullscreen);

    function statusCss(status) {
        switch (status) {
            case 'Başarılı': return 'bg-success';
            case 'Zaman aşımı': return 'bg-warning text-dark';
            case 'Durduruldu': return 'bg-secondary';
            default: return 'bg-danger';
        }
    }

    /// Sonucun özetini (rozetler, uyarılar) gösterir. Program bitince çağrılır.
    function showSummary(session, r) {
        setBadge(session, 'status', r.status, statusCss(r.status));
        if (!r.compileFailed) {
            setBadge(session, 'exit', 'Çıkış kodu: ' + (r.exitCode === null || r.exitCode === undefined ? '-' : r.exitCode), 'bg-secondary');
            setBadge(session, 'duration', 'Süre: ' + r.durationMs + ' ms', 'bg-secondary');
        }
        if (r.compileDurationMs > 0) setBadge(session, 'compile', 'Derleme: ' + r.compileDurationMs + ' ms', 'bg-secondary');
        (r.warnings || []).forEach(function (w) { addWarning(session, w); });
    }

    // ------------------------------------------------------------------
    // Sunucudan gelen mesajlar
    // ------------------------------------------------------------------

    function handleMessage(session, msg) {
        switch (msg.type) {
            case 'status':
                setBadge(session, 'status', msg.text, 'bg-info text-dark');
                if (msg.text === 'Çalışıyor' && session === current) input.focus();
                break;
            case 'compile':
                showCompile(session, msg.output, msg.failed);
                break;
            case 'out':
                write(session, msg.data, 'term-out');
                break;
            case 'err':
                write(session, msg.data, 'term-err');
                break;
            case 'notice':
                write(session, '\n[' + msg.text + ']\n', 'term-system');
                break;
            case 'image':
                addImage(session, msg.data);
                break;
            case 'result':
                session.finished = true;
                showSummary(session, msg);
                write(session, '\n[Program bitti: ' + msg.status + ']\n', 'term-system');
                break;
            case 'error':
                session.finished = true;
                setBadge(session, 'status', 'Çalıştırılamadı', 'bg-danger');
                write(session, '[' + msg.message + ']\n', 'term-error');
                break;
        }
    }

    // ------------------------------------------------------------------
    // Çalıştırma, girdi, durdurma
    // ------------------------------------------------------------------

    function run() {
        // Açık workspace'in tüm dosyaları gönderilir (Scripts/workspaces.js); ana dosya dilin dosyasıdır
        var payload = window.OcWorkspaces ? window.OcWorkspaces.runPayload() : null;
        if (!payload) {
            if (current) {
                resetSession(current);
                write(current, '[Önce soldan bir workspace seçin veya oluşturun.]\n', 'term-error');
            }
            return;
        }
        var session = sessionFor(payload.key);
        if (session.socket) return;
        var hasCode = payload.files.some(function (f) { return f.content.trim().length > 0; });
        if (!hasCode) {
            resetSession(session);
            write(session, '[Çalıştırılacak kod yok.]\n', 'term-error');
            return;
        }

        // Aynı anda tek program: başka workspace'te çalışan varsa onay alıp onu durdur, kapanınca başla
        var other = runningSession();
        if (other) {
            var otherInfo = info(other.key);
            var otherName = otherInfo ? otherInfo.name : 'Başka bir';
            if (!window.confirm('"' + otherName + '" workspace\'inde bir program hâlâ çalışıyor. ' +
                                'Aynı anda yalnızca bir program çalıştırılabilir.\n\n' +
                                'O program durdurulup bu workspace çalıştırılsın mı?')) return;
            runButton.disabled = true;
            setBadge(session, 'status', 'Önceki program durduruluyor…', 'bg-secondary');
            other.afterClose = function () { start(session, payload); };
            stop(other);
            return;
        }
        start(session, payload);
    }

    function start(session, payload) {
        resetSession(session);
        session.finished = false;
        session.eofSent = false;
        setBadge(session, 'status', 'Bağlanıyor…', 'bg-info text-dark');

        var url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + app.getAttribute('data-socket-url');
        var socket;
        try {
            socket = new WebSocket(url);
        } catch (e) {
            setBadge(session, 'status', 'Bağlanılamadı', 'bg-danger');
            if (session === current) setRunning();
            return;
        }
        session.socket = socket;
        if (session === current) {
            setRunning();
            input.focus();
        }

        socket.onopen = function () {
            socket.send(JSON.stringify({ type: 'start', languageId: payload.languageId, files: payload.files }));
        };
        socket.onmessage = function (event) {
            handleMessage(session, JSON.parse(event.data));
        };
        socket.onclose = function () {
            if (!session.finished) {
                setBadge(session, 'status', 'Bağlantı kesildi', 'bg-danger');
                write(session, '\n[Sunucuyla bağlantı kesildi.]\n', 'term-error');
            }
            session.socket = null;
            save(session);
            if (session === current) setRunning();
            var next = session.afterClose;
            session.afterClose = null;
            if (next) next();
        };
    }

    function sendInputLine() {
        var socket = current && current.socket;
        if (!socket || socket.readyState !== WebSocket.OPEN) return;
        var line = input.value;
        socket.send(JSON.stringify({ type: 'input', data: line + '\n' }));
        write(current, line + '\n', 'term-input');   // program girdiyi ekrana yazmaz; terminal kendisi gösterir
        input.value = '';
        // Girdi geçmişi: boş olmayan ve bir öncekinin aynısı olmayan satırlar saklanır (en fazla 50)
        var history = current.history;
        if (line && history[history.length - 1] !== line) {
            history.push(line);
            if (history.length > 50) history.shift();
        }
        current.historyIndex = history.length;
    }

    /// ↑ (-1) / ↓ (+1): önceki / sonraki girdi satırını kutuya getirir
    function browseHistory(step) {
        var history = current.history;
        if (!history.length) return;
        current.historyIndex = Math.max(0, Math.min(history.length, current.historyIndex + step));
        input.value = current.historyIndex < history.length ? history[current.historyIndex] : '';
        input.setSelectionRange(input.value.length, input.value.length);
    }

    function sendEof() {
        var socket = current && current.socket;
        if (!socket || socket.readyState !== WebSocket.OPEN) return;
        socket.send(JSON.stringify({ type: 'eof' }));
        write(current, '^D\n', 'term-system');
        current.eofSent = true;
        setRunning();
    }

    function stop(session) {
        var socket = session && session.socket;
        if (!socket) return;
        if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'stop' }));
            setBadge(session, 'status', 'Durduruluyor…', 'bg-secondary');
        } else {
            socket.close();      // henüz bağlanmadı: bağlantıyı kapatmak yeterli
        }
    }

    runButton.addEventListener('click', run);
    stopButton.addEventListener('click', function () { stop(current); });
    eofButton.addEventListener('click', sendEof);
    clearButton.addEventListener('click', function () {
        if (!current || current.socket) return;
        resetSession(current);
        setBadge(current, 'status', 'Hazır', 'bg-secondary');
        redraw();
        save(current);
    });

    input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            sendInputLine();
        } else if (e.key === 'd' && e.ctrlKey) {
            e.preventDefault();      // tarayıcının yer imi kısayolu yerine EOF
            sendEof();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            browseHistory(e.key === 'ArrowUp' ? -1 : 1);
        }
    });

    // Terminale tıklayınca girdi kutusuna odaklan
    output.addEventListener('click', function () {
        if (!input.disabled && !window.getSelection().toString()) input.focus();
    });

    // ------------------------------------------------------------------
    // Çıktıyı kopyala / .txt olarak indir
    // ------------------------------------------------------------------

    function plainOutput() {
        flush();
        return current.segments.map(function (s) { return s[0]; }).join('');
    }

    function notify(message, kind) {
        if (window.OcWorkspaces) window.OcWorkspaces.notify(message, kind);
    }

    copyButton.addEventListener('click', function () {
        var text = plainOutput();
        if (!text) { notify('Kopyalanacak çıktı yok.', 'info'); return; }
        if (!navigator.clipboard) { notify('Tarayıcı panoya yazmaya izin vermiyor.', 'error'); return; }
        navigator.clipboard.writeText(text).then(function () {
            notify('Terminal çıktısı panoya kopyalandı.', 'success');
        }, function () {
            notify('Panoya kopyalanamadı.', 'error');
        });
    });

    saveButton.addEventListener('click', function () {
        var text = plainOutput();
        if (!text) { notify('İndirilecek çıktı yok.', 'info'); return; }
        var ws = info(current.key);
        var name = window.OcWorkspaces.downloadName(ws ? ws.name : 'terminal') + '-cikti.txt';
        window.OcWorkspaces.saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
    });

    // ------------------------------------------------------------------
    // Çıktıda arama. Eşleşmeler tarayıcının "CSS Custom Highlight" özelliğiyle boyanır (metne dokunulmaz,
    // HTML eklenmez). Bu özellik yoksa yalnızca seçili eşleşme metin seçimi olarak gösterilir.
    // ------------------------------------------------------------------

    var MAX_MATCHES = 2000;
    var matches = [];          // Range listesi
    var matchIndex = -1;
    var canHighlight = !!(window.CSS && CSS.highlights && window.Highlight);

    function clearHighlights() {
        if (canHighlight) {
            CSS.highlights.delete('oc-find');
            CSS.highlights.delete('oc-find-current');
        }
    }

    function search() {
        flush();
        matches = [];
        matchIndex = -1;
        clearHighlights();
        var query = findInput.value.toLocaleLowerCase('tr');
        if (query) {
            // Her <span> tek bir metin düğümü içerir (makeSpan)
            var walker = document.createTreeWalker(output, NodeFilter.SHOW_TEXT);
            var node;
            while ((node = walker.nextNode()) && matches.length < MAX_MATCHES) {
                var text = node.data.toLocaleLowerCase('tr');
                var at = text.indexOf(query);
                while (at >= 0 && matches.length < MAX_MATCHES) {
                    var range = document.createRange();
                    range.setStart(node, at);
                    range.setEnd(node, at + query.length);
                    matches.push(range);
                    at = text.indexOf(query, at + query.length);
                }
            }
        }
        if (canHighlight && matches.length) {
            var all = new Highlight();
            matches.forEach(function (range) { all.add(range); });
            CSS.highlights.set('oc-find', all);
        }
        // En sondaki (en yeni) eşleşmeden başla
        if (matches.length) goTo(matches.length - 1);
        else drawCount();
    }

    function drawCount() {
        if (!findInput.value) findCount.textContent = '';
        else if (!matches.length) findCount.textContent = 'Sonuç yok';
        else findCount.textContent = (matchIndex + 1) + ' / ' + matches.length + (matches.length >= MAX_MATCHES ? '+' : '');
        findBar.classList.toggle('no-match', !!findInput.value && !matches.length);
        findPrev.disabled = findNext.disabled = matches.length < 2;
    }

    function goTo(index) {
        if (!matches.length) return;
        matchIndex = (index + matches.length) % matches.length;
        var range = matches[matchIndex];
        if (canHighlight) CSS.highlights.set('oc-find-current', new Highlight(range));
        else {
            var selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }
        // Eşleşme görünür olsun (yalnızca terminal kaydırılır, sayfa değil)
        var box = range.getBoundingClientRect(), view = output.getBoundingClientRect();
        if (box.top < view.top + 8 || box.bottom > view.bottom - 8)
            output.scrollTop += box.top - view.top - output.clientHeight / 2;
        drawCount();
    }

    function openFind() {
        if (terminalPane.classList.contains('is-chat')) return;
        findBar.hidden = false;
        findInput.focus();
        findInput.select();
        if (findInput.value) search();
    }

    function closeFind() {
        findBar.hidden = true;
        matches = [];
        clearHighlights();
        if (!input.disabled) input.focus();
    }

    var searchTimer = null;
    findInput.addEventListener('input', function () {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(search, 120);
    });
    findInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            clearTimeout(searchTimer);
            if (!matches.length || matchIndex < 0) search();
            else goTo(matchIndex + (e.shiftKey ? -1 : 1));
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeFind();
        }
    });
    findButton.addEventListener('click', function () { if (findBar.hidden) openFind(); else closeFind(); });
    findPrev.addEventListener('click', function () { goTo(matchIndex - 1); });
    findNext.addEventListener('click', function () { goTo(matchIndex + 1); });
    findClose.addEventListener('click', closeFind);

    // Ctrl+F terminal panelindeyken (editörde Monaco'nun kendi araması çalışır)
    terminalPane.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F') && !terminalPane.classList.contains('is-chat')) {
            e.preventDefault();
            openFind();
        }
    });
    // Çıktının kendisi odak alabilsin (Ctrl+F için tıklayıp basmak yeterli)
    output.setAttribute('tabindex', '0');

    // ------------------------------------------------------------------
    // Workspace değişimi (Scripts/workspaces.js olay gönderir)
    // ------------------------------------------------------------------

    function showWorkspace(key) {
        if (current) {
            if (current.key === key) { setRunning(); return; }
            flush();
            save(current);
        }
        current = key ? sessionFor(key) : newSession(null);
        input.value = '';
        redraw();
    }

    app.addEventListener('oc:workspacechange', function (e) { showWorkspace(e.detail.key); });

    app.addEventListener('oc:workspacedelete', function (e) {
        var session = sessions[e.detail.key];
        if (session) {
            session.afterClose = null;
            if (session.socket) session.socket.close();     // bağlantı kapanınca sunucu programı durdurur
            session.socket = null;
            delete sessions[e.detail.key];
        }
        forget(e.detail.terminalKey);
    });

    // Sayfadan ayrılırken: ekrandaki çıktı saklansın, çalışan programlar durdurulsun
    // (bağlantı kapanınca sunucu da durdurur)
    window.addEventListener('beforeunload', function () {
        flush();
        for (var key in sessions) {
            save(sessions[key]);
            if (sessions[key].socket) {
                sessions[key].afterClose = null;
                sessions[key].socket.close();
            }
        }
    });

    // Editörde Ctrl+Enter (Scripts/editor.js)
    if (window.OcEditor) {
        window.OcEditor.onRun(function () {
            if (!runButton.disabled) run();
        });
    }

    // Workspace'ler sayfa açılırken (bu betikten önce) seçildiyse ilk olay kaçırılmıştır
    showWorkspace(window.OcWorkspaces ? window.OcWorkspaces.activeKey() : null);
})();
