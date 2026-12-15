// Online Compiler - kod editörü (Monaco).
//
// Monaco, VS Code'un editörüdür; dosyaları projede Scripts/monaco/ altındadır (CDN kullanılmaz, lisans: LICENSE.txt).
// Bu dosya Monaco'yu yükler ve diğer betiklere (workspaces.js, terminal.js) küçük bir API verir: window.OcEditor.
// Monaco yüklenene kadar (veya yüklenemezse) sayfadaki düz <textarea> kullanılır; API ikisinde de aynıdır.
//
// Monaco'nun kendisinden gelenler: otomatik parantez/tırnak kapatma, parantezler arasında Enter'a basınca
// "{\n    |\n}" açılması, Enter'da girintinin korunması (Python'da ":" sonrası girinti artar), renklendirme.
// Burada eklenenler:
//   - Tema: sitenin temasını izler (Scripts/theme.js); zemin ve satır numaraları Site.css'teki --code-* renkleri
//   - Workspace'teki tüm dosyalardaki adlarla (değişken, fonksiyon, sınıf) kelime tamamlama; Tab ile seçilir
//   - Tarayıcıda hata denetimi (Scripts/editor-lint.js); JavaScript'te Monaco'nun kendi denetimi
(function () {
    'use strict';

    var app = document.getElementById('terminalApp');
    var textarea = document.getElementById('CodeBox');
    if (!app || !textarea) return;

    var wrap = textarea.parentNode;
    var gutter = document.getElementById('editorGutter');
    var problemsButton = document.getElementById('editorProblems');
    var baseUrl = app.getAttribute('data-monaco-base');

    var LINT_DELAY_MS = 350;

    // Dosya uzantısına göre Monaco dili. Listede olmayanlar (.txt, .csv ...) düz metin olarak açılır.
    var LANGUAGE_BY_EXTENSION = {
        '.py': 'python',
        '.c': 'c', '.h': 'c',
        '.cpp': 'cpp', '.cc': 'cpp', '.cxx': 'cpp', '.hpp': 'cpp', '.hh': 'cpp',
        '.java': 'java',
        '.cs': 'csharp',
        '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript'
    };

    function languageFor(fileName) {
        var dot = (fileName || '').lastIndexOf('.');
        var extension = dot >= 0 ? fileName.substring(dot).toLowerCase() : '';
        return LANGUAGE_BY_EXTENSION[extension] || 'plaintext';
    }

    // ------------------------------------------------------------------
    // Durum ve olaylar
    // ------------------------------------------------------------------

    var monaco = null;
    var editor = null;
    var models = {};            // "workspaceAnahtarı/dosyaAdı" -> Monaco modeli (her dosyanın kendi geri al geçmişi olur)
    var viewStates = {};        // aynı anahtar -> imleç ve kaydırma konumu
    var emptyModel = null;
    var current = { key: null, fileName: '', content: '', enabled: false };
    var silent = false;         // editöre programla yazılırken "kullanıcı değiştirdi" sayılmasın
    var changeHandlers = [];
    var runHandlers = [];
    var filesProvider = null;   // açık workspace'in dosyaları (kelime tamamlama için)
    var fontSize = 14;          // yazı boyutu; kullanıcı yakınlaştırınca değişir (Scripts/zoom.js)

    function fireChange(value) {
        current.content = value;
        changeHandlers.forEach(function (handler) { handler(value); });
    }

    function fireRun() {
        runHandlers.forEach(function (handler) { handler(); });
    }

    // ------------------------------------------------------------------
    // Yedek: düz textarea (Monaco yüklenene kadar)
    // ------------------------------------------------------------------

    textarea.addEventListener('input', function () {
        if (!silent && !monaco) fireChange(textarea.value);
    });

    textarea.addEventListener('keydown', function (e) {
        if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            var start = textarea.selectionStart, end = textarea.selectionEnd;
            textarea.value = textarea.value.substring(0, start) + '    ' + textarea.value.substring(end);
            textarea.selectionStart = textarea.selectionEnd = start + 4;
            textarea.dispatchEvent(new Event('input'));
        } else if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            fireRun();
        }
    });

    function showInTextarea() {
        silent = true;
        textarea.disabled = !current.enabled;
        textarea.value = current.content;
        textarea.scrollTop = 0;
        textarea.scrollLeft = 0;
        textarea.dispatchEvent(new Event('input'));   // satır numaraları (site.js) güncellensin
        silent = false;
    }

    // ------------------------------------------------------------------
    // Diğer betiklerin kullandığı API
    // ------------------------------------------------------------------

    window.OcEditor = {
        /// Bir dosyayı editörde açar. key: workspace + dosya için benzersiz anahtar.
        setFile: function (key, fileName, content) {
            current = { key: key, fileName: fileName, content: content, enabled: true };
            if (editor) showInMonaco(); else showInTextarea();
        },

        /// Açık dosya yok (workspace yok): editör boş ve kilitli
        clear: function () {
            current = { key: null, fileName: '', content: '', enabled: false };
            if (editor) showInMonaco(); else showInTextarea();
        },

        getValue: function () { return current.content; },

        focus: function () {
            if (editor) editor.focus(); else textarea.focus();
        },

        /// Bir workspace silindi: dosyalarının modelleri bellekten atılsın
        forgetWorkspace: function (workspaceKey) {
            Object.keys(models).forEach(function (key) {
                if (key.indexOf(workspaceKey + '/') !== 0 || key === current.key) return;
                models[key].dispose();
                delete models[key];
                delete viewStates[key];
            });
        },

        /// Yazı boyutu (px). Monaco henüz yüklenmediyse yüklenince uygulanır (Scripts/zoom.js çağırır).
        setFontSize: function (size) {
            fontSize = size;
            // Yedek textarea ve satır numaraları Site.css'te bu değişkeni kullanır
            wrap.style.setProperty('--editor-size', size + 'px');
            if (editor) editor.updateOptions({ fontSize: size, lineHeight: Math.round(size * 1.57) });
        },

        onChange: function (handler) { changeHandlers.push(handler); },
        onRun: function (handler) { runHandlers.push(handler); },
        setFilesProvider: function (provider) { filesProvider = provider; }
    };

    // ------------------------------------------------------------------
    // Monaco
    // ------------------------------------------------------------------

    function modelFor(key, fileName, content) {
        // Satır sonları her zaman \n: kod Linux konteynerinde çalışır (Windows'ta Monaco varsayılan olarak \r\n kullanırdı)
        content = content.replace(/\r\n?/g, '\n');
        var language = languageFor(fileName);
        var model = models[key];
        if (model && model.getLanguageId() !== language) {   // dosya başka uzantıyla yeniden adlandırıldı
            model.dispose();
            model = null;
        }
        if (!model) {
            model = monaco.editor.createModel(content, language, monaco.Uri.from({ scheme: 'file', path: '/' + key }));
            model.updateOptions({ tabSize: 4, insertSpaces: true });
            model.setEOL(monaco.editor.EndOfLineSequence.LF);
            models[key] = model;
        } else if (model.getValue() !== content) {
            // İçerik dışarıdan değişti (ör. yapay zekâ yazdı): geri al (Ctrl+Z) ile eski hale dönülebilsin
            model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], function () { return null; });
        }
        return model;
    }

    function showInMonaco() {
        var model = current.key ? modelFor(current.key, current.fileName, current.content) : emptyModel;
        var previous = editor.getModel();
        silent = true;
        if (previous !== model) {
            var previousKey = keyOf(previous);
            if (previousKey) viewStates[previousKey] = editor.saveViewState();
            editor.setModel(model);
            if (current.key && viewStates[current.key]) editor.restoreViewState(viewStates[current.key]);
        }
        silent = false;
        editor.updateOptions({ readOnly: !current.enabled });
        lintNow();
        updateProblems();
    }

    function keyOf(model) {
        for (var key in models) if (models[key] === model) return key;
        return null;
    }

    function startMonaco() {
        if (!baseUrl || !window.Promise) return;
        var loader = document.createElement('script');
        loader.src = baseUrl + 'vs/loader.js';
        loader.onload = function () {
            window.require.config({ paths: { vs: baseUrl + 'vs' } });
            window.require(['vs/editor/editor.main'], function () {
                try { createEditor(window.monaco); }
                catch (e) { if (window.console) console.error('Monaco başlatılamadı', e); }
            });
        };
        document.body.appendChild(loader);
    }

    function createEditor(m) {
        monaco = m;
        configureJavaScript();
        registerCompletion();
        applySiteTheme();       // editör oluşmadan tema hazır olsun (açılırken başka renk görünmesin)

        var host = document.createElement('div');
        host.className = 'monaco-host';
        wrap.appendChild(host);

        var style = window.getComputedStyle(textarea);
        emptyModel = monaco.editor.createModel('', 'plaintext');
        editor = monaco.editor.create(host, {
            model: emptyModel,
            automaticLayout: true,               // paneller sürüklenerek boyutlanınca editör de uyar
            fontFamily: style.fontFamily,
            fontSize: fontSize,
            lineHeight: Math.round(fontSize * 1.57),
            mouseWheelZoom: false,               // Ctrl+tekerlek Scripts/zoom.js'te (boyut saklansın diye)
            tabSize: 4,
            insertSpaces: true,
            detectIndentation: false,
            autoIndent: 'full',
            autoClosingBrackets: 'always',
            autoClosingQuotes: 'always',
            autoSurround: 'languageDefined',
            bracketPairColorization: { enabled: true },
            guides: { indentation: true, bracketPairs: 'active' },
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            renderLineHighlight: 'line',
            padding: { top: 12, bottom: 12 },
            wordBasedSuggestions: 'off',         // kelimeleri aşağıdaki sağlayıcı tüm workspace'ten verir
            quickSuggestions: { other: true, comments: false, strings: false },
            suggestOnTriggerCharacters: true,
            acceptSuggestionOnEnter: 'off',      // Enter her zaman yeni satır; öneri Tab ile seçilir
            tabCompletion: 'on',
            suggest: { showWords: true, preview: true },
            fixedOverflowWidgets: true,
            ariaLabel: 'Kod'
        });

        // Kısayollar: Ctrl+Enter çalıştırır. Ctrl+S workspaces.js'te sayfa genelinde dinlenir.
        editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, fireRun);

        editor.onDidChangeModelContent(function () {
            if (silent || !current.key) return;
            if (editor.getModel() !== models[current.key]) return;
            fireChange(editor.getValue());
            scheduleLint();
        });
        monaco.editor.onDidChangeMarkers(updateProblems);

        // Web yazı tipi geç yüklenirse karakter genişlikleri yeniden ölçülsün
        if (document.fonts && document.fonts.ready)
            document.fonts.ready.then(function () { monaco.editor.remeasureFonts(); });

        // Editör sitenin temasını izler: tema menüsünden (Scripts/theme.js) başka tema seçilince renkler de değişir
        applySiteTheme();
        new MutationObserver(applySiteTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

        // Textarea'yı gizle, açık dosyayı Monaco'da göster
        var hadFocus = document.activeElement === textarea;
        wrap.classList.add('has-monaco');
        textarea.setAttribute('tabindex', '-1');
        showInMonaco();
        if (hadFocus) editor.focus();
    }

    // ------------------------------------------------------------------
    // Tema: editör sitenin temasını izler (Scripts/theme.js, <html data-theme="...">)
    // ------------------------------------------------------------------

    // Site temasına göre Monaco'nun temel teması ve sözdizimi renkleri. Zemin, satır numaraları ve seçim rengi her
    // temada Content/Site.css'teki --code-* değişkenlerinden alınır; böylece editör çevresindeki panellerle aynı olur.
    var SYNTAX = {
        'site-light': { base: 'vs', rules: [
            { token: 'comment', foreground: '8a8576', fontStyle: 'italic' },
            { token: 'string', foreground: '4d7a1f' },
            { token: 'number', foreground: 'b0641c' },
            { token: 'keyword', foreground: '2456d6' },
            { token: 'type', foreground: '8a5a00' },
            { token: 'type.identifier', foreground: '8a5a00' }
        ] },
        'site-dark': { base: 'vs-dark', rules: [
            { token: 'comment', foreground: '8a8576', fontStyle: 'italic' },
            { token: 'string', foreground: 'c3d79a' },
            { token: 'number', foreground: 'e0a86b' },
            { token: 'keyword', foreground: '8eaaf5' },
            { token: 'type', foreground: 'e7c46f' },
            { token: 'type.identifier', foreground: 'e7c46f' }
        ] },
        'vs-light': { base: 'vs', rules: [] },
        'vs-dark': { base: 'vs-dark', rules: [] },
        'hc-black': { base: 'hc-black', rules: [] },
        'github-light': { base: 'vs', rules: [
            { token: '', foreground: '24292e' },
            { token: 'comment', foreground: '6a737d' },
            { token: 'string', foreground: '032f62' },
            { token: 'number', foreground: '005cc5' },
            { token: 'keyword', foreground: 'd73a49' },
            { token: 'operator', foreground: 'd73a49' },
            { token: 'type', foreground: '6f42c1' },
            { token: 'type.identifier', foreground: '6f42c1' },
            { token: 'annotation', foreground: '6f42c1' },
            { token: 'delimiter', foreground: '24292e' }
        ] },
        'solarized-light': { base: 'vs', rules: [
            { token: '', foreground: '657b83' },
            { token: 'comment', foreground: '93a1a1', fontStyle: 'italic' },
            { token: 'string', foreground: '2aa198' },
            { token: 'number', foreground: 'd33682' },
            { token: 'keyword', foreground: '859900' },
            { token: 'operator', foreground: '859900' },
            { token: 'type', foreground: 'b58900' },
            { token: 'type.identifier', foreground: 'b58900' },
            { token: 'annotation', foreground: 'cb4b16' },
            { token: 'delimiter', foreground: '657b83' }
        ] },
        'solarized-dark': { base: 'vs-dark', rules: [
            { token: '', foreground: '839496' },
            { token: 'comment', foreground: '586e75', fontStyle: 'italic' },
            { token: 'string', foreground: '2aa198' },
            { token: 'number', foreground: 'd33682' },
            { token: 'keyword', foreground: '859900' },
            { token: 'operator', foreground: '859900' },
            { token: 'type', foreground: 'b58900' },
            { token: 'type.identifier', foreground: 'b58900' },
            { token: 'annotation', foreground: 'cb4b16' },
            { token: 'delimiter', foreground: '839496' }
        ] },
        'monokai': { base: 'vs-dark', rules: [
            { token: '', foreground: 'f8f8f2' },
            { token: 'comment', foreground: '75715e', fontStyle: 'italic' },
            { token: 'string', foreground: 'e6db74' },
            { token: 'number', foreground: 'ae81ff' },
            { token: 'keyword', foreground: 'f92672' },
            { token: 'operator', foreground: 'f92672' },
            { token: 'type', foreground: '66d9ef', fontStyle: 'italic' },
            { token: 'type.identifier', foreground: 'a6e22e' },
            { token: 'annotation', foreground: 'a6e22e' },
            { token: 'delimiter', foreground: 'f8f8f2' }
        ] },
        'dracula': { base: 'vs-dark', rules: [
            { token: '', foreground: 'f8f8f2' },
            { token: 'comment', foreground: '6272a4' },
            { token: 'string', foreground: 'f1fa8c' },
            { token: 'number', foreground: 'bd93f9' },
            { token: 'keyword', foreground: 'ff79c6' },
            { token: 'operator', foreground: 'ff79c6' },
            { token: 'type', foreground: '8be9fd', fontStyle: 'italic' },
            { token: 'type.identifier', foreground: '8be9fd' },
            { token: 'annotation', foreground: '50fa7b' },
            { token: 'delimiter', foreground: 'f8f8f2' }
        ] },
        'nord': { base: 'vs-dark', rules: [
            { token: '', foreground: 'd8dee9' },
            { token: 'comment', foreground: '616e88' },
            { token: 'string', foreground: 'a3be8c' },
            { token: 'number', foreground: 'b48ead' },
            { token: 'keyword', foreground: '81a1c1' },
            { token: 'operator', foreground: '81a1c1' },
            { token: 'type', foreground: '8fbcbb' },
            { token: 'type.identifier', foreground: '8fbcbb' },
            { token: 'annotation', foreground: 'd08770' },
            { token: 'delimiter', foreground: 'eceff4' }
        ] }
    };

    function cssVar(name, fallback) {
        var value = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    }

    /// Sayfadaki temaya uyan Monaco temasını ("oc-site") tanımlar ve uygular
    function applySiteTheme() {
        var id = document.documentElement.getAttribute('data-theme');
        var syntax = SYNTAX[id] || SYNTAX['site-light'];
        var text = cssVar('--code-text', '#26251e');
        var colors = {
            'editor.background': cssVar('--code-bg', '#f8f7f4'),
            'editor.foreground': text,
            'editorGutter.background': cssVar('--code-gutter', '#f1f0ec'),
            'editorLineNumber.foreground': cssVar('--code-muted', '#8a877e'),
            'editorLineNumber.activeForeground': text,
            'editorWidget.background': cssVar('--surface', '#f5f4f1'),
            'editorWidget.border': cssVar('--code-border', '#cdcac1')
        };
        if (syntax.base !== 'hc-black') {
            colors['editor.lineHighlightBackground'] = text + '0f';
            colors['editor.lineHighlightBorder'] = '#00000000';
            colors['editor.selectionBackground'] = cssVar('--action', '#2456d6') + '47';
        }
        monaco.editor.defineTheme('oc-site', { base: syntax.base, inherit: true, rules: syntax.rules, colors: colors });
        monaco.editor.setTheme('oc-site');
    }

    // ------------------------------------------------------------------
    // JavaScript: Monaco'nun kendi denetleyicisi (yalnızca sözdizimi)
    // ------------------------------------------------------------------

    function configureJavaScript() {
        var js = monaco.languages.typescript && monaco.languages.typescript.javascriptDefaults;
        if (!js) return;
        // Anlam denetimi kapalı: Node'un require/process gibi adlarını tanımadığı için yanlış uyarı verirdi.
        js.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
        js.setCompilerOptions({
            target: monaco.languages.typescript.ScriptTarget.ES2020,
            allowNonTsExtensions: true,
            allowJs: true,
            module: monaco.languages.typescript.ModuleKind.CommonJS
        });
    }

    // ------------------------------------------------------------------
    // Hata denetimi (Scripts/editor-lint.js)
    // ------------------------------------------------------------------

    var lintTimer = null;

    function scheduleLint() {
        clearTimeout(lintTimer);
        lintTimer = setTimeout(lintNow, LINT_DELAY_MS);
    }

    function lintNow() {
        clearTimeout(lintTimer);
        var model = editor && editor.getModel();
        if (!model || !window.OcLint) return;
        var language = model.getLanguageId();
        var markers = [];
        if (language !== 'javascript' && model !== emptyModel) {
            markers = window.OcLint.analyze(model.getValue(), language).problems.map(function (p) {
                return {
                    startLineNumber: p.line, startColumn: p.column,
                    endLineNumber: p.endLine, endColumn: p.endColumn,
                    message: p.message,
                    severity: p.warning ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error,
                    source: 'Ön denetim'
                };
            });
        }
        monaco.editor.setModelMarkers(model, 'oc-lint', markers);
    }

    // Pane başlığındaki "N sorun" düğmesi: tıklanınca bir sonraki hataya gider ve açıklamasını gösterir
    function updateProblems() {
        if (!problemsButton || !editor) return;
        var model = editor.getModel();
        var markers = model ? monaco.editor.getModelMarkers({ resource: model.uri }) : [];
        var errors = markers.filter(function (m) { return m.severity >= monaco.MarkerSeverity.Warning; });
        problemsButton.classList.toggle('d-none', errors.length === 0);
        problemsButton.textContent = errors.length + ' sorun';
        problemsButton.title = errors.length ? errors[0].startLineNumber + '. satır: ' + errors[0].message : '';
    }

    if (problemsButton) {
        problemsButton.addEventListener('click', function () {
            if (!editor) return;
            editor.focus();
            editor.trigger('problems', 'editor.action.marker.next', null);
        });
    }

    // ------------------------------------------------------------------
    // Kelime tamamlama: workspace'teki tüm dosyalardaki adlar + dilin anahtar kelimeleri
    // ------------------------------------------------------------------

    var C_KEYWORDS = 'auto break case char const continue default do double else enum extern float for goto if inline int long ' +
                     'return short signed sizeof static struct switch typedef union unsigned void volatile while ' +
                     'include define printf scanf puts getchar malloc calloc free strlen strcpy strcmp NULL';
    var KEYWORDS = {
        python: ('False None True and as assert async await break class continue def del elif else except finally for from ' +
                 'global if import in is lambda nonlocal not or pass raise return try while with yield ' +
                 'print input len range int float str bool list dict set tuple enumerate zip map filter sorted reversed ' +
                 'sum min max abs round open isinstance type super self __init__ __name__ __main__').split(' '),
        c: C_KEYWORDS.split(' '),
        cpp: (C_KEYWORDS + ' bool true false class namespace template typename public private protected virtual override ' +
              'new delete this nullptr using std cout cin endl string vector map set pair make_pair push_back size').split(' '),
        java: ('abstract boolean break byte case catch char class continue default do double else enum extends final finally ' +
               'float for if implements import instanceof int interface long new package private protected public return ' +
               'short static super switch this throw throws try void while true false null var String System out println ' +
               'print printf Scanner nextInt nextLine ArrayList List Map HashMap Math Integer Double').split(' '),
        csharp: ('abstract as base bool break byte case catch char class const continue decimal default do double else enum ' +
                 'false finally float for foreach if in int interface internal is long namespace new null object out override ' +
                 'private protected public readonly ref return static string struct switch this throw true try using var ' +
                 'virtual void while async await Console WriteLine ReadLine Write List Dictionary Math Length Count').split(' '),
        javascript: []      // JavaScript'te anahtar kelimeleri ve açık dosyanın adlarını Monaco'nun kendisi önerir
    };

    // Tanım satırlarını bulan desenler: bunlar listede üstte ve türüyle (fonksiyon/sınıf) gösterilir
    var C_DEFINITIONS = [
        { kind: 'Class', pattern: /\b(?:class|struct|interface|enum|record|namespace)\s+([\p{L}_][\p{L}\p{N}_]*)/gu },
        { kind: 'Function', pattern: /\b([\p{L}_][\p{L}\p{N}_]*)\s*\([^;{}()]*\)\s*(?:const\s*)?(?:throws\s+[\w.,\s]+)?\{/gu }
    ];
    var DEFINITIONS = {
        python: [
            { kind: 'Function', pattern: /^[ \t]*(?:async[ \t]+)?def[ \t]+([\p{L}_][\p{L}\p{N}_]*)/gmu },
            { kind: 'Class', pattern: /^[ \t]*class[ \t]+([\p{L}_][\p{L}\p{N}_]*)/gmu },
            { kind: 'Variable', pattern: /^[ \t]*([\p{L}_][\p{L}\p{N}_]*)[ \t]*(?::[^=\n]*)?=(?!=)/gmu }
        ],
        c: C_DEFINITIONS, cpp: C_DEFINITIONS, java: C_DEFINITIONS, csharp: C_DEFINITIONS,
        javascript: [
            { kind: 'Function', pattern: /\bfunction\s*\*?\s*([\p{L}_$][\p{L}\p{N}_$]*)/gu },
            { kind: 'Class', pattern: /\bclass\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu },
            { kind: 'Variable', pattern: /\b(?:const|let|var)\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu }
        ]
    };
    var NOT_A_FUNCTION = { 'if': 1, 'for': 1, 'while': 1, 'switch': 1, 'catch': 1, 'foreach': 1, 'using': 1, 'lock': 1, 'return': 1, 'sizeof': 1 };
    var WORD = /[\p{L}_$][\p{L}\p{N}_$]*/gu;

    function registerCompletion() {
        ['python', 'c', 'cpp', 'java', 'csharp', 'javascript'].forEach(function (language) {
            monaco.languages.registerCompletionItemProvider(language, {
                provideCompletionItems: function (model, position) {
                    return { suggestions: suggestionsFor(model, position, language) };
                }
            });
        });
    }

    function suggestionsFor(model, position, language) {
        var word = model.getWordUntilPosition(position);
        var range = {
            startLineNumber: position.lineNumber, endLineNumber: position.lineNumber,
            startColumn: word.startColumn, endColumn: word.endColumn
        };
        var Kind = monaco.languages.CompletionItemKind;
        var items = {};      // ad -> öneri (aynı ad bir kez)

        function add(label, kind, detail, rank) {
            if (label.length < 2) return;
            var existing = items[label];
            if (existing && existing.rank <= rank) return;
            items[label] = { label: label, kind: Kind[kind], detail: detail, insertText: label, range: range,
                             sortText: rank + label.toLowerCase(), rank: rank };
        }

        var files = filesProvider ? filesProvider() || [] : [];
        // Açık dosyanın en güncel hali modelin kendisindedir
        var currentFile = current.fileName;
        files.forEach(function (file) {
            var isCurrent = file.name === currentFile;
            var fileLanguage = languageFor(file.name);
            if (fileLanguage !== language) return;                     // ör. .txt/.csv dosyalarındaki kelimeler önerilmez
            if (language === 'javascript' && isCurrent) return;        // açık JS dosyasını Monaco zaten biliyor
            var text = isCurrent ? model.getValue() : file.content;
            var code = window.OcLint ? window.OcLint.analyze(text, language).code : text;

            (DEFINITIONS[language] || []).forEach(function (definition) {
                definition.pattern.lastIndex = 0;
                var match;
                while ((match = definition.pattern.exec(code)) !== null) {
                    if (definition.kind === 'Function' && NOT_A_FUNCTION[match[1]]) continue;
                    add(match[1], definition.kind, file.name, definition.kind === 'Variable' ? 1 : 0);
                }
            });

            var counts = {};
            WORD.lastIndex = 0;
            var m;
            while ((m = WORD.exec(code)) !== null) counts[m[0]] = (counts[m[0]] || 0) + 1;
            Object.keys(counts).forEach(function (name) {
                // Şu an yazılmakta olan kelimenin kendisi (dosyada başka yerde geçmiyorsa) önerilmez
                if (isCurrent && name === word.word && counts[name] === 1) return;
                if (/^\d/.test(name)) return;
                add(name, 'Text', file.name, 2);
            });
        });

        (KEYWORDS[language] || []).forEach(function (keyword) { add(keyword, 'Keyword', 'anahtar kelime', 3); });

        return Object.keys(items).map(function (label) {
            var item = items[label];
            delete item.rank;
            return item;
        });
    }

    // Sayfadaki diğer betikler (jQuery, Bootstrap ...) çalıştıktan sonra yükle: Monaco'nun yükleyicisi
    // global "define" tanımlar ve sonradan yüklenen betiklerin çalışma biçimini değiştirebilirdi.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startMonaco);
    else startMonaco();
})();
