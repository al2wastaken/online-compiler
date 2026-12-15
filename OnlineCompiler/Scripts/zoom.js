// Online Compiler - panel bazlı yakınlaştırma.
//
// Tarayıcının kendi yakınlaştırması (Ctrl+tekerlek, Ctrl+ +/-) tüm sayfayı büyütür. Burada yalnızca
// üzerinde çalışılan panelin yazısı büyür / küçülür:
//   - editör     (Monaco'nun yazı boyutu, Scripts/editor.js)
//   - terminal   (çıktı ve girdi satırı)
//   - AI Chat    (mesajlar ve yazma kutusu)
// Hangi panel? Klavyede odaktaki panel; odak bir panelde değilse farenin üzerinde olduğu panel.
// İkisi de yoksa (araç çubuğu, kenar çubuğu) tarayıcının normal yakınlaştırması çalışır.
// Seçilen ölçekler tarayıcıda (localStorage) saklanır.
(function () {
    'use strict';

    var app = document.getElementById('terminalApp');
    if (!app) return;

    var editorPane = document.getElementById('editorPane');
    var terminalPane = document.getElementById('terminalPane');
    var terminalOutput = document.getElementById('terminalOutput');
    var chatPanel = document.getElementById('chatPanel');

    // Seçilebilen ölçekler (1 = varsayılan boyut)
    var SCALES = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2, 2.4];
    var EDITOR_BASE_PX = 14;

    var targets = {
        editor: {
            label: 'Editör',
            apply: function (scale) {
                if (window.OcEditor) window.OcEditor.setFontSize(Math.round(EDITOR_BASE_PX * scale));
            }
        },
        terminal: {
            label: 'Terminal',
            apply: function (scale) {
                // Çıktının sonu görünüyorsa yakınlaştırdıktan sonra da görünsün
                var atBottom = terminalOutput.scrollHeight - terminalOutput.scrollTop - terminalOutput.clientHeight < 24;
                terminalPane.style.setProperty('--term-scale', String(scale));
                if (atBottom) terminalOutput.scrollTop = terminalOutput.scrollHeight;
            }
        },
        chat: {
            label: 'AI Chat',
            apply: function (scale) { chatPanel.style.setProperty('--chat-scale', String(scale)); }
        }
    };

    function storageKey(name) { return 'oc-zoom-' + name; }

    function load(name) {
        var value = NaN;
        try { value = parseFloat(localStorage.getItem(storageKey(name))); } catch (e) { }
        return SCALES.indexOf(value) >= 0 ? value : 1;
    }

    Object.keys(targets).forEach(function (name) {
        targets[name].scale = load(name);
        targets[name].apply(targets[name].scale);
    });

    /// Terminal panelinde o an hangi sekme açık: terminal mi AI Chat mi? (Scripts/chat.js "is-chat" sınıfını ekler)
    function sideTarget() {
        return terminalPane.classList.contains('is-chat') ? 'chat' : 'terminal';
    }

    /// step: +1 büyüt, -1 küçült, 0 varsayılana dön
    function change(name, step) {
        var target = targets[name];
        var index = SCALES.indexOf(target.scale);
        if (step === 0) index = SCALES.indexOf(1);
        else index = Math.max(0, Math.min(SCALES.length - 1, index + step));
        target.scale = SCALES[index];
        target.apply(target.scale);
        try {
            if (target.scale === 1) localStorage.removeItem(storageKey(name));
            else localStorage.setItem(storageKey(name), String(target.scale));
        } catch (e) { }
        drawControls();
    }

    // ------------------------------------------------------------------
    // Panel başlığındaki A− / 100% / A+ düğmeleri
    // ------------------------------------------------------------------

    var controls = document.querySelectorAll('.pane-zoom');

    function controlTarget(control) {
        var name = control.getAttribute('data-zoom-target');
        return name === 'side' ? sideTarget() : name;
    }

    function drawControls() {
        for (var i = 0; i < controls.length; i++) {
            var name = controlTarget(controls[i]);
            var target = targets[name];
            var value = controls[i].querySelector('.zoom-value');
            value.textContent = Math.round(target.scale * 100) + '%';
            value.title = target.label + ' yazı boyutu. Tıklayınca varsayılana döner (Ctrl+0).';
            controls[i].setAttribute('aria-label', target.label + ' yazı boyutu');
            controls[i].querySelector('[data-zoom="-1"]').disabled = target.scale === SCALES[0];
            controls[i].querySelector('[data-zoom="1"]').disabled = target.scale === SCALES[SCALES.length - 1];
        }
    }

    Array.prototype.forEach.call(controls, function (control) {
        control.addEventListener('click', function (e) {
            var button = e.target.closest('[data-zoom]');
            if (!button) return;
            change(controlTarget(control), parseInt(button.getAttribute('data-zoom'), 10));
        });
    });

    // Terminal / AI Chat sekmesi değişince terminal çubuğundaki değer o sekmenin ölçeğini göstersin
    new MutationObserver(drawControls).observe(terminalPane, { attributes: true, attributeFilter: ['class'] });
    drawControls();

    // ------------------------------------------------------------------
    // Klavye ve fare tekerleği
    // ------------------------------------------------------------------

    /// Bir elemanın ait olduğu panel; panel dışındaysa null
    function targetOf(element) {
        if (!element || !element.closest) return null;
        if (editorPane.contains(element)) return 'editor';
        if (terminalPane.contains(element)) return sideTarget();
        return null;
    }

    var hovered = null;     // farenin üzerinde olduğu panel
    document.addEventListener('pointerover', function (e) { hovered = targetOf(e.target); });
    document.addEventListener('pointerleave', function () { hovered = null; });

    // Tekerlek: imlecin altındaki panel. capture + passive:false: Monaco'dan ve tarayıcıdan önce yakalanır.
    window.addEventListener('wheel', function (e) {
        if (!e.ctrlKey) return;
        var name = targetOf(e.target);
        if (!name) return;
        e.preventDefault();
        e.stopPropagation();
        // Dokunmatik yüzeyde iki parmakla yakınlaştırma çok küçük adımlar gönderir; eşik aşılınca bir adım
        wheelSum += e.deltaY;
        if (Math.abs(wheelSum) < 40 && Math.abs(e.deltaY) < 40) return;
        change(name, wheelSum < 0 ? 1 : -1);
        wheelSum = 0;
    }, { capture: true, passive: false });
    var wheelSum = 0;

    // Ctrl + +/- /0: odaktaki panel, yoksa farenin üzerindeki panel
    window.addEventListener('keydown', function (e) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        var step = null;
        if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') step = 1;
        else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') step = -1;
        else if (e.key === '0' || e.code === 'Numpad0') step = 0;
        if (step === null) return;
        var name = targetOf(document.activeElement) || hovered;
        if (!name) return;
        e.preventDefault();
        e.stopPropagation();
        change(name, step);
    }, true);
})();
