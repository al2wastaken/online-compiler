// Online Compiler - yük testi.
//
// Giriş yapmamış (çerezsiz) birden fazla kullanıcıyı taklit eder: her sanal kullanıcı Terminal.ashx'e
// WebSocket ile bağlanır ve tarayıcıyla aynı "start" mesajını göndererek bir program çalıştırır.
// Her çalıştırma için şu süreler ölçülür:
//   - kuyruk   : isteğin gönderilmesinden konteyner yerinin bulunmasına kadar ("Derleniyor"/"Çalışıyor" durumu)
//   - derleme  : sunucunun ölçtüğü derleme süresi (compileDurationMs; yalnızca C, C++, Java, C#)
//   - çalışma  : sunucunun ölçtüğü çalışma süresi (durationMs; konteynerin açılışı dahil)
//   - toplam   : kullanıcının "Çalıştır"a basmasından sonucu görmesine kadar geçen süre
//
// Kullanım:  node tests/load-test/loadtest.mjs [adres] [seviyeler] [json çıktı dosyası]
//   örnek:   node tests/load-test/loadtest.mjs http://localhost:8090 1,3,6,12,24 sonuc.json
//
// Not: Hız sınırı IP başına olduğu için tüm sanal kullanıcılar aynı IP'den gelir; test sırasında
// web.config'teki RateLimitPerMinute geçici olarak yükseltilmelidir.

import { writeFileSync } from 'node:fs';

const baseUrl = process.argv[2] || 'http://localhost:8090';
const levels = (process.argv[3] || '1,3,6,12,24').split(',').map(Number);
const outFile = process.argv[4] || null;

// Her dil için aynı işi yapan küçük program: 1..30000 arasındaki asal sayıları say.
// (Gerçekçi ama kısa bir yük: derleme + birkaç yüz milisaniyelik hesaplama.)
const PROGRAMS = {
    'main.py': `def asal_mi(n):
    if n < 2:
        return False
    i = 2
    while i * i <= n:
        if n % i == 0:
            return False
        i += 1
    return True

print("asal sayisi:", sum(1 for n in range(30000) if asal_mi(n)))
`,
    'main.c': `#include <stdio.h>
int asal_mi(int n) { if (n < 2) return 0; for (int i = 2; i * i <= n; i++) if (n % i == 0) return 0; return 1; }
int main(void) { int s = 0; for (int n = 0; n < 30000; n++) s += asal_mi(n); printf("asal sayisi: %d\\n", s); return 0; }
`,
    'main.cpp': `#include <iostream>
bool asal_mi(int n) { if (n < 2) return false; for (int i = 2; i * i <= n; i++) if (n % i == 0) return false; return true; }
int main() { int s = 0; for (int n = 0; n < 30000; n++) s += asal_mi(n); std::cout << "asal sayisi: " << s << std::endl; }
`,
    'Main.java': `public class Main {
    static boolean asalMi(int n) { if (n < 2) return false; for (int i = 2; i * i <= n; i++) if (n % i == 0) return false; return true; }
    public static void main(String[] args) { int s = 0; for (int n = 0; n < 30000; n++) if (asalMi(n)) s++; System.out.println("asal sayisi: " + s); }
}
`,
    'Main.cs': `static bool AsalMi(int n) { if (n < 2) return false; for (int i = 2; i * i <= n; i++) if (n % i == 0) return false; return true; }
int s = 0; for (int n = 0; n < 30000; n++) if (AsalMi(n)) s++;
Console.WriteLine("asal sayisi: " + s);
`,
    'main.js': `function asalMi(n) { if (n < 2) return false; for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; }
let s = 0; for (let n = 0; n < 30000; n++) if (asalMi(n)) s++;
console.log("asal sayisi: " + s);
`
};
const EXPECTED = 'asal sayisi: 3245';

async function loadLanguages() {
    const html = await (await fetch(baseUrl + '/')).text();
    const match = html.match(/id="appData">([\s\S]*?)<\/script>/);
    const data = JSON.parse(match[1]);
    const socketUrl = html.match(/data-socket-url="([^"]+)"/)[1];
    return { languages: data.languages.filter(l => PROGRAMS[l.fileName]), socketUrl };
}

