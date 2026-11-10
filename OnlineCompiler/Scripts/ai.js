// Online Compiler - yapay zekâ ile kod yazma ve workspace anlatımı.
//
// İki özellik aynı kullanım hakkını paylaşır:
//   - "AI ile yaz": açık dosyaya kod yazdırır (aşağıda).
//   - "Anlat": workspace'in nasıl çalıştığını öğretici bir dille anlattırır ve workspace ile birlikte saklar
//     (dosyanın sonundaki bölüm).
//
// "AI ile yaz" düğmesi bir pencere açar; kullanıcı ne istediğini yazar. Açık workspace'in TÜM dosyaları,
// hedef dosyanın adı ve yönerge Ai.ashx'e gönderilir. Sunucu Gemini'den hedef dosyanın yeni içeriğini
// alır; bu içerik doğrudan dosyaya yazılır ve workspace normal şekilde kaydedilir. Bildirimdeki
// "Geri al" düğmesi dosyayı eski haline döndürür.
//
// API anahtarı tarayıcıya hiç gelmez; Gemini'ye yalnızca sunucu bağlanır.
//
// Kullanım hakkı sunucuda (veritabanında) tutulur: giriş yapmamış kullanıcı 1 kez, giriş yapmış kullanıcı
// 30 dakikada 20 kez (web.config). Pencere açılınca kalan hak gösterilir; hak yoksa "Kodu üret" kapanır.
// Giriş yapmamış kullanıcı için tarayıcı parmak izi de gönderilir (Scripts/fingerprint.js).
(function () {
    'use strict';

    var dataElement = document.getElementById('appData');
    var button = document.getElementById('aiButton');
    var dialog = document.getElementById('aiDialog');
    if (!dataElement || !button || !dialog || !document.getElementById('explainDialog')) return;

    var settings = {};
    try { settings = (JSON.parse(dataElement.textContent || '{}').ai) || {}; } catch (e) { }
    if (!settings.enabled) return;     // sunucuda API anahtarı yok: düğme gizli kalır

    var maxPrompt = settings.maxPrompt || 2000;
    var promptBox = document.getElementById('aiPrompt');
    var targetFile = document.getElementById('aiTargetFile');
    var targetLanguage = document.getElementById('aiTargetLanguage');
    var counter = document.getElementById('aiCounter');
    var errorBox = document.getElementById('aiDialogError');
    var generateButton = document.getElementById('aiGenerate');
    var cancelButton = document.getElementById('aiCancel');
    var quotaBox = document.getElementById('aiQuota');

    var target = null;       // pencere açıldığındaki workspace ve dosya
    var busy = false;
    var request = null;      // süren istek (Vazgeç ile iptal edilir)
    var noQuota = false;     // kullanım hakkı bitti mi (sunucu söyler)

    button.classList.remove('d-none');
    promptBox.maxLength = maxPrompt;

    function workspaces() {
        return window.OcWorkspaces;
    }

    // Giriş yapmamış kullanıcının kotası için tarayıcı parmak izi (Scripts/fingerprint.js)
    function fingerprint() {
        return window.OcFingerprint ? window.OcFingerprint() : '';
    }

    function postJson(url, body, signal) {
        return fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-OC-Request': '1' },
            body: JSON.stringify(body),
            signal: signal
        }).then(function (response) {
            return response.json().catch(function () { return {}; }).then(function (json) {
                if (!response.ok || json.error)
                    throw new Error(json.error || ('Sunucu hatası (' + response.status + ').'));
                return json;
            });
        });
    }

    // Kalan hakkı verilen kutuda gösterir; hak yoksa giriş/kayıt bağlantıları çıkar. Hak bittiyse true döner.
    // İki pencere (AI ile yaz, Anlat) aynı hakkı kullanır.
    function renderQuota(box, q) {
        box.textContent = '';
        var empty = q.remaining <= 0;
        box.className = 'ai-quota' + (empty ? ' is-empty' : '');
        if (empty) {
            box.appendChild(document.createTextNode(q.message || 'Kullanım hakkınız bitti.'));
            if (!q.loggedIn) {
                box.appendChild(document.createTextNode(' '));
                box.appendChild(link(settings.loginUrl, 'Giriş yap'));
                box.appendChild(document.createTextNode(' · '));
                box.appendChild(link(settings.registerUrl, 'Kayıt ol'));
            }
        } else if (q.loggedIn) {
            box.textContent = 'Kalan hak: ' + q.remaining + ' / ' + q.limit + ' (her ' + q.windowMinutes + ' dakikada)';
        } else {
            box.textContent = 'Giriş yapmadan ' + q.remaining + ' deneme hakkınız var. ' +
                'Daha fazlası için giriş yapın.';
        }
        return empty;
    }

    // "AI ile yaz" penceresi: hak yoksa "Kodu üret" kapanır
    function showQuota(q) {
        noQuota = renderQuota(quotaBox, q);
        generateButton.disabled = busy || noQuota;
    }

    function link(href, text) {
        var a = document.createElement('a');
        a.href = href;
        a.textContent = text;
        return a;
    }

    function loadQuota() {
        quotaBox.className = 'ai-quota';
        quotaBox.textContent = 'Kullanım hakkı kontrol ediliyor…';
        postJson(settings.url + '?action=quota', { fingerprint: fingerprint() })
            .then(showQuota)
            .catch(function (err) { quotaBox.textContent = err.message; });
    }

    function updateCounter() {
        counter.textContent = promptBox.value.length + ' / ' + maxPrompt;
    }

    function setBusy(value) {
        busy = value;
        promptBox.disabled = value;
        generateButton.disabled = value || noQuota;
        generateButton.textContent = value ? 'Üretiliyor…' : 'Kodu üret';
        dialog.classList.toggle('is-busy', value);
    }

    function open() {
        target = workspaces() ? workspaces().activeTarget() : null;
        if (!target) {
            workspaces().notify('Önce soldan bir workspace seçin veya oluşturun.', 'error');
            return;
        }
        targetFile.textContent = target.fileName;
        targetLanguage.textContent = '(' + target.languageName + ')';
        errorBox.textContent = '';
        noQuota = false;
        setBusy(false);
        updateCounter();
        dialog.showModal();
        promptBox.focus();
        loadQuota();
    }

    function close() {
        if (request) request.abort();
        request = null;
        setBusy(false);
        if (dialog.open) dialog.close();
    }

    function generate() {
        if (busy || !target) return;
        var prompt = promptBox.value.trim();
        if (!prompt) {
            errorBox.textContent = 'Yapay zekâya ne yazmasını istediğinizi yazın.';
            promptBox.focus();
            return;
        }

        errorBox.textContent = '';
        setBusy(true);
        request = new AbortController();
        var sent = target;

        postJson(settings.url, {
            languageId: sent.languageId,
            targetFile: sent.fileName,
            prompt: prompt,
            files: sent.files,
            fingerprint: fingerprint()
        }, request.signal).then(function (result) {
            request = null;
            var previous = workspaces().replaceFileContent(sent.workspaceKey, sent.fileName, result.code);
            if (previous === null) {
                setBusy(false);
                errorBox.textContent = 'Workspace veya dosya bu arada silinmiş; kod yazılamadı.';
                return;
            }
            promptBox.value = '';
            close();
            var remaining = typeof result.remaining === 'number' ? ' (kalan hak: ' + result.remaining + ')' : '';
            workspaces().notify(
                sent.fileName + ' yapay zekâ ile yazıldı' + remaining + '. ' + (result.summary || ''),
                'success',
                {
                    label: 'Geri al',
                    onClick: function () {
                        if (workspaces().replaceFileContent(sent.workspaceKey, sent.fileName, previous) !== null)
                            workspaces().notify(sent.fileName + ' eski haline döndürüldü.', 'info');
                    }
                });
        }).catch(function (err) {
            request = null;
            if (err.name === 'AbortError') return;     // kullanıcı vazgeçti
            setBusy(false);
            errorBox.textContent = err.message || 'Yapay zekâya ulaşılamadı.';
            loadQuota();     // hak bittiyse düğme kapansın, giriş bağlantıları görünsün
        });
    }

    // ==================================================================
    // Workspace anlatımı ("Anlat" düğmesi)
    //
    // Workspace'in tüm dosyaları Ai.ashx?action=explain'e gönderilir; yapay zekâ kodun nasıl çalıştığını
    // öğretici bir dille (Markdown) anlatır. Anlatım workspace'e yazılır ve workspace ile birlikte kaydedilir
    // (giriş yapılmışsa veritabanına, yapılmamışsa bu tarayıcıya). Pencere tekrar açılınca kayıtlı anlatım
    // gösterilir. "AI ile yaz" ile aynı kullanım hakkını kullanır.
    // ==================================================================

    var explainButton = document.getElementById('explainButton');
    var explainDialog = document.getElementById('explainDialog');
    var explainWorkspace = document.getElementById('explainWorkspace');
    var explainLanguage = document.getElementById('explainLanguage');
    var explainQuota = document.getElementById('explainQuota');
    var explainMeta = document.getElementById('explainMeta');
    var explainBody = document.getElementById('explainBody');
    var explainFocus = document.getElementById('explainFocus');
    var explainError = document.getElementById('explainError');
    var explainGenerate = document.getElementById('explainGenerate');
    var explainClose = document.getElementById('explainClose');
    var explainDownload = document.getElementById('explainDownload');

    var explainTarget = null;     // pencere açıldığındaki workspace
    var explainBusy = false;
    var explainRequest = null;
    var explainNoQuota = false;

    explainButton.classList.remove('d-none');
    explainFocus.maxLength = settings.maxFocus || 500;

    // Dosyaların kısa özeti (FNV-1a, 32 bit). Anlatım yazıldıktan sonra kod değiştiyse uyarı göstermek için.
    function codeHash(files) {
        var hash = 0x811c9dc5;
        var text = files.map(function (f) { return f.name + '\u0000' + f.content; }).join('\u0001');
        for (var i = 0; i < text.length; i++) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return ('0000000' + hash.toString(16)).slice(-8);
    }

    function formatDate(iso) {
        var date = iso ? new Date(iso) : null;
        if (!date || isNaN(date.getTime())) return '';
        return date.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
    }

    // ---- Basit ve güvenli Markdown çizimi --------------------------------------------------------
    // Yalnızca başlık, liste, kod bloğu, `kod`, **kalın** ve _eğik_ desteklenir. Her şey createElement +
    // textContent ile oluşturulur; metin asla HTML olarak yorumlanmaz (yapay zekâ cevabında <script> olsa bile).

    function appendInline(parent, text) {
        var pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(_[^_\s][^_]*_)|(\*[^*\s][^*]*\*)/g;
        var last = 0, match;
        while ((match = pattern.exec(text)) !== null) {
            if (match.index > last) parent.appendChild(document.createTextNode(text.slice(last, match.index)));
            var token = match[0], element;
            if (match[1]) { element = document.createElement('code'); element.textContent = token.slice(1, -1); }
            else if (match[2]) { element = document.createElement('strong'); element.textContent = token.slice(2, -2); }
            else { element = document.createElement('em'); element.textContent = token.slice(1, -1); }
            parent.appendChild(element);
            last = match.index + token.length;
        }
        if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
    }

    function renderMarkdown(container, markdown) {
        container.textContent = '';
        var lines = markdown.replace(/\r\n?/g, '\n').split('\n');
        var paragraph = null;     // birikmekte olan paragraf satırları
        var list = null;          // açık <ul>/<ol>
        var lastItem = null;      // listenin son maddesi (alt satırlar buna eklenir)

        function closeParagraph() {
            if (paragraph) {
                var p = document.createElement('p');
                appendInline(p, paragraph.join(' '));
                container.appendChild(p);
                paragraph = null;
            }
        }
        function closeList() {
            list = null;
            lastItem = null;
        }

        for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            var match;

            // Kod bloğu: ``` ... ```
            if (/^\s*```/.test(line)) {
                closeParagraph();
                closeList();
                var code = [];
                for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
                var pre = document.createElement('pre');
                var codeElement = document.createElement('code');
                codeElement.textContent = code.join('\n');
                pre.appendChild(codeElement);
                container.appendChild(pre);
                continue;
            }
            if (!line.trim()) {
                closeParagraph();
                lastItem = null;      // boş satırdan sonra gelen girintili metin yeni paragraf olur
                continue;
            }
            if ((match = /^\s*(#{1,6})\s+(.*)$/.exec(line))) {
                closeParagraph();
                closeList();
                var heading = document.createElement(match[1].length <= 2 ? 'h3' : 'h4');
                appendInline(heading, match[2].replace(/\s*#+\s*$/, ''));
                container.appendChild(heading);
                continue;
            }
            var bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
            var number = bullet ? null : /^\s*\d+[.)]\s+(.*)$/.exec(line);
            if (bullet || number) {
                closeParagraph();
                var tag = bullet ? 'UL' : 'OL';
                if (!list || list.tagName !== tag) {
                    list = document.createElement(tag);
                    container.appendChild(list);
                }
                lastItem = document.createElement('li');
                appendInline(lastItem, (bullet || number)[1]);
                list.appendChild(lastItem);
                continue;
            }
            // Liste maddesinin devam satırı (girintili)
            if (lastItem && /^\s+/.test(line)) {
                appendInline(lastItem, ' ' + line.trim());
                continue;
            }
            closeList();
            (paragraph = paragraph || []).push(line.trim());
        }
        closeParagraph();
    }

    // ---- Pencere ----------------------------------------------------------------------------------

    function showEmpty(text) {
        explainBody.textContent = '';
        var p = document.createElement('p');
        p.className = 'explain-empty';
        p.textContent = text;
        explainBody.appendChild(p);
    }

    // Kayıtlı anlatımı (varsa) ve tarihini gösterir; kod sonradan değiştiyse uyarır
    function showExplanation() {
        var explanation = explainTarget.explanation;
        explainMeta.textContent = '';
        if (!explanation) {
            showEmpty('Bu workspace için henüz anlatım yok. "Anlatım oluştur" ile yapay zekâ kodun ne yaptığını, ' +
                      'adım adım nasıl çalıştığını ve kullandığı kavramları anlatır. Anlatım workspace ile birlikte ' +
                      'kaydedilir; sonradan buradan tekrar okuyabilirsin.');
            explainDownload.disabled = true;
            explainGenerate.textContent = 'Anlatım oluştur';
            return;
        }
        renderMarkdown(explainBody, explanation.text);
        explainBody.scrollTop = 0;
        explainDownload.disabled = false;
        explainGenerate.textContent = 'Yeniden oluştur';

        var date = formatDate(explanation.created);
        explainMeta.appendChild(document.createTextNode(date ? 'Oluşturma: ' + date : 'Kayıtlı anlatım'));
        if (explanation.codeHash && explanation.codeHash !== codeHash(explainTarget.files)) {
            var stale = document.createElement('span');
            stale.className = 'is-stale';
            stale.textContent = ' · Kod bu anlatımdan sonra değişti; anlatım güncel olmayabilir.';
            explainMeta.appendChild(stale);
        }
    }

    function setExplainBusy(value) {
        explainBusy = value;
        explainFocus.disabled = value;
        explainGenerate.disabled = value || explainNoQuota;
        explainDialog.classList.toggle('is-busy', value);
        if (value) {
            explainGenerate.textContent = 'Hazırlanıyor…';
            showEmpty('Yapay zekâ kodu okuyup anlatımı hazırlıyor. Bu 20-60 saniye sürebilir…');
            explainMeta.textContent = '';
            explainDownload.disabled = true;
        }
    }

    function openExplain() {
        explainTarget = workspaces() ? workspaces().activeTarget() : null;
        if (!explainTarget) {
            workspaces().notify('Önce soldan bir workspace seçin veya oluşturun.', 'error');
            return;
        }
        explainWorkspace.textContent = explainTarget.workspaceName;
        explainLanguage.textContent = '(' + explainTarget.languageName + ', ' + explainTarget.files.length + ' dosya)';
        explainError.textContent = '';
        explainNoQuota = false;
        setExplainBusy(false);
        showExplanation();
        explainDialog.showModal();
        explainBody.focus();
        loadExplainQuota();
    }

    function closeExplain() {
        if (explainRequest) explainRequest.abort();
        explainRequest = null;
        setExplainBusy(false);
        if (explainDialog.open) explainDialog.close();
    }

    function loadExplainQuota() {
        explainQuota.className = 'ai-quota';
        explainQuota.textContent = 'Kullanım hakkı kontrol ediliyor…';
        postJson(settings.url + '?action=quota', { fingerprint: fingerprint() })
            .then(function (q) {
                explainNoQuota = renderQuota(explainQuota, q);
                explainGenerate.disabled = explainBusy || explainNoQuota;
            })
            .catch(function (err) { explainQuota.textContent = err.message; });
    }

    function generateExplanation() {
        if (explainBusy || !explainTarget) return;
        explainError.textContent = '';
        setExplainBusy(true);
        explainRequest = new AbortController();
        var sent = explainTarget;

        postJson(settings.url + '?action=explain', {
            languageId: sent.languageId,
            activeFile: sent.fileName,
            focus: explainFocus.value.trim(),
            files: sent.files,
            fingerprint: fingerprint()
        }, explainRequest.signal).then(function (result) {
            explainRequest = null;
            var explanation = { text: result.text, created: new Date().toISOString(), codeHash: codeHash(sent.files) };
            var saved = workspaces().setExplanation(sent.workspaceKey, explanation);
            sent.explanation = explanation;
            setExplainBusy(false);
            showExplanation();
            explainFocus.value = '';
            var remaining = typeof result.remaining === 'number' ? ' Kalan hak: ' + result.remaining + '.' : '';
            if (saved) {
                workspaces().notify('Anlatım hazır ve workspace ile birlikte kaydedildi.' + remaining, 'success');
            } else {
                explainError.textContent = 'Workspace bu arada silindiği için anlatım kaydedilemedi; ' +
                                           'istersen "İndir (.md)" ile saklayabilirsin.';
            }
            loadExplainQuota();
        }).catch(function (err) {
            explainRequest = null;
            if (err.name === 'AbortError') return;     // kullanıcı pencereyi kapattı
            setExplainBusy(false);
            showExplanation();                          // varsa eski anlatım geri gelsin
            explainError.textContent = err.message || 'Yapay zekâya ulaşılamadı.';
            loadExplainQuota();
        });
    }

    // Anlatımı Markdown dosyası olarak indirir (dosya adı workspace adından, güvenli karakterlerle)
    function downloadExplanation() {
        var explanation = explainTarget && explainTarget.explanation;
        if (!explanation) return;
        var date = formatDate(explanation.created);
        var content = '# ' + explainTarget.workspaceName + ' – anlatım\n\n' +
                      (date ? '_Oluşturma: ' + date + '_\n\n' : '') + explanation.text + '\n';
        var safeName = explainTarget.workspaceName.replace(/[^0-9A-Za-zçğıöşüÇĞİÖŞÜ_-]+/g, '-')
                                                  .replace(/^-+|-+$/g, '') || 'workspace';
        var url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
        var a = document.createElement('a');
        a.href = url;
        a.download = safeName + '-anlatim.md';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    explainButton.addEventListener('click', openExplain);
    explainGenerate.addEventListener('click', generateExplanation);
    explainClose.addEventListener('click', closeExplain);
    explainDownload.addEventListener('click', downloadExplanation);
    explainDialog.addEventListener('cancel', function (e) { e.preventDefault(); closeExplain(); });
    explainFocus.addEventListener('input', function () { explainError.textContent = ''; });

    button.addEventListener('click', open);
    generateButton.addEventListener('click', generate);
    cancelButton.addEventListener('click', close);
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    promptBox.addEventListener('input', function () {
        errorBox.textContent = '';
        updateCounter();
    });
    promptBox.addEventListener('keydown', function (e) {
        // Ctrl+Enter üretir; tek başına Enter yeni satır (yönerge birkaç satır olabilir)
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            generate();
        }
    });
})();
