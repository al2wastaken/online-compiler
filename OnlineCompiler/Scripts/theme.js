// Online Compiler - site teması.
//
// Üst menüdeki tema menüsü (Site.Master). Seçilen tema tüm siteyi boyar: <html data-theme="..."> değişir,
// Content/Site.css o temanın renklerini uygular; editör (Scripts/editor.js) da aynı temaya geçer.
// "Sistem": işletim sistemi açık / koyu ayarını izler (Site Açık veya Site Koyu).
//
// Saklama: seçim tarayıcıda (localStorage "oc-theme"); giriş yapılmışsa Tema.ashx ile hesaba da yazılır ve başka bir
// cihazda giriş yapınca aynı tema gelir. Sayfa açılırken temayı Site.Master'daki küçük betik uygular
// (window.OcThemeBoot); bu dosya yalnızca menüyü ve değişikliği yönetir.
(function () {
    'use strict';

    var root = document.documentElement;
    var list = document.getElementById('themeList');
    var button = document.getElementById('themeMenuButton');
    if (!list || !button) return;

    var STORAGE_KEY = 'oc-theme';
    var boot = window.OcThemeBoot || { choice: 'system', saved: null, saveUrl: null };

    // Menüdeki örnek renkler: zemin, yüzey, vurgu, kod alanı (Content/Site.css'teki paletlerden)
    var THEMES = [
        { id: 'system', name: 'Sistem (otomatik)', note: 'İşletim sisteminin açık / koyu ayarı', swatch: ['#e4e3df', '#f5f4f1', '#161512', '#2456d6'] },
        { group: 'Açık' },
        { id: 'site-light', name: 'Site Açık', swatch: ['#e4e3df', '#f5f4f1', '#2456d6', '#f8f7f4'] },
        { id: 'vs-light', name: 'VS Açık', swatch: ['#f3f3f3', '#ffffff', '#005fb8', '#ffffff'] },
        { id: 'github-light', name: 'GitHub Açık', swatch: ['#f6f8fa', '#ffffff', '#1f883d', '#0969da'] },
        { id: 'solarized-light', name: 'Solarized Açık', swatch: ['#eee8d5', '#fdf6e3', '#268bd2', '#859900'] },
        { group: 'Koyu' },
        { id: 'site-dark', name: 'Site Koyu', swatch: ['#161512', '#1f1e1a', '#2f62de', '#12110f'] },
        { id: 'vs-dark', name: 'VS Koyu', swatch: ['#181818', '#1f1f1f', '#0078d4', '#1e1e1e'] },
        { id: 'solarized-dark', name: 'Solarized Koyu', swatch: ['#002b36', '#073642', '#268bd2', '#859900'] },
        { id: 'monokai', name: 'Monokai', swatch: ['#1e1f1c', '#272822', '#a6e22e', '#f92672'] },
        { id: 'dracula', name: 'Dracula', swatch: ['#21222c', '#282a36', '#bd93f9', '#ff79c6'] },
        { id: 'nord', name: 'Nord', swatch: ['#272c36', '#2e3440', '#5e81ac', '#88c0d0'] },
        { group: 'Erişilebilirlik' },
        { id: 'hc-black', name: 'Yüksek kontrast', swatch: ['#000000', '#000000', '#ffd400', '#3ff2ff'] }
    ];
    var DARK = { 'site-dark': 1, 'vs-dark': 1, 'solarized-dark': 1, 'monokai': 1, 'dracula': 1, 'nord': 1, 'hc-black': 1 };

    var choice = boot.choice;
    var systemDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function themeById(id) {
        for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
        return null;
    }

    /// Seçimden sayfaya uygulanacak tema ("system" -> site-light / site-dark)
    function resolve(id) {
        if (id !== 'system') return id;
        return systemDark && systemDark.matches ? 'site-dark' : 'site-light';
    }

    function apply() {
        var theme = resolve(choice);
        // Renk geçiş animasyonları tema değişirken kapalı: her şey aynı anda yeni renge geçsin
        root.classList.add('theme-switching');
        setTimeout(function () { root.classList.remove('theme-switching'); }, 50);
        root.setAttribute('data-theme', theme);
        root.setAttribute('data-mode', DARK[theme] ? 'dark' : 'light');
        var current = themeById(choice);
        button.title = 'Tema: ' + (current ? current.name : '');
        drawChecks();
    }

    function saveToAccount(id) {
        if (!boot.saveUrl || !window.fetch) return;
        fetch(boot.saveUrl, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-OC-Request': '1' },
            body: JSON.stringify({ theme: id })
        }).catch(function () { /* kaydedilemezse tarayıcıdaki seçim yine geçerli */ });
    }

    function choose(id) {
        if (!themeById(id)) return;
        choice = id;
        try { localStorage.setItem(STORAGE_KEY, id); } catch (e) { }
        apply();
        saveToAccount(id);
    }

    // ------------------------------------------------------------------
    // Menü (Bootstrap dropdown; ok tuşlarıyla gezinme Bootstrap'tan gelir)
    // ------------------------------------------------------------------

    var items = [];

    function build() {
        list.textContent = '';
        THEMES.forEach(function (theme) {
            if (theme.group) {
                var header = document.createElement('div');
                header.className = 'dropdown-header';
                header.textContent = theme.group;
                list.appendChild(header);
                return;
            }
            var item = document.createElement('button');
            item.type = 'button';
            item.className = 'dropdown-item theme-item';
            item.setAttribute('role', 'menuitemradio');
            item.setAttribute('data-theme-id', theme.id);

            var swatch = document.createElement('span');
            swatch.className = 'theme-swatch';
            swatch.setAttribute('aria-hidden', 'true');
            theme.swatch.forEach(function (color) {
                var dot = document.createElement('span');
                dot.style.background = color;     // sabit renk listesi; kullanıcı verisi değil
                swatch.appendChild(dot);
            });

            var text = document.createElement('span');
            text.className = 'theme-name';
            text.textContent = theme.name;
            if (theme.note) {
                var note = document.createElement('small');
                note.textContent = theme.note;
                text.appendChild(note);
            }

            var check = document.createElement('span');
            check.className = 'theme-check';
            check.setAttribute('aria-hidden', 'true');
            check.textContent = '✓';

            item.appendChild(swatch);
            item.appendChild(text);
            item.appendChild(check);
            item.addEventListener('click', function () { choose(theme.id); });
            // Üzerine gelince önizleme yok: tema yalnızca seçilince değişir (yanıp sönme olmasın)
            list.appendChild(item);
            items.push(item);
        });
    }

    function drawChecks() {
        items.forEach(function (item) {
            var selected = item.getAttribute('data-theme-id') === choice;
            item.classList.toggle('is-selected', selected);
            item.setAttribute('aria-checked', String(selected));
        });
    }

    build();
    apply();

    // "Sistem" seçiliyken işletim sistemi açık / koyu değiştirince sayfa da değişsin
    if (systemDark) {
        var onSystemChange = function () { if (choice === 'system') apply(); };
        if (systemDark.addEventListener) systemDark.addEventListener('change', onSystemChange);
        else if (systemDark.addListener) systemDark.addListener(onSystemChange);
    }

    // Başka bir sekmede tema değişince bu sekme de uysun
    window.addEventListener('storage', function (e) {
        if (e.key === STORAGE_KEY && e.newValue && themeById(e.newValue)) {
            choice = e.newValue;
            apply();
        }
    });

    // Giriş yapılmış ama hesapta henüz tema yoksa: tarayıcıda seçilmiş tema hesaba aktarılsın
    var local = null;
    try { local = localStorage.getItem(STORAGE_KEY); } catch (e) { }
    if (boot.saveUrl && !boot.saved && local && themeById(choice)) saveToAccount(choice);
    // Hesaptaki tema bu tarayıcıya da yazılsın (çıkış yapınca da aynı tema kalsın)
    if (boot.saved) {
        try { localStorage.setItem(STORAGE_KEY, boot.saved); } catch (e) { }
    }
})();
