// Online Compiler - sayfa geneli klavye kısayolları, hızlı açma (Ctrl+P) ve kısayollar penceresi.
//
//   Ctrl+P   dosya veya workspace aç (yazdıkça süzülen liste)
//   Ctrl+B   workspace panelini gizle / göster (Scripts/layout.js)
//   Ctrl+`   editör ile terminal arasında geç
//   ?        kısayollar penceresi (bir yazı alanında değilken)
// Diğerleri kendi dosyalarındadır: Ctrl+Enter (editor.js), Ctrl+S (workspaces.js), Ctrl+F ve ↑/↓
// (terminal.js), Ctrl+tekerlek / Ctrl+ +/-/0 (zoom.js).
// Kısayollar "capture" aşamasında dinlenir: Monaco tuşu yakalamadan önce burası görür.
(function () {
    'use strict';

    var app = document.getElementById('terminalApp');
    if (!app) return;

    var terminalPane = document.getElementById('terminalPane');
    var terminalInput = document.getElementById('terminalInput');
    var terminalOutput = document.getElementById('terminalOutput');
    var tabTerminal = document.getElementById('tabTerminal');
    var shortcutsDialog = document.getElementById('shortcutsDialog');
    var shortcutsButton = document.getElementById('shortcutsButton');
    var shortcutsClose = document.getElementById('shortcutsClose');
    var quickOpen = document.getElementById('quickOpen');
    var quickInput = document.getElementById('quickOpenInput');
    var quickList = document.getElementById('quickOpenList');

    /// Açık bir pencere (dialog) varken kısayollar çalışmasın
    function dialogOpen() {
        return !!document.querySelector('dialog[open]');
    }

    function isTyping(element) {
        if (!element) return false;
        var tag = element.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable;
    }

    // ------------------------------------------------------------------
    // Editör <-> terminal
    // ------------------------------------------------------------------

    function toggleTerminalFocus() {
        if (terminalPane.contains(document.activeElement)) {
            if (window.OcEditor) window.OcEditor.focus();
            return;
        }
        if (terminalPane.classList.contains('is-chat')) tabTerminal.click();   // AI Chat açıksa terminale dön
        if (!terminalInput.disabled) terminalInput.focus();
        else terminalOutput.focus();
    }

    // ------------------------------------------------------------------
    // Hızlı açma (Ctrl+P)
    // ------------------------------------------------------------------

    var items = [];         // { kind: 'file'|'workspace', key, name, detail, isActive }
    var shown = [];         // süzülmüş liste
    var selected = 0;

    function collectItems() {
        items = [];
        var list = window.OcWorkspaces ? window.OcWorkspaces.list() : [];
        // Önce açık workspace'in dosyaları, sonra workspace'ler
        list.forEach(function (ws) {
            if (!ws.isActive) return;
            ws.files.forEach(function (name) {
                items.push({ kind: 'file', key: ws.key, name: name, detail: ws.name, isActive: name === ws.activeFile });
            });
        });
        list.forEach(function (ws) {
            items.push({ kind: 'workspace', key: ws.key, name: ws.name, detail: 'Workspace · ' + ws.languageName, isActive: ws.isActive });
        });
    }

    /// Küçük harfe çevirir ve Türkçe harfleri sadeleştirir: "Ödev" de "odev" de "odv" ile bulunur
    var PLAIN = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
    function fold(text) {
        return text.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, function (c) { return PLAIN[c]; });
    }

    /// Basit bulanık eşleşme: sorgunun harfleri adda aynı sırayla geçmeli. Puan küçükse daha iyi.
    function score(name, query) {
        if (!query) return 0;
        var lower = fold(name);
        var direct = lower.indexOf(query);
        if (direct >= 0) return direct;                   // doğrudan geçiyorsa en iyisi; başta olan önde
        var at = -1, gaps = 0;
        for (var i = 0; i < query.length; i++) {
            var next = lower.indexOf(query[i], at + 1);
            if (next < 0) return -1;
            gaps += next - at - 1;
            at = next;
        }
        return 100 + gaps;
    }

    function filter() {
        var query = fold(quickInput.value.trim());
        shown = [];
        items.forEach(function (item, order) {
            var s = score(item.name, query);
            if (s >= 0) shown.push({ item: item, score: s, order: order });
        });
        shown.sort(function (a, b) { return a.score - b.score || a.order - b.order; });
        shown = shown.slice(0, 50).map(function (x) { return x.item; });
        selected = 0;
        drawList();
    }

    function drawList() {
        quickList.textContent = '';
        if (!shown.length) {
            var empty = document.createElement('li');
            empty.className = 'quick-open-empty';
            empty.textContent = 'Eşleşen dosya veya workspace yok.';
            quickList.appendChild(empty);
            quickInput.removeAttribute('aria-activedescendant');
            return;
        }
        shown.forEach(function (item, index) {
            var li = document.createElement('li');
            li.id = 'quickOpenItem' + index;
            li.className = 'quick-open-item' + (index === selected ? ' is-selected' : '');
            li.setAttribute('role', 'option');
            li.setAttribute('aria-selected', String(index === selected));
            var kind = document.createElement('span');
            kind.className = 'quick-open-kind';
            kind.textContent = item.kind === 'file' ? 'Dosya' : 'WS';
            var name = document.createElement('span');
            name.className = 'quick-open-name' + (item.kind === 'file' ? ' is-file' : '');
            name.textContent = item.name;
            var detail = document.createElement('span');
            detail.className = 'quick-open-detail';
            detail.textContent = item.isActive ? item.detail + ' · açık' : item.detail;
            li.appendChild(kind);
            li.appendChild(name);
            li.appendChild(detail);
            li.addEventListener('mousedown', function (e) { e.preventDefault(); });   // giriş kutusu odağı kaybetmesin
            li.addEventListener('click', function () { choose(index); });
            quickList.appendChild(li);
        });
        quickInput.setAttribute('aria-activedescendant', 'quickOpenItem' + selected);
        var current = quickList.children[selected];
        if (current) {
            if (current.offsetTop < quickList.scrollTop) quickList.scrollTop = current.offsetTop;
            else if (current.offsetTop + current.offsetHeight > quickList.scrollTop + quickList.clientHeight)
                quickList.scrollTop = current.offsetTop + current.offsetHeight - quickList.clientHeight;
        }
    }

    function choose(index) {
        var item = shown[index];
        if (!item) return;
        quickOpen.close();
        if (item.kind === 'file') window.OcWorkspaces.openFile(item.key, item.name);
        else window.OcWorkspaces.openWorkspace(item.key);
    }

    function openQuick() {
        if (!window.OcWorkspaces || dialogOpen()) return;
        collectItems();
        quickInput.value = '';
        filter();
        quickOpen.showModal();
        quickInput.focus();
    }

    quickInput.addEventListener('input', filter);
    quickInput.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!shown.length) return;
            selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
            drawList();
        } else if (e.key === 'Enter') {
            e.preventDefault();      // ASP.NET formu gönderilmesin
            choose(selected);
        }
    });
    // Pencerenin dışına (arka plana) tıklayınca kapansın
    quickOpen.addEventListener('click', function (e) { if (e.target === quickOpen) quickOpen.close(); });

    // ------------------------------------------------------------------
    // Kısayollar penceresi
    // ------------------------------------------------------------------

    function openShortcuts() {
        if (dialogOpen()) return;
        shortcutsDialog.showModal();
        shortcutsClose.focus();
    }

    shortcutsButton.addEventListener('click', openShortcuts);
    shortcutsClose.addEventListener('click', function () { shortcutsDialog.close(); });
    shortcutsDialog.addEventListener('click', function (e) { if (e.target === shortcutsDialog) shortcutsDialog.close(); });

    // ------------------------------------------------------------------
    // Tuşlar
    // ------------------------------------------------------------------

    window.addEventListener('keydown', function (e) {
        var ctrl = e.ctrlKey || e.metaKey;
        if (dialogOpen()) return;

        if (ctrl && !e.altKey && !e.shiftKey && (e.key === 'p' || e.key === 'P')) {
            e.preventDefault();          // tarayıcının "yazdır" penceresi yerine
            e.stopPropagation();
            openQuick();
        } else if (ctrl && !e.altKey && !e.shiftKey && (e.key === 'b' || e.key === 'B')) {
            if (!window.OcLayout) return;
            e.preventDefault();
            e.stopPropagation();
            window.OcLayout.toggleWorkspaces();
        } else if (ctrl && !e.altKey && (e.code === 'Backquote' || e.key === '`')) {
            // Fiziksel tuş (Türkçe klavyede " tuşu) veya ` karakteri: klavye düzeninden bağımsız
            e.preventDefault();
            e.stopPropagation();
            toggleTerminalFocus();
        } else if (e.key === '?' && !ctrl && !e.altKey && !isTyping(e.target) && !e.target.closest('.monaco-editor')) {
            e.preventDefault();
            openShortcuts();
        }
    }, true);
})();
