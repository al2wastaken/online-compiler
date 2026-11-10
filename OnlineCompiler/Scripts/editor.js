// Online Compiler - kod editörü (Monaco).
//
// Monaco, VS Code'un editörüdür; dosyaları projede Scripts/monaco/ altındadır (CDN kullanılmaz, lisans: LICENSE.txt).
// Bu dosya Monaco'yu yükler ve diğer betiklere (workspaces.js, terminal.js) küçük bir API verir: window.OcEditor.
// Monaco yüklenene kadar (veya yüklenemezse) sayfadaki düz <textarea> kullanılır; API ikisinde de aynıdır.
//
// Monaco'nun kendisinden gelenler: otomatik parantez/tırnak kapatma, parantezler arasında Enter'a basınca
// "{\n    |\n}" açılması, Enter'da girintinin korunması (Python'da ":" sonrası girinti artar), renklendirme.
// Burada eklenenler:
//   - Temalar (kullanıcının seçimi tarayıcıda saklanır)
//   - Workspace'teki tüm dosyalardaki adlarla (değişken, fonksiyon, sınıf) kelime tamamlama; Tab ile seçilir
//   - Tarayıcıda hata denetimi (Scripts/editor-lint.js); JavaScript'te Monaco'nun kendi denetimi
(function () {
    'use strict';

    var app = document.getElementById('terminalApp');
    var textarea = document.getElementById('CodeBox');
    if (!app || !textarea) return;

    var wrap = textarea.parentNode;
    var gutter = document.getElementById('editorGutter');
    var themeSelect = document.getElementById('editorTheme');
    var problemsButton = document.getElementById('editorProblems');
    var baseUrl = app.getAttribute('data-monaco-base');

    var THEME_KEY = 'oc-editor-theme';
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
        defineThemes();
        configureJavaScript();
        registerCompletion();

        var host = document.createElement('div');
        host.className = 'monaco-host';
        wrap.appendChild(host);

        var style = window.getComputedStyle(textarea);
        emptyModel = monaco.editor.createModel('', 'plaintext');
        editor = monaco.editor.create(host, {
            model: emptyModel,
            theme: savedTheme(),
            automaticLayout: true,               // paneller sürüklenerek boyutlanınca editör de uyar
            fontFamily: style.fontFamily,
            fontSize: 14,
            lineHeight: 22,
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

        // Siteyi açık/koyu temaya çevirince "Site" teması da renklerini güncellesin
        new MutationObserver(function () {
            defineSiteTheme();
            if (savedTheme() === 'oc-site') monaco.editor.setTheme('oc-site');
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

        // Textarea'yı gizle, açık dosyayı Monaco'da göster
        var hadFocus = document.activeElement === textarea;
        wrap.classList.add('has-monaco');
        textarea.setAttribute('tabindex', '-1');
        setupThemeSelect();
        showInMonaco();
        if (hadFocus) editor.focus();
    }

    // ------------------------------------------------------------------
    // Temalar
    // ------------------------------------------------------------------

    var THEMES = [
        { id: 'oc-site', name: 'Site' },
        { id: 'vs-dark', name: 'VS Koyu' },
        { id: 'vs', name: 'VS Açık' },
        { id: 'hc-black', name: 'Yüksek kontrast' },
        { id: 'monokai', name: 'Monokai' },
        { id: 'solarized-dark', name: 'Solarized Koyu' },
        { id: 'github-light', name: 'GitHub Açık' }
    ];

    function savedTheme() {
        var id = null;
        try { id = localStorage.getItem(THEME_KEY); } catch (e) { }
        for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return id;
        return 'oc-site';
    }

    function cssVar(name, fallback) {
        var value = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    }

    // "Site" teması: editörün eski renkleri (Content/Site.css'teki --code-* değişkenleri)
    function defineSiteTheme() {
        monaco.editor.defineTheme('oc-site', {
            base: 'vs-dark',
            inherit: true,
            rules: [
                { token: 'comment', foreground: '8a8576', fontStyle: 'italic' },
                { token: 'string', foreground: 'c3d79a' },
                { token: 'number', foreground: 'e0a86b' },
                { token: 'keyword', foreground: '8eaaf5' },
                { token: 'type', foreground: 'e7c46f' },
                { token: 'type.identifier', foreground: 'e7c46f' }
            ],
            colors: {
                'editor.background': cssVar('--code-bg', '#1c1b18'),
                'editor.foreground': cssVar('--code-text', '#e6e4de'),
                'editorGutter.background': cssVar('--code-gutter', '#181714'),
                'editorLineNumber.foreground': cssVar('--code-muted', '#77746b'),
                'editorLineNumber.activeForeground': cssVar('--code-text', '#e6e4de'),
                'editor.lineHighlightBackground': '#ffffff0a',
                'editor.selectionBackground': '#8eaaf547'
            }
        });
    }

    function defineThemes() {
        defineSiteTheme();
        monaco.editor.defineTheme('monokai', {
            base: 'vs-dark',
            inherit: true,
            rules: [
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
            ],
            colors: {
                'editor.background': '#272822',
                'editor.foreground': '#f8f8f2',
                'editor.lineHighlightBackground': '#3e3d32',
                'editor.selectionBackground': '#49483e',
                'editorCursor.foreground': '#f8f8f0',
                'editorLineNumber.foreground': '#90908a',
                'editorIndentGuide.background1': '#464741'
            }
        });
        monaco.editor.defineTheme('solarized-dark', {
            base: 'vs-dark',
            inherit: true,
            rules: [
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
            ],
            colors: {
                'editor.background': '#002b36',
                'editor.foreground': '#839496',
                'editor.lineHighlightBackground': '#073642',
                'editor.selectionBackground': '#274642',
                'editorCursor.foreground': '#d30102',
                'editorLineNumber.foreground': '#586e75'
            }
        });
        monaco.editor.defineTheme('github-light', {
            base: 'vs',
            inherit: true,
            rules: [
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
            ],
            colors: {
                'editor.background': '#ffffff',
                'editor.foreground': '#24292e',
                'editor.lineHighlightBackground': '#f6f8fa',
                'editor.selectionBackground': '#c8e1ff',
                'editorLineNumber.foreground': '#959da5',
                'editorLineNumber.activeForeground': '#24292e'
            }
        });
    }

    function setupThemeSelect() {
        if (!themeSelect) return;
        themeSelect.textContent = '';
        THEMES.forEach(function (theme) {
            var option = document.createElement('option');
            option.value = theme.id;
            option.textContent = theme.name;
            themeSelect.appendChild(option);
        });
        themeSelect.value = savedTheme();
        themeSelect.disabled = false;
        themeSelect.classList.remove('d-none');
        themeSelect.addEventListener('change', function () {
            monaco.editor.setTheme(themeSelect.value);
            try { localStorage.setItem(THEME_KEY, themeSelect.value); } catch (e) { }
            editor.focus();
        });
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
