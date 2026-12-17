// Eski Scripts/editor-lint.js'in modül hâli (mantık aynı). Editor.svelte CodeMirror'un lint eklentisiyle çağırır.
// Online Compiler - tarayıcıda hızlı hata denetimi (derlemeden / çalıştırmadan önce).
//
// Sunucuya istek atmaz, konteyner açmaz; yazmayı bırakınca editör (Scripts/editor.js) burayı çağırır.
// Gerçek bir derleyici değildir, yalnızca en sık yapılan hataları yakalar:
//   - Tüm dillerde: kapatılmamış / fazladan / yanlış eşleşen parantezler ( ) [ ] { },
//     kapatılmamış tırnaklar ve yorumlar.
//   - Python'da ayrıca: ':' ile biten satırdan sonra girinti bekleme, beklenmeyen girinti,
//     eşleşmeyen girinti, sekme/boşluk karışıklığı, if/for/def ... satırında eksik ':'.
//
// OcLint.analyze(metin, dil) => { problems: [{ line, column, endLine, endColumn, message, warning }], code }
// "code": metinlerin ve yorumların içi boşlukla değiştirilmiş kod (satır/sütunlar aynı kalır).

// Dillerin yorum ve metin kuralları
var C_LIKE = { line: '//', block: true };
var CONFIG = {
    python: { line: '#', block: false, triple: true, rawEscapes: true },
    c: C_LIKE,
    cpp: C_LIKE,
    java: { line: '//', block: true, triple: true },                  // Java text block: """ ... """
    csharp: { line: '//', block: true, triple: true, verbatim: true }, // C#: @"..." ve """ ... """
    javascript: { line: '//', block: true, template: true },          // `şablon ${metin}`
    rust: { line: '//', block: true, rust: true }                      // 'a yaşam süresi, r#"ham metin"#, çok satırlı "..."
};
var CLOSING = { ')': '(', ']': '[', '}': '{' };
var MAX_PROBLEMS = 30;

