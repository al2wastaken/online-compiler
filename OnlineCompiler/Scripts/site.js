// Online Compiler - tüm sayfalarda kullanılan küçük yardımcılar:
//   - açık / koyu tema düğmesi (seçim tarayıcıda hatırlanır)
//   - menüde bulunulan sayfanın vurgulanması
//   - kod editöründe satır numaraları
(function () {
    'use strict';

    // ---------------- Tema ----------------
    var root = document.documentElement;
    var toggle = document.getElementById('themeToggle');
    if (toggle) {
        toggle.addEventListener('click', function () {
            var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
            root.setAttribute('data-theme', next);
            try { localStorage.setItem('oc-theme', next); } catch (e) { }
        });
    }

    // ---------------- Aktif menü öğesi ----------------
    var path = location.pathname.replace(/\/+$/, '') || '/';
    if (path.toLowerCase() === '/default' || path.toLowerCase() === '/default.aspx') path = '/';
    var links = document.querySelectorAll('.app-nav [data-nav]');
    for (var i = 0; i < links.length; i++) {
        if (links[i].getAttribute('data-nav').toLowerCase() === path.toLowerCase())
            links[i].className += ' active';
    }

    // ---------------- Editör satır numaraları ----------------
    // (Yalnızca Monaco yüklenene kadar görünen düz textarea için; bkz. Scripts/editor.js)
    var editor = document.getElementById('CodeBox');
    var gutter = document.getElementById('editorGutter');
    if (editor && gutter) {
        var lastCount = 0;
        var updateNumbers = function () {
            var count = editor.value.split('\n').length;
            if (count !== lastCount) {
                var lines = [];
                for (var n = 1; n <= count; n++) lines.push(n);
                gutter.textContent = lines.join('\n') + '\n';
                lastCount = count;
            }
            gutter.scrollTop = editor.scrollTop;
        };
        editor.addEventListener('input', updateNumbers);
        editor.addEventListener('scroll', function () { gutter.scrollTop = editor.scrollTop; });
        // terminal.js gibi başka betikler editörü değiştirdiğinde de güncellensin
        editor.addEventListener('keyup', updateNumbers);
        updateNumbers();
    }
})();
