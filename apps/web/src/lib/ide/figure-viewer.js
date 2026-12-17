// Eski Scripts/figure-viewer.js'in modül hâli. Elemanlar FigureViewer.svelte'deki aynı kimlikli <dialog> içindedir;
// setup(dialog) bir kez çağrılır.
// Online Compiler - grafik tam ekran görüntüleyici.
//
// Grafik panelindeki "Tam ekran" düğmesi veya grafiğe çift tıklama açar (Scripts/terminal.js).
// Grafik pencerenin tamamını kaplar:
//   - ← / → (veya düğmeler) grafikler arasında geçer
//   - fare tekerleği imlecin olduğu noktaya doğru yakınlaştırır; + / - / 0 tuşları da çalışır
//   - büyütülmüş grafik sürüklenerek kaydırılır; çift tıklama "sığdır" ile %100 arasında geçer
//   - Esc veya "Kapat" kapatır
// Görüntü <dialog> içindedir: tarayıcı onu sayfanın üstüne çizer ve klavye odağını içinde tutar.

/** @param {HTMLDialogElement} dialog */
export function setup(dialog) {
    var stage = dialog.querySelector('#viewerStage');
    var image = dialog.querySelector('#viewerImage');
    var title = dialog.querySelector('#viewerTitle');
    var prevButton = dialog.querySelector('#viewerPrev');
    var nextButton = dialog.querySelector('#viewerNext');
    var zoomInButton = dialog.querySelector('#viewerZoomIn');
    var zoomOutButton = dialog.querySelector('#viewerZoomOut');
    var fitButton = dialog.querySelector('#viewerFit');
    var download = dialog.querySelector('#viewerDownload');
    var closeButton = dialog.querySelector('#viewerClose');

    var MIN_SCALE = 0.1, MAX_SCALE = 8, STEP = 1.25;

    var source = null;      // { count(), url(index), onSelect(index) } (terminal.js verir)
    var index = 0;
    var view = { scale: 1, x: 0, y: 0, fit: true };   // x, y: görselin sahnedeki sol üst köşesi (px)

    // ------------------------------------------------------------------
    // Ölçek ve konum
    // ------------------------------------------------------------------

    function fitScale() {
        var w = image.naturalWidth, h = image.naturalHeight;
        if (!w || !h) return 1;
        // Küçük grafikler de ekranı dolduracak kadar büyütülür (tam ekranın amacı bu)
        return Math.min((stage.clientWidth - 32) / w, (stage.clientHeight - 32) / h, MAX_SCALE);
    }

    function draw() {
        image.style.transform = 'translate(' + view.x + 'px, ' + view.y + 'px) scale(' + view.scale + ')';
        fitButton.textContent = Math.round(view.scale * 100) + '%';
        fitButton.setAttribute('aria-label', 'Yakınlık %' + Math.round(view.scale * 100) + '. Ekrana sığdır');
        stage.classList.toggle('can-pan', !view.fit);
    }

    /// Görseli sahnenin ortasına, sığacak boyutta yerleştirir
    function fit() {
        view.scale = fitScale();
        view.fit = true;
        center();
        draw();
    }

    function center() {
        view.x = (stage.clientWidth - image.naturalWidth * view.scale) / 2;
        view.y = (stage.clientHeight - image.naturalHeight * view.scale) / 2;
    }

    /// Ölçeği değiştirir; (px, py) sahnedeki sabit kalacak nokta (varsayılan: orta)
    function zoomTo(scale, px, py) {
        scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
        if (px === undefined) { px = stage.clientWidth / 2; py = stage.clientHeight / 2; }
        view.x = px - (px - view.x) * scale / view.scale;
        view.y = py - (py - view.y) * scale / view.scale;
        view.scale = scale;
        view.fit = false;
        draw();
    }

    // ------------------------------------------------------------------
    // Grafik seçimi
    // ------------------------------------------------------------------

    function show(newIndex) {
        var count = source.count();
        if (!count) { close(); return; }
        index = (newIndex + count) % count;
        image.src = source.url(index);
        image.alt = 'Grafik ' + (index + 1);
        title.textContent = 'Grafik ' + (index + 1) + ' / ' + count;
        download.href = source.url(index);
        download.setAttribute('download', 'grafik-' + (index + 1) + '.png');
        prevButton.disabled = nextButton.disabled = count < 2;
        if (source.onSelect) source.onSelect(index);
        // Görsel yüklenince boyutu bilinir
        if (image.complete && image.naturalWidth) fit();
    }

    image.addEventListener('load', fit);

    function open(newSource, startIndex) {
        source = newSource;
        if (!source.count()) return;
        if (!dialog.open) dialog.showModal();
        show(startIndex || 0);
        closeButton.focus();
    }

    function close() {
        if (dialog.open) dialog.close();
    }

    // ------------------------------------------------------------------
    // Düğmeler, klavye, fare
    // ------------------------------------------------------------------

    prevButton.addEventListener('click', function () { show(index - 1); });
    nextButton.addEventListener('click', function () { show(index + 1); });
    zoomInButton.addEventListener('click', function () { zoomTo(view.scale * STEP); });
    zoomOutButton.addEventListener('click', function () { zoomTo(view.scale / STEP); });
    fitButton.addEventListener('click', fit);
    closeButton.addEventListener('click', close);

    dialog.addEventListener('keydown', function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target.tagName === 'A' && e.key === 'Enter') return;   // "PNG indir" bağlantısı
        var handled = true;
        switch (e.key) {
            case 'ArrowLeft': show(index - 1); break;
            case 'ArrowRight': show(index + 1); break;
            case '+': case '=': zoomTo(view.scale * STEP); break;
            case '-': case '_': zoomTo(view.scale / STEP); break;
            case '0': fit(); break;
            default: handled = false;
        }
        if (handled) e.preventDefault();
    });

    // Tekerlek: imlecin altındaki nokta yerinde kalarak yakınlaştır
    stage.addEventListener('wheel', function (e) {
        e.preventDefault();
        var rect = stage.getBoundingClientRect();
        var factor = Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 33 : 1));
        zoomTo(view.scale * factor, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    // Çift tıklama: sığdır <-> gerçek boyut %100 (tıklanan noktaya)
    stage.addEventListener('dblclick', function (e) {
        var rect = stage.getBoundingClientRect();
        if (view.fit && Math.abs(fitScale() - 1) > 0.01) zoomTo(1, e.clientX - rect.left, e.clientY - rect.top);
        else fit();
    });

    // Sürükleyerek kaydırma
    var drag = null;
    stage.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        drag = { x: e.clientX, y: e.clientY, startX: view.x, startY: view.y };
        stage.setPointerCapture(e.pointerId);
        stage.classList.add('is-dragging');
    });
    stage.addEventListener('pointermove', function (e) {
        if (!drag) return;
        view.x = drag.startX + e.clientX - drag.x;
        view.y = drag.startY + e.clientY - drag.y;
        if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) view.fit = false;
        draw();
    });
    function endDrag() {
        drag = null;
        stage.classList.remove('is-dragging');
    }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    // Pencere boyutu değişince "sığdır" durumundaysa yeniden sığdır
    window.addEventListener('resize', function () { if (dialog.open && view.fit) fit(); });

    dialog.addEventListener('close', function () {
        image.removeAttribute('src');
        source = null;
    });

    return { open: open };
}