function analyze(text, language) {
    var cfg = CONFIG[language];
    if (!cfg) return { problems: [], code: text };

    var n = text.length;
    var code = text.split('');            // metin ve yorum içleri burada boşlukla silinir
    var problems = [];
    var stack = [];                       // açık parantezler: { ch, index }
    var continuationLines = {};           // çok satırlı metnin içinde başlayan satırlar (Python girintisi için)

    // Satır başlarının indeksleri: indeks -> satır/sütun çevirisi için
    var lineStarts = [0];
    for (var k = 0; k < n; k++) if (text.charCodeAt(k) === 10) lineStarts.push(k + 1);

    function position(index) {
        var low = 0, high = lineStarts.length - 1;
        while (low < high) {
            var mid = (low + high + 1) >> 1;
            if (lineStarts[mid] <= index) low = mid; else high = mid - 1;
        }
        return { line: low + 1, column: index - lineStarts[low] + 1 };
    }

    function report(from, to, message, warning) {
        if (problems.length >= MAX_PROBLEMS) return;
        var a = position(from), b = position(Math.max(from + 1, to));
        problems.push({ line: a.line, column: a.column, endLine: b.line, endColumn: b.column, message: message, warning: !!warning });
    }

    function blank(from, to) {
        for (var j = from; j < to && j < n; j++) if (code[j] !== '\n') code[j] = ' ';
    }

    // from..to arasında başlayan satırları "devam satırı" olarak işaretler
    function markContinuation(from, to) {
        var first = position(from).line, last = position(Math.min(to, n - 1)).line;
        for (var line = first + 1; line <= last; line++) continuationLines[line] = true;
    }

    var i = 0;
    while (i < n) {
        var ch = text[i];

        // Tek satırlık yorum
        if (text.substr(i, cfg.line.length) === cfg.line) {
            var end = text.indexOf('\n', i);
            if (end < 0) end = n;
            blank(i, end);
            i = end;
            continue;
        }

        // Çok satırlı yorum /* ... */
        if (cfg.block && ch === '/' && text[i + 1] === '*') {
            var close = text.indexOf('*/', i + 2);
            if (close < 0) {
                report(i, i + 2, 'Yorum kapatılmamış: "/*" ile açılan yorumun sonunda "*/" yok.');
                blank(i, n);
                break;
            }
            blank(i, close + 2);
            i = close + 2;
            continue;
        }

        if (cfg.rust) {
            // Yaşam süresi ('a, 'static): karakter değil. 'a' ise karakterdir.
            if (ch === "'" && /[A-Za-z_]/.test(text[i + 1] || '') && text[i + 2] !== "'") {
                i += 2;
                continue;
            }
            // Ham metin: r"..." / r#"..."# (b ön ekiyle de); içinde kaçış yoktur
            var raw = /^b?r(#*)"/.exec(text.substr(i, 260));
            if (raw && !/[A-Za-z0-9_]/.test(text[i - 1] || '')) {
                var opening = raw[0].length;
                var closing = '"' + raw[1];
                var rawEnd = text.indexOf(closing, i + opening);
                if (rawEnd < 0) {
                    report(i, i + opening, 'Ham metin kapatılmamış: ' + raw[0] + ' ile açılan metnin sonunda ' + closing + ' yok.');
                    blank(i + opening, n);
                    break;
                }
                blank(i + opening, rawEnd);
                markContinuation(i, rawEnd);
                i = rawEnd + closing.length;
                continue;
            }
        }

        if (ch === '"' || ch === "'" || (cfg.template && ch === '`')) {
            i = readString(i, ch);
            continue;
        }

        if (ch === '(' || ch === '[' || ch === '{') {
            stack.push({ ch: ch, index: i });
        } else if (CLOSING[ch]) {
            var top = stack[stack.length - 1];
            if (!top) {
                report(i, i + 1, 'Fazladan "' + ch + '": bununla eşleşen bir açılış parantezi yok.');
            } else if (top.ch !== CLOSING[ch]) {
                report(i, i + 1, '"' + top.ch + '" ile açılan parantez (' + position(top.index).line +
                                 '. satır) "' + ch + '" ile kapatılmış.');
                stack.pop();
            } else {
                stack.pop();
            }
        }
        i++;
    }

    for (var s = 0; s < stack.length; s++)
        report(stack[s].index, stack[s].index + 1, '"' + stack[s].ch + '" kapatılmamış: eşleşen "' +
               { '(': ')', '[': ']', '{': '}' }[stack[s].ch] + '" yok.');

    // Bir metni (tırnak içini) okur; metnin bittiği yerden sonraki indeksi döndürür
    function readString(start, quote) {
        var j;
        // C# verbatim metin: @"..." (ters bölü kaçış değildir, "" bir tırnaktır, birden çok satır olabilir)
        if (cfg.verbatim && quote === '"' && (text[start - 1] === '@' || (text[start - 1] === '$' && text[start - 2] === '@'))) {
            j = start + 1;
            while (j < n) {
                if (text[j] === '"') {
                    if (text[j + 1] === '"') { j += 2; continue; }
                    break;
                }
                j++;
            }
            if (j >= n) {
                report(start, start + 1, 'Metin kapatılmamış: @" ile açılan metnin sonunda " yok.');
                blank(start + 1, n);
                return n;
            }
            blank(start + 1, j);
            markContinuation(start, j);
            return j + 1;
        }

        // Üç tırnaklı metin: """ ... """ veya ''' ... '''
        if (cfg.triple && text.substr(start, 3) === quote + quote + quote) {
            var triple = quote + quote + quote;
            j = start + 3;
            while (j < n) {
                if (text[j] === '\\' && cfg.rawEscapes) { j += 2; continue; }
                if (text.substr(j, 3) === triple) break;
                j++;
            }
            if (j >= n) {
                report(start, start + 3, 'Çok satırlı metin kapatılmamış: ' + triple + ' ile açılan metnin sonunda ' + triple + ' yok.');
                blank(start + 3, n);
                markContinuation(start, n);
                return n;
            }
            blank(start + 3, j);
            markContinuation(start, j);
            return j + 3;
        }

        // Tek satırlık metin (JavaScript `şablon` metni birden çok satır olabilir)
        j = start + 1;
        while (j < n) {
            var c = text[j];
            if (c === '\\') { j += 2; continue; }          // kaçış; satır sonundaki \ metni sonraki satıra taşır
            if (c === quote) break;
            if (c === '\n' && quote !== '`' && !(cfg.rust && quote === '"')) break;  // Rust metinleri çok satırlı olabilir
            j++;
        }
        if (j >= n || text[j] !== quote) {
            report(start, Math.min(j, n), quote === "'" && language !== 'python' && language !== 'javascript'
                ? 'Karakter kapatılmamış: \' ile açılan karakterin sonunda \' yok.'
                : 'Metin kapatılmamış: ' + quote + ' ile açılan metnin sonunda ' + quote + ' yok.');
            blank(start + 1, j);
            return j;
        }
        blank(start + 1, j);
        markContinuation(start, j);
        return j + 1;
    }

    var codeText = code.join('');
    if (language === 'python') checkPythonIndentation(codeText, continuationLines, report, lineStarts);

    problems.sort(function (a, b) { return a.line - b.line || a.column - b.column; });
    return { problems: problems, code: codeText };
}

// ------------------------------------------------------------------
// Python girinti kuralları
// ------------------------------------------------------------------

var BLOCK_KEYWORDS = /^(?:async\s+)?(?:if|elif|else|for|while|def|class|try|except|finally|with)\b/;

function indentWidth(indent) {
    var width = 0;
    for (var i = 0; i < indent.length; i++)
        width = indent[i] === '\t' ? (Math.floor(width / 8) + 1) * 8 : width + 1;
    return width;
}

function checkPythonIndentation(code, continuationLines, report, lineStarts) {
    var lines = code.split('\n');
    var logical = [];          // mantıksal satırlar: parantez içinde veya \ ile devam eden satırlar birleşir
    var current = null;
    var depth = 0;
    var backslash = false;

    function lineReport(lineNo, from, to, message) {
        var start = lineStarts[lineNo - 1];
        report(start + from, start + Math.max(to, from + 1), message);
    }

    for (var li = 0; li < lines.length; li++) {
        var line = lines[li];
        var lineNo = li + 1;
        var continued = depth > 0 || backslash || continuationLines[lineNo];
        if (!continued) {
            if (line.trim() === '') { backslash = false; continue; }   // boş veya yalnızca yorum
            current = { line: lineNo, indent: /^[ \t]*/.exec(line)[0], text: '', topColon: false, length: line.length };
            logical.push(current);
        }
        for (var k = 0; k < line.length; k++) {
            var c = line[k];
            if (c === '(' || c === '[' || c === '{') depth++;
            else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
            else if (c === ':' && depth === 0 && line[k + 1] !== '=' && current) current.topColon = true;
        }
        if (current) current.text += ' ' + line;
        backslash = /\\[ \t]*$/.test(line);
    }

    // Sekme / boşluk karışıklığı: dosyadaki ilk girinti hangisiyle yapıldıysa hep o kullanılmalı
    var indentChar = null;
    logical.forEach(function (lg) {
        if (!lg.indent) return;
        if (lg.indent.indexOf(' ') >= 0 && lg.indent.indexOf('\t') >= 0) {
            lineReport(lg.line, 0, lg.indent.length, 'Girintide sekme ve boşluk karışık kullanılmış.');
            return;
        }
        if (!indentChar) indentChar = lg.indent[0];
        else if (lg.indent[0] !== indentChar)
            lineReport(lg.line, 0, lg.indent.length, 'Girinti tutarsız: dosyada hem sekme hem boşluk kullanılıyor.');
    });

    var stack = [0];
    var previous = null;
    logical.forEach(function (lg) {
        var text = lg.text.trim();
        var width = indentWidth(lg.indent);
        var top = stack[stack.length - 1];
        var from = lg.indent.length, to = lg.length;

        if (previous && previous.endsWithColon) {
            if (width > top) {
                stack.push(width);
            } else {
                lineReport(lg.line, from, to, 'Bu satır girintili olmalı: ' + previous.line + '. satır ":" ile bitiyor ve bir blok başlatıyor.');
                dedent(lg, width);
            }
        } else if (width > top) {
            lineReport(lg.line, 0, to, 'Beklenmeyen girinti: önceki satır bir blok başlatmıyor (sonunda ":" yok).');
        } else if (width < top) {
            dedent(lg, width);
        }

        if (BLOCK_KEYWORDS.test(text) && !lg.topColon)
            lineReport(lg.line, from, to, 'Satırın sonunda ":" eksik.');

        lg.endsWithColon = /:\s*$/.test(text);
        previous = lg;
    });

    if (previous && previous.endsWithColon)
        lineReport(previous.line, previous.indent.length, previous.length,
                   'Blok boş: ":" ile biten satırdan sonra girintili en az bir satır gerekiyor (boş blok için "pass" yazın).');

    function dedent(lg, width) {
        while (stack.length > 1 && stack[stack.length - 1] > width) stack.pop();
        if (stack[stack.length - 1] !== width) {
            lineReport(lg.line, 0, lg.length, 'Girinti önceki satırların hiçbiriyle eşleşmiyor.');
            stack.push(width);
        }
    }
}

export { analyze };