/** Tek bir sanal kullanıcının tek çalıştırması. */
function runOnce(wsUrl, language, user) {
    return new Promise(resolve => {
        const t0 = performance.now();
        const r = { user, language: language.name, queued: false, outOk: false };
        let out = '';
        let ws;
        const finish = extra => {
            Object.assign(r, extra, { totalMs: Math.round(performance.now() - t0) });
            try { ws.close(); } catch { /* zaten kapalı */ }
            resolve(r);
        };
        const timer = setTimeout(() => finish({ status: 'istemci zaman aşımı' }), 120000);

        // Terminal.ashx, siteler arası WebSocket ele geçirmesine karşı Origin başlığını kontrol eder.
        // Tarayıcılar bu başlığı kendiliğinden gönderir; Node.js göndermediği için elle ekliyoruz.
        ws = new WebSocket(wsUrl, { headers: { Origin: baseUrl } });
        ws.onopen = () => ws.send(JSON.stringify({
            type: 'start', languageId: language.id,
            files: [{ name: language.fileName, content: PROGRAMS[language.fileName] }]
        }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            const now = Math.round(performance.now() - t0);
            if (m.type === 'status') {
                if (m.text.startsWith('Sırada')) r.queued = true;
                else if (r.slotMs === undefined) r.slotMs = now;   // konteyner yeri bulundu
            } else if (m.type === 'out' || m.type === 'err') {
                out += m.data;
            } else if (m.type === 'result') {
                clearTimeout(timer);
                finish({
                    status: m.status, compileMs: m.compileDurationMs || 0, runMs: m.durationMs,
                    outOk: out.includes(EXPECTED)
                });
            } else if (m.type === 'error') {
                clearTimeout(timer);
                finish({ status: 'HATA: ' + m.message });
            }
        };
        ws.onerror = () => { clearTimeout(timer); finish({ status: 'bağlantı hatası' }); };
    });
}

function stats(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const pick = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    return {
        ort: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
        p50: pick(0.5), p95: pick(0.95), max: sorted[sorted.length - 1]
    };
}

const { languages, socketUrl } = await loadLanguages();
const wsUrl = baseUrl.replace(/^http/, 'ws') + socketUrl;
console.log('Diller:', languages.map(l => l.name).join(', '));

const report = { baseUrl, date: new Date().toISOString(), baseline: [], levels: [] };

// 1) Taban çizgisi: her dil tek başına, sırayla (önce bir kez ısınma, sonra 2 ölçüm)
console.log('\n== Taban çizgisi (tek kullanıcı, sırayla) ==');
for (const language of languages) {
    await runOnce(wsUrl, language, 0);               // ısınma (ilk konteyner açılışı)
    for (let i = 0; i < 2; i++) {
        const r = await runOnce(wsUrl, language, 0);
        report.baseline.push(r);
        console.log(`${language.name.padEnd(22)} derleme ${String(r.compileMs).padStart(5)} ms  çalışma ${String(r.runMs).padStart(5)} ms  toplam ${String(r.totalMs).padStart(5)} ms  ${r.status}${r.outOk ? '' : ' (ÇIKTI YANLIŞ)'}`);
    }
}

// 2) Eşzamanlı kullanıcılar: N kullanıcı aynı anda "Çalıştır"a basar, diller sırayla dağıtılır
for (const n of levels) {
    console.log(`\n== ${n} eşzamanlı kullanıcı ==`);
    const t0 = performance.now();
    const results = await Promise.all(
        Array.from({ length: n }, (_, i) => runOnce(wsUrl, languages[i % languages.length], i + 1)));
    const wallMs = Math.round(performance.now() - t0);

    const ok = results.filter(r => r.status === 'Başarılı' && r.outOk);
    const level = {
        users: n, wallMs,
        success: ok.length, failed: results.length - ok.length,
        queuedCount: results.filter(r => r.queued).length,
        queueMs: stats(results.filter(r => r.slotMs !== undefined).map(r => r.slotMs)),
        totalMs: stats(results.map(r => r.totalMs)),
        perLanguage: {},
        errors: [...new Set(results.filter(r => !(r.status === 'Başarılı' && r.outOk)).map(r => r.status))],
        runs: results
    };
    for (const language of languages) {
        const mine = ok.filter(r => r.language === language.name);
        level.perLanguage[language.name] = {
            count: mine.length,
            compileMs: stats(mine.filter(r => r.compileMs > 0).map(r => r.compileMs)),
            runMs: stats(mine.map(r => r.runMs))
        };
    }
    report.levels.push(level);

    console.log(`süre ${wallMs} ms, başarılı ${level.success}/${n}, sıraya giren ${level.queuedCount}` +
        (level.errors.length ? `, hatalar: ${level.errors.join(' | ')}` : ''));
    console.log(`kuyruk  ort ${level.queueMs?.ort} / max ${level.queueMs?.max} ms   toplam ort ${level.totalMs.ort} / p95 ${level.totalMs.p95} / max ${level.totalMs.max} ms`);
    for (const [name, s] of Object.entries(level.perLanguage)) {
        if (!s.count) continue;
        console.log(`  ${name.padEnd(22)} n=${s.count}  derleme ort ${s.compileMs ? s.compileMs.ort : '-'} ms  çalışma ort ${s.runMs.ort} ms`);
    }
    await new Promise(r => setTimeout(r, 3000));      // seviyeler arasında sistem sakinleşsin
}

if (outFile) writeFileSync(outFile, JSON.stringify(report, null, 2));
