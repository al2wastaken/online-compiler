// Online Compiler - küçük zip okuyucu / yazıcı (ek kütüphane yok).
//
// Zip dosyası: her dosya için "yerel başlık + veri", en sonda tüm dosyaları listeleyen "merkezi dizin"
// ve dizinin yerini gösteren "dizin sonu" kaydı. Biçim: PKWARE APPNOTE.TXT.
//   - create: dosyaları sıkıştırmadan (yöntem 0, "stored") yazar. Workspace en fazla ~100 KB olduğu için
//     sıkıştırma gerekmez; her zip programı bu dosyaları açar.
//   - read: merkezi dizinden dosyaları okur. Sıkıştırılmamış (0) ve "deflate" (8) yöntemlerini destekler;
//     deflate'i tarayıcının kendi DecompressionStream'i açar.
// Adlar UTF-8 yazılır (genel amaçlı bayrak 11. bit). Şifreli zip ve zip64 desteklenmez.
(function () {
    'use strict';

    // CRC-32 tablosu (zip her dosyanın sağlama toplamını ister)
    var CRC_TABLE = (function () {
        var table = new Uint32Array(256);
        for (var n = 0; n < 256; n++) {
            var c = n;
            for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
            table[n] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        var crc = 0xFFFFFFFF;
        for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    /// Zip'te tarih/saat MS-DOS biçimindedir (2 saniye hassasiyet)
    function dosDateTime(date) {
        return {
            time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
            date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
        };
    }

    /// files: [{ name, content (metin) }] -> application/zip Blob
    function create(files) {
        var encoder = new TextEncoder();
        var stamp = dosDateTime(new Date());
        var parts = [], central = [];
        var offset = 0;

        files.forEach(function (file) {
            var name = encoder.encode(file.name);
            var data = encoder.encode(file.content);
            var crc = crc32(data);

            var local = new DataView(new ArrayBuffer(30));
            local.setUint32(0, 0x04034b50, true);     // yerel başlık imzası
            local.setUint16(4, 20, true);             // gereken sürüm (2.0)
            local.setUint16(6, 0x0800, true);         // bayrak: adlar UTF-8
            local.setUint16(8, 0, true);              // yöntem: sıkıştırma yok
            local.setUint16(10, stamp.time, true);
            local.setUint16(12, stamp.date, true);
            local.setUint32(14, crc, true);
            local.setUint32(18, data.length, true);   // sıkıştırılmış boyut
            local.setUint32(22, data.length, true);   // gerçek boyut
            local.setUint16(26, name.length, true);
            local.setUint16(28, 0, true);             // ek alan yok
            parts.push(local, name, data);

            var entry = new DataView(new ArrayBuffer(46));
            entry.setUint32(0, 0x02014b50, true);     // merkezi dizin kaydı imzası
            entry.setUint16(4, 20, true);             // oluşturan sürüm
            entry.setUint16(6, 20, true);             // gereken sürüm
            entry.setUint16(8, 0x0800, true);
            entry.setUint16(10, 0, true);
            entry.setUint16(12, stamp.time, true);
            entry.setUint16(14, stamp.date, true);
            entry.setUint32(16, crc, true);
            entry.setUint32(20, data.length, true);
            entry.setUint32(24, data.length, true);
            entry.setUint16(28, name.length, true);
            // 30: ek alan, 32: yorum, 34: disk no, 36: iç öznitelik, 38: dış öznitelik -> 0
            entry.setUint32(42, offset, true);        // yerel başlığın konumu
            central.push(entry, name);

            offset += 30 + name.length + data.length;
        });

        var centralSize = 0;
        central.forEach(function (part) { centralSize += part.byteLength; });

        var end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);           // dizin sonu imzası
        end.setUint16(8, files.length, true);         // bu diskteki kayıt sayısı
        end.setUint16(10, files.length, true);        // toplam kayıt sayısı
        end.setUint32(12, centralSize, true);
        end.setUint32(16, offset, true);              // merkezi dizinin başladığı yer

        return new Blob(parts.concat(central, [end]), { type: 'application/zip' });
    }

    function inflate(bytes) {
        if (!window.DecompressionStream)
            return Promise.reject(new Error('Bu tarayıcı sıkıştırılmış zip açamıyor; güncel bir tarayıcı kullanın.'));
        var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Response(stream).arrayBuffer().then(function (buffer) { return new Uint8Array(buffer); });
    }

    /// ArrayBuffer -> Promise<[{ name, bytes (Uint8Array) }]>
    function read(buffer) {
        var view = new DataView(buffer);
        var bytes = new Uint8Array(buffer);

        // Dizin sonu kaydı dosyanın sonundadır (arkasında en fazla 65535 baytlık yorum olabilir)
        var endAt = -1;
        for (var i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 22 - 65535); i--) {
            if (view.getUint32(i, true) === 0x06054b50) { endAt = i; break; }
        }
        if (endAt < 0) return Promise.reject(new Error('geçerli bir zip dosyası değil.'));

        var count = view.getUint16(endAt + 10, true);
        var at = view.getUint32(endAt + 16, true);
        var utf8 = new TextDecoder('utf-8');
        var legacy;
        try { legacy = new TextDecoder('ibm437'); } catch (e) { legacy = utf8; }
        var jobs = [];

        for (var n = 0; n < count; n++) {
            if (at + 46 > buffer.byteLength || view.getUint32(at, true) !== 0x02014b50)
                return Promise.reject(new Error('zip dosyası bozuk.'));
            var flags = view.getUint16(at + 8, true);
            var method = view.getUint16(at + 10, true);
            var compressedSize = view.getUint32(at + 20, true);
            var nameLength = view.getUint16(at + 28, true);
            var extraLength = view.getUint16(at + 30, true);
            var commentLength = view.getUint16(at + 32, true);
            var localAt = view.getUint32(at + 42, true);
            var nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
            var name = ((flags & 0x0800) ? utf8 : legacy).decode(nameBytes).replace(/\\/g, '/');
            at += 46 + nameLength + extraLength + commentLength;

            if (flags & 1) return Promise.reject(new Error('şifreli zip dosyaları desteklenmiyor.'));
            if (localAt + 30 > buffer.byteLength || view.getUint32(localAt, true) !== 0x04034b50)
                return Promise.reject(new Error('zip dosyası bozuk.'));
            var dataAt = localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
            var data = bytes.subarray(dataAt, dataAt + compressedSize);

            if (/\/$/.test(name)) jobs.push(Promise.resolve({ name: name, bytes: new Uint8Array(0) }));
            else if (method === 0) jobs.push(Promise.resolve({ name: name, bytes: data }));
            else if (method === 8) jobs.push((function (entryName, compressed) {
                return inflate(compressed).then(function (plain) { return { name: entryName, bytes: plain }; });
            })(name, data));
            else return Promise.reject(new Error('"' + name + '" desteklenmeyen bir yöntemle sıkıştırılmış.'));
        }
        return Promise.all(jobs);
    }

    window.OcZip = { create: create, read: read };
})();
