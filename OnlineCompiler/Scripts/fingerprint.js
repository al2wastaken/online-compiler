// Online Compiler - tarayıcı parmak izi (yapay zekâ kotası için).
//
// Tarayıcının ve cihazın değişmeyen özelliklerinden bir metin oluşturur: ekran, saat dilimi, dil, işlemci sayısı,
// grafik kartı ve aynı çizimin bu cihazda nasıl görüntülendiği (canvas). Gizli sekmede veya çerezler silinse
// de aynı kalır. Metin sunucuya gönderilir, sunucu istek başlıklarıyla birlikte SHA-256 ile özetleyip saklar
// (Ai/AiQuota.cs). Kişisel bilgi (ad, konum, geçmiş vb.) toplanmaz.
//
// Not: Parmak izi tarayıcıda hesaplandığı için tek başına güvenilir değildir; sunucu bunu IP adresi ve
// HttpOnly cihaz çereziyle birlikte kullanır ve herhangi biri eşleşirse kotayı uygular.
(function () {
    'use strict';

    // Kısa, hızlı bir metin özeti (cyrb53). Güvenlik için değil, uzun canvas verisini kısaltmak için.
    function shortHash(text) {
        var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        for (var i = 0; i < text.length; i++) {
            var ch = text.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
    }

    // Aynı metin ve şekiller; yazı tipi, grafik kartı ve sürücüye göre piksel düzeyinde farklı çizilir
    function canvasSignature() {
        try {
            var canvas = document.createElement('canvas');
            canvas.width = 240;
            canvas.height = 60;
            var ctx = canvas.getContext('2d');
            ctx.textBaseline = 'top';
            ctx.font = '16px "Arial"';
            ctx.fillStyle = '#f60';
            ctx.fillRect(100, 1, 62, 20);
            ctx.fillStyle = '#069';
            ctx.fillText('Online Compiler ğüşıöç 😀', 2, 15);
            ctx.fillStyle = 'rgba(102, 204, 0, 0.7)';
            ctx.fillText('Online Compiler ğüşıöç 😀', 4, 17);
            ctx.beginPath();
            ctx.arc(200, 30, 20, 0, Math.PI * 2);
            ctx.stroke();
            return shortHash(canvas.toDataURL());
        } catch (e) {
            return 'yok';
        }
    }

    function webglInfo() {
        try {
            var gl = document.createElement('canvas').getContext('webgl');
            if (!gl) return 'yok';
            var debug = gl.getExtension('WEBGL_debug_renderer_info');
            return debug
                ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) + '/' + gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
                : gl.getParameter(gl.VENDOR) + '/' + gl.getParameter(gl.RENDERER);
        } catch (e) {
            return 'yok';
        }
    }

    var cached = null;

    window.OcFingerprint = function () {
        if (cached) return cached;
        var nav = window.navigator || {};
        var scr = window.screen || {};
        var timeZone = '';
        try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { }
        var parts = [
            'v=1',
            'tz=' + timeZone,
            'tzo=' + new Date().getTimezoneOffset(),
            'lang=' + (nav.languages ? nav.languages.join(',') : nav.language),
            'plat=' + nav.platform,
            'cpu=' + nav.hardwareConcurrency,
            'mem=' + nav.deviceMemory,
            'touch=' + nav.maxTouchPoints,
            // devicePixelRatio bilerek yok: sayfa yakınlaştırılınca (Ctrl +) değişir
            'scr=' + scr.width + 'x' + scr.height + 'x' + scr.colorDepth,
            'gl=' + webglInfo(),
            'cv=' + canvasSignature()
        ];
        cached = parts.join('|');
        return cached;
    };
})();
