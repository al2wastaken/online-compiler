// Online Compiler - çalışma alanı düzeni: sürüklenebilir ayırıcılar
//   kenar çubuğu | editör+terminal   (--split-s)
//   editör | terminal                (--split-x)
//   terminal / grafik paneli         (--split-y)
//
// Ayırıcı, kapsayıcı elemana bir CSS değişkeni yazar (ör. --split-x: 58%). Site.css bu değeri
// ilk panelin genişliği / yüksekliği olarak kullanır; ikinci panel kalan alanı doldurur.
// Seçilen oranlar tarayıcıda (localStorage) saklanır, sayfa yenilense de korunur.
(function () {
    'use strict';

    var STEP = 2;   // klavyeyle her ok tuşunda değişecek yüzde
    var all = [];   // tüm ayırıcılar: biri değişince diğerlerinin sınırları yeniden uygulanır

    function setupSplitter(splitter) {
        var container = document.getElementById(splitter.getAttribute('data-container'));
        var axis = splitter.getAttribute('data-axis');                 // 'x' veya 'y'
        var variable = splitter.getAttribute('data-var');             // ör. '--split-x'
        var defaultPercent = parseFloat(splitter.getAttribute('data-default'));
        var minBefore = parseFloat(splitter.getAttribute('data-min'));                       // ilk panelin en küçük boyu
        var minAfter = parseFloat(splitter.getAttribute('data-min-after')) || minBefore;     // ikinci panelin en küçük boyu
        var storageKey = 'oc' + variable;
        var percent = defaultPercent;
        var dragging = false;

        splitter.setAttribute('aria-valuemin', '0');
        splitter.setAttribute('aria-valuemax', '100');

        // Kapsayıcının iç (padding hariç) başlangıç noktası ve boyu
        function metrics() {
            var rect = container.getBoundingClientRect();
            var style = getComputedStyle(container);
            if (axis === 'x') {
                var left = parseFloat(style.paddingLeft), right = parseFloat(style.paddingRight);
                return { start: rect.left + left, size: rect.width - left - right, bar: splitter.offsetWidth };
            }
            var top = parseFloat(style.paddingTop), bottom = parseFloat(style.paddingBottom);
            return { start: rect.top + top, size: rect.height - top - bottom, bar: splitter.offsetHeight };
        }

        // Paneller en küçük boylarının altına inmeyecek şekilde sınırla
        function clamp(value) {
            var m = metrics();
            if (m.size <= 0 || m.bar <= 0) return value;    // panel gizliyken ölçü yok, olduğu gibi bırak
            var low = minBefore / m.size * 100;
            var high = 100 - (minAfter + m.bar) / m.size * 100;
            if (high < low) return (low + high) / 2;
            return Math.min(high, Math.max(low, value));
        }

        function apply(value, save) {
            percent = clamp(value);
            container.style.setProperty(variable, percent.toFixed(2) + '%');
            splitter.setAttribute('aria-valuenow', String(Math.round(percent)));
            if (save) {
                try { localStorage.setItem(storageKey, String(percent)); } catch (e) { }
            }
        }

        function refreshOthers() {
            for (var i = 0; i < all.length; i++)
                if (all[i] !== splitter) all[i].refresh();
        }

        var saved = NaN;
        try { saved = parseFloat(localStorage.getItem(storageKey)); } catch (e) { }
        apply(isNaN(saved) ? defaultPercent : saved, false);

        // Fareyle / dokunarak sürükleme
        splitter.addEventListener('pointerdown', function (e) {
            if (e.button !== 0) return;
            e.preventDefault();
            dragging = true;
            splitter.setPointerCapture(e.pointerId);
            document.body.classList.add('is-resizing', 'is-resizing-' + axis);
        });
        splitter.addEventListener('pointermove', function (e) {
            if (!dragging) return;
            var m = metrics();
            var position = (axis === 'x' ? e.clientX : e.clientY) - m.start - m.bar / 2;
            apply(position / m.size * 100, false);
            refreshOthers();
        });
        function endDrag() {
            if (!dragging) return;
            dragging = false;
            document.body.classList.remove('is-resizing', 'is-resizing-' + axis);
            apply(percent, true);
        }
        splitter.addEventListener('pointerup', endDrag);
        splitter.addEventListener('pointercancel', endDrag);

        // Çift tıklama varsayılan orana döndürür
        splitter.addEventListener('dblclick', function () {
            apply(defaultPercent, true);
            refreshOthers();
        });

        // Klavye: ok tuşları boyutu değiştirir, Home / End uçlara götürür, Enter varsayılana döndürür
        splitter.addEventListener('keydown', function (e) {
            var less = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
            var more = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
            if (e.key === less) apply(percent - STEP, true);
            else if (e.key === more) apply(percent + STEP, true);
            else if (e.key === 'Home') apply(0, true);
            else if (e.key === 'End') apply(100, true);
            else if (e.key === 'Enter') apply(defaultPercent, true);
            else return;
            e.preventDefault();
            refreshOthers();
        });

        // Pencere veya panel boyutu değişince sınırları yeniden uygula (kaydetmeden)
        window.addEventListener('resize', function () { apply(percent, false); });
        splitter.refresh = function () { apply(percent, false); };
        all.push(splitter);
    }

    var splitters = document.querySelectorAll('.splitter');
    for (var i = 0; i < splitters.length; i++) setupSplitter(splitters[i]);

    // ------------------------------------------------------------------
    // Workspace paneli: solda (dikey liste) veya üstte (sekme şeritleri); gizlenebilir.
    // Tercih tarayıcıda saklanır. Görünüm tamamen CSS'tedir (.ide.ws-top, .ide.ws-hidden).
    // ------------------------------------------------------------------

    var ide = document.getElementById('terminalApp');
    var panelToggle = document.getElementById('workspacePanelToggle');
    var positionButton = document.getElementById('workspacePositionButton');
    if (!ide || !panelToggle || !positionButton) return;

    var PREF_KEY = 'oc-workspace-panel';
    var pref = { position: 'side', hidden: false };
    try {
        var stored = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
        if (stored && (stored.position === 'side' || stored.position === 'top')) pref.position = stored.position;
        if (stored && stored.hidden === true) pref.hidden = true;
    } catch (e) { }

    function applyPanel(save) {
        ide.classList.toggle('ws-top', pref.position === 'top');
        ide.classList.toggle('ws-hidden', pref.hidden);
        panelToggle.setAttribute('aria-pressed', String(!pref.hidden));
        panelToggle.title = (pref.hidden ? 'Workspace panelini göster' : 'Workspace panelini gizle') + ' (Ctrl+B)';
        var toTop = pref.position === 'side';
        positionButton.title = toTop ? 'Üste taşı' : 'Sola taşı';
        positionButton.setAttribute('aria-label', toTop ? 'Workspace panelini üste taşı' : 'Workspace panelini sola taşı');
        // Paneller yer değiştirdi: ayırıcıların sınırları yeniden hesaplansın
        for (var i = 0; i < all.length; i++) all[i].refresh();
        if (save) {
            try { localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch (e) { }
        }
        ide.dispatchEvent(new CustomEvent('oc:panelchange'));
    }

    function toggleWorkspaces() {
        pref.hidden = !pref.hidden;
        applyPanel(true);
    }

    panelToggle.addEventListener('click', toggleWorkspaces);
    positionButton.addEventListener('click', function () {
        pref.position = pref.position === 'top' ? 'side' : 'top';
        applyPanel(true);
        positionButton.focus();
    });

    applyPanel(false);

    // Kısayollar (Scripts/shortcuts.js) için
    window.OcLayout = { toggleWorkspaces: toggleWorkspaces };
})();
