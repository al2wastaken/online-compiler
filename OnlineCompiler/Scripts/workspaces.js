// Online Compiler - workspace'ler ve dosyalar.
//
// Bir workspace = ad + dil + birden fazla dosya. Dil, workspace oluşturulurken seçilir ve değişmez;
// dilin ana dosyası (main.py, Main.java ...) her zaman vardır ve program oradan başlar.
//
// Kaydetme:
//   - Giriş yapılmışsa her değişiklik kısa bir beklemeden sonra Workspace.ashx ile veritabanına yazılır
//     ve sonraki girişlerde oradan yüklenir.
//   - Giriş yapılmamışsa workspace'ler bu tarayıcıda (localStorage) saklanır ve siteye tekrar
//     girildiğinde otomatik yüklenir. Giriş yapılınca bu workspace'ler hesaba aktarılır.
//
// Güvenlik: dosya ve workspace adları ekrana her zaman textContent ile yazılır (HTML olarak yorumlanmaz).
// Adların kuralları sunucuda da (WorkspaceRules.cs) aynen kontrol edilir; buradaki kontrol yalnızca
// kullanıcıya erken ve anlaşılır bir mesaj göstermek içindir.
(function () {
    'use strict';

    var app = document.getElementById('terminalApp');
    var dataElement = document.getElementById('appData');
    if (!app || !dataElement) return;

    var data = {};
    try { data = JSON.parse(dataElement.textContent || '{}'); } catch (e) { }
    var languages = data.languages || [];
    var examples = data.examples || [];
    var user = data.user || null;
    var limits = data.limits || {};
    var fileNamePattern = new RegExp(limits.fileNamePattern || '^[A-Za-z0-9_][A-Za-z0-9_-]{0,49}\\.[A-Za-z0-9]{1,10}$');

    var GUEST_KEY = 'oc-guest-workspaces';
    var ACTIVE_KEY = 'oc-active-workspace:' + (user ? 'u' + user.id : 'guest');
    var SAVE_DELAY_MS = 800;

    // ------------------------------------------------------------------
    // Sayfa elemanları
    // ------------------------------------------------------------------

    var editor = window.OcEditor;      // Scripts/editor.js (Monaco veya yedek textarea)
    var editorFileName = document.getElementById('editorFileName');
    var editorLanguage = document.getElementById('editorLanguage');
    var workspaceList = document.getElementById('workspaceList');
    var fileList = document.getElementById('fileList');
    var newWorkspaceButton = document.getElementById('newWorkspaceButton');
    var newFileButton = document.getElementById('newFileButton');
    var exampleList = document.getElementById('exampleList');
    var openExampleButton = document.getElementById('openExampleButton');
    var uploadButton = document.getElementById('uploadButton');
    var fileInput = document.getElementById('fileInput');
    var downloadButton = document.getElementById('downloadButton');
    var zipDownloadButton = document.getElementById('zipDownloadButton');
    var zipImportButton = document.getElementById('zipImportButton');
    var zipInput = document.getElementById('zipInput');
    var runButton = document.getElementById('runButton');
    var saveStatus = document.getElementById('saveStatus');
    var notice = document.getElementById('ideNotice');
    var noticeText = document.getElementById('ideNoticeText');
    var noticeClose = document.getElementById('ideNoticeClose');

    // ------------------------------------------------------------------
    // Durum
    // ------------------------------------------------------------------

    // Her workspace: { key, id (sunucudaki Id, yoksa null), name, languageId, activeFile, files: [{name, content}] }
    // ve kaydetme bilgileri: dirty (kaydedilmemiş değişiklik), saving, error, deleted
    var workspaces = [];
    var active = null;
    var loadingEditor = false;      // editöre programla değer yazılırken "değişti" sayılmasın
    var saveTimer = null;
    var cloudReady = false;         // bulut listesi yüklenmeden kaydetme (yinelenen kayıt oluşmasın)
    var keyCounter = 0;

    function newKey() {
        keyCounter += 1;
        return 'w' + Date.now().toString(36) + keyCounter;
    }

    /// Terminal çıktısının bu tarayıcıda saklandığı anahtar (Scripts/terminal.js). Sayfa yenilense de aynı kalmalı:
    /// misafirde workspace ile birlikte saklanan uid, girişte sunucudaki Id. Henüz kaydedilmemişse null.
    function terminalKey(ws) {
        if (user) return ws.id ? 'u' + user.id + '-' + ws.id : null;
        if (!ws.uid) ws.uid = newKey();
        return 'g-' + ws.uid;
    }

    function findByKey(key) {
        for (var i = 0; i < workspaces.length; i++)
            if (workspaces[i].key === key && !workspaces[i].deleted) return workspaces[i];
        return null;
    }

    // ------------------------------------------------------------------
    // Yardımcılar
    // ------------------------------------------------------------------

    function languageById(id) {
        for (var i = 0; i < languages.length; i++)
            if (languages[i].id === id) return languages[i];
        return null;
    }

    function extensionOf(name) {
        var dot = name.lastIndexOf('.');
        return dot >= 0 ? name.substring(dot).toLowerCase() : '';
    }

    function sourceExtension(language) {
        return language ? extensionOf(language.fileName) : '';
    }

    function findFile(ws, name) {
        for (var i = 0; i < ws.files.length; i++)
            if (ws.files[i].name === name) return ws.files[i];
        return null;
    }

    function entryName(ws) {
        var language = languageById(ws.languageId);
        return language ? language.fileName : (ws.files[0] ? ws.files[0].name : '');
    }

    function totalBytes(ws) {
        var encoder = window.TextEncoder ? new TextEncoder() : null;
        var total = 0;
        for (var i = 0; i < ws.files.length; i++)
            total += encoder ? encoder.encode(ws.files[i].content).length : ws.files[i].content.length;
        return total;
    }

    function copyFiles(files) {
        return files.map(function (f) { return { name: f.name, content: f.content }; });
    }

    function starterFiles(language) {
        var content = '';
        for (var i = 0; i < examples.length; i++) {
            if (examples[i].languageId === language.id) { content = examples[i].code; break; }
        }
        return [{ name: language.fileName, content: content }];
    }

    function uniqueWorkspaceName(base) {
        var names = workspaces.map(function (w) { return w.name.toLowerCase(); });
        var max = limits.maxWorkspaceName || 60;
        var name = base.substring(0, max);
        for (var n = 2; names.indexOf(name.toLowerCase()) >= 0; n++) {
            var suffix = ' ' + n;
            name = base.substring(0, max - suffix.length) + suffix;
        }
        return name;
    }

    // ------------------------------------------------------------------
    // Bildirim ve kaydetme durumu
    // ------------------------------------------------------------------

    var noticeTimer = null;
    var noticeAction = document.getElementById('ideNoticeAction');
    var noticeActionHandler = null;

    // action (isteğe bağlı): { label: 'Geri al', onClick: function } — bildirimde bir düğme gösterir.
    // Eylem düğmeli bildirim kendiliğinden kapanmaz (kullanıcı düğmeye basmaya fırsat bulsun).
    function notify(message, kind, action) {
        var css = { error: 'alert-danger', success: 'alert-success', info: 'alert-info' }[kind || 'info'];
        noticeText.textContent = message;
        notice.className = 'ide-notice alert ' + css;
        noticeActionHandler = action ? action.onClick : null;
        noticeAction.textContent = action ? action.label : '';
        noticeAction.classList.toggle('d-none', !action);
        clearTimeout(noticeTimer);
        if (kind !== 'error' && !action)
            noticeTimer = setTimeout(hideNotice, 7000);
    }

    function hideNotice() {
        notice.className = 'ide-notice alert d-none';
        noticeActionHandler = null;
    }

    noticeClose.addEventListener('click', hideNotice);
    noticeAction.addEventListener('click', function () {
        var handler = noticeActionHandler;
        hideNotice();
        if (handler) handler();
    });

    function setSaveStatus(text, kind) {
        saveStatus.textContent = text;
        saveStatus.className = 'status-save' + (kind ? ' is-' + kind : '');
    }

    function updateSaveStatus() {
        if (active && totalBytes(active) > (limits.maxTotalBytes || 102400)) {
            setSaveStatus('Dosyaların toplamı ' + Math.round((limits.maxTotalBytes || 102400) / 1024) +
                          ' KB sınırını aşıyor; kaydedilemez ve çalıştırılamaz.', 'error');
            return;
        }
        if (!user) return;   // misafirde durum saveGuestNow içinde yazılır
        if (!cloudReady) return;
        var saving = false, dirty = false, error = null;
        workspaces.forEach(function (w) {
            saving = saving || w.saving;
            dirty = dirty || w.dirty;
            error = error || w.error;
        });
        if (saving) setSaveStatus('Kaydediliyor…', 'pending');
        else if (error) setSaveStatus('Kaydedilemedi: ' + error, 'error');
        else if (dirty) setSaveStatus('Kaydedilmemiş değişiklikler', 'pending');
        else setSaveStatus('Tüm değişiklikler buluta kaydedildi', 'ok');
    }

    // ------------------------------------------------------------------
    // Kaydetme: misafir (tarayıcı)
    // ------------------------------------------------------------------

    function loadGuest() {
        var stored = null;
        try { stored = JSON.parse(localStorage.getItem(GUEST_KEY) || 'null'); } catch (e) { }
        if (!stored || !Array.isArray(stored.workspaces)) return [];
        var list = [];
        stored.workspaces.forEach(function (w) {
            // Bozuk veya artık desteklenmeyen dildeki kayıtları atla
            if (!w || typeof w.name !== 'string' || !languageById(w.languageId) || !Array.isArray(w.files)) return;
            var files = w.files.filter(function (f) {
                return f && typeof f.name === 'string' && typeof f.content === 'string';
            }).map(function (f) { return { name: f.name, content: f.content }; });
            var ws = { key: newKey(), id: null, uid: typeof w.uid === 'string' ? w.uid : newKey(), name: w.name,
                       languageId: w.languageId, activeFile: w.activeFile, files: files };
            if (!findFile(ws, entryName(ws))) files.unshift({ name: entryName(ws), content: '' });
            list.push(ws);
        });
        return list;
    }

    function saveGuestNow() {
        clearTimeout(saveTimer);
        var payload = {
            version: 1,
            workspaces: workspaces.map(function (w) {
                terminalKey(w);      // uid yoksa oluşturulsun
                return { uid: w.uid, name: w.name, languageId: w.languageId, activeFile: w.activeFile, files: w.files };
            })
        };
        try {
            localStorage.setItem(GUEST_KEY, JSON.stringify(payload));
            workspaces.forEach(function (w) { w.dirty = false; });
            setSaveStatus('Bu tarayıcıya kaydedildi', 'ok');
        } catch (e) {
            setSaveStatus('Tarayıcıya kaydedilemedi (depolama alanı dolmuş olabilir).', 'error');
        }
        updateSaveStatus();
    }

    // ------------------------------------------------------------------
    // Kaydetme: bulut (Workspace.ashx)
    // ------------------------------------------------------------------

    function api(action, body, keepalive) {
        var options = { method: 'GET', credentials: 'same-origin', cache: 'no-store' };
        if (body !== undefined) {
            options = {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', 'X-OC-Request': '1' },
                body: JSON.stringify(body)
            };
            // Sayfa kapanırken gönderilen istek yarıda kalmasın (tarayıcı sınırı ~64 KB)
            if (keepalive && options.body.length < 60000) options.keepalive = true;
        }
        return fetch(data.apiUrl + '?action=' + action, options).then(function (response) {
            return response.json().catch(function () { return {}; }).then(function (json) {
                if (!response.ok)
                    throw new Error(json.error || ('sunucu hatası (' + response.status + ')'));
                return json;
            });
        });
    }

    function saveCloud(ws, keepalive) {
        if (ws.deleted && !ws.id) return Promise.resolve();
        if (ws.saving) {
            ws.saveAgain = true;
            return ws.savePromise;
        }
        ws.dirty = false;
        ws.saving = true;
        updateSaveStatus();
        var body = { id: ws.id, name: ws.name, languageId: ws.languageId, activeFile: ws.activeFile, files: ws.files };
        ws.savePromise = api('save', body, keepalive).then(function (result) {
            ws.id = result.id;
            ws.error = null;
            if (ws === active) rememberActive();
            if (ws.deleted) return api('delete', { id: ws.id });   // kaydedilirken silindi
        }, function (err) {
            ws.error = err.message;
            ws.dirty = true;
        }).then(function () {
            ws.saving = false;
            if (ws.saveAgain && !ws.error) {
                ws.saveAgain = false;
                ws.dirty = true;
                return saveCloud(ws);
            }
            ws.saveAgain = false;
            updateSaveStatus();
        });
        return ws.savePromise;
    }

    function flushCloud(keepalive) {
        clearTimeout(saveTimer);
        var pending = [];
        workspaces.forEach(function (w) {
            if (w.dirty) pending.push(saveCloud(w, keepalive));
        });
        return Promise.all(pending);
    }

    /// Bir workspace değişti: kısa bir beklemeden sonra kaydet (yazarken her tuşta istek gitmesin)
    function markDirty(ws) {
        ws.dirty = true;
        clearTimeout(saveTimer);
        if (!user) {
            saveTimer = setTimeout(saveGuestNow, 400);
            return;
        }
        if (!cloudReady) return;
        updateSaveStatus();
        saveTimer = setTimeout(function () { flushCloud(false); }, SAVE_DELAY_MS);
    }

    function saveNow() {
        if (user) { if (cloudReady) flushCloud(false); }
        else saveGuestNow();
    }

    // ------------------------------------------------------------------
    // Editör
    // ------------------------------------------------------------------

    function showActiveFile() {
        loadingEditor = true;
        if (!active) {
            editor.clear();
            editorFileName.textContent = 'Workspace yok';
            editorLanguage.textContent = 'Soldan yeni bir workspace oluşturun.';
        } else {
            var file = findFile(active, active.activeFile) || findFile(active, entryName(active)) || active.files[0];
            active.activeFile = file.name;
            var language = languageById(active.languageId);
            // Anahtar workspace + dosya adıdır: her dosyanın kendi geri al geçmişi ve imleç konumu olur
            editor.setFile(active.key + '/' + file.name, file.name, file.content);
            editorFileName.textContent = file.name;
            editorLanguage.textContent = language ? language.name : '';
        }
        loadingEditor = false;
        // Program çalışırken düğmenin durumunu terminal.js yönetir
        if (!app.classList.contains('is-running')) runButton.disabled = !active;
    }

    editor.onChange(function (value) {
        if (loadingEditor || !active) return;
        var file = findFile(active, active.activeFile);
        if (file && file.content !== value) {
            file.content = value;
            markDirty(active);
        }
    });

    // Kelime tamamlama, açık workspace'in tüm dosyalarındaki adları önerir
    editor.setFilesProvider(function () { return active ? active.files : []; });

    // Ctrl+S: tarayıcının "sayfayı kaydet" penceresi yerine hemen kaydet
    document.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
            e.preventDefault();
            saveNow();
        }
    });

    // ------------------------------------------------------------------
    // Kenar çubuğu
    // ------------------------------------------------------------------

    var ICONS = {
        rename: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
        copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
        remove: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>'
    };

    function iconButton(icon, label, onClick) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'icon-btn';
        button.title = label;
        button.setAttribute('aria-label', label);
        button.innerHTML = ICONS[icon];      // sabit SVG; kullanıcı verisi içermez
        button.addEventListener('click', function (e) {
            e.stopPropagation();
            onClick();
        });
        return button;
    }

    function renderWorkspaces() {
        workspaceList.textContent = '';
        if (!workspaces.length) {
            var empty = document.createElement('li');
            empty.className = 'sidebar-empty';
            empty.textContent = 'Henüz workspace yok.';
            workspaceList.appendChild(empty);
            return;
        }
        var activeItem = null;
        workspaces.forEach(function (ws) {
            var item = document.createElement('li');
            item.className = 'sidebar-item' + (ws === active ? ' is-active' : '');

            var main = document.createElement('button');
            main.type = 'button';
            main.className = 'sidebar-item-main';
            main.title = ws.name;
            if (ws === active) main.setAttribute('aria-current', 'true');
            var name = document.createElement('span');
            name.className = 'item-name';
            name.textContent = ws.name;
            var language = languageById(ws.languageId);
            var meta = document.createElement('span');
            meta.className = 'item-meta';
            meta.textContent = language ? language.name : 'Bilinmeyen dil';
            main.appendChild(name);
            main.appendChild(meta);
            main.addEventListener('click', function () { selectWorkspace(ws); });

            var actions = document.createElement('span');
            actions.className = 'item-actions';
            actions.appendChild(iconButton('rename', 'Yeniden adlandır: ' + ws.name, function () { renameWorkspace(ws); }));
            actions.appendChild(iconButton('copy', 'Kopyasını oluştur: ' + ws.name, function () { copyWorkspace(ws); }));
            actions.appendChild(iconButton('remove', 'Sil: ' + ws.name, function () { deleteWorkspace(ws); }));

            item.appendChild(main);
            item.appendChild(actions);
            workspaceList.appendChild(item);
            if (ws === active) activeItem = item;
        });
        keepVisible(workspaceList, activeItem);
    }

    /// Seçili satır listenin görünen kısmında kalsın. Panel solda dururken liste dikey, üstte dururken
    /// yatay kayar. (scrollIntoView sayfanın kendisini de kaydırabildiği için yalnızca liste kaydırılır)
    function keepVisible(list, item) {
        if (!item) return;
        var top = item.offsetTop, bottom = top + item.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top - 6;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 6;
        var left = item.offsetLeft, right = left + item.offsetWidth;
        if (left < list.scrollLeft) list.scrollLeft = left - 6;
        else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 6;
    }

    // Panel üste / sola taşınınca (Scripts/layout.js) seçili satırlar yine görünsün
    app.addEventListener('oc:panelchange', function () {
        keepVisible(workspaceList, workspaceList.querySelector('.is-active'));
        keepVisible(fileList, fileList.querySelector('.is-active'));
    });

    function renderFiles() {
        fileList.textContent = '';
        newFileButton.disabled = !active;
        if (!active) return;
        var entry = entryName(active);
        active.files.forEach(function (file) {
            var item = document.createElement('li');
            item.className = 'sidebar-item' + (file.name === active.activeFile ? ' is-active' : '');

            var main = document.createElement('button');
            main.type = 'button';
            main.className = 'sidebar-item-main';
            if (file.name === active.activeFile) main.setAttribute('aria-current', 'true');
            var name = document.createElement('span');
            name.className = 'item-name item-file';
            name.textContent = file.name;
            main.appendChild(name);
            if (file.name === entry) {
                var tag = document.createElement('span');
                tag.className = 'item-tag';
                tag.textContent = 'ana dosya';
                main.appendChild(tag);
            }
            main.addEventListener('click', function () { selectFile(file.name); });
            item.appendChild(main);

            if (file.name !== entry) {
                var actions = document.createElement('span');
                actions.className = 'item-actions';
                actions.appendChild(iconButton('rename', 'Yeniden adlandır: ' + file.name, function () { renameFile(file); }));
                actions.appendChild(iconButton('remove', 'Sil: ' + file.name, function () { deleteFile(file); }));
                item.appendChild(actions);
            }
            fileList.appendChild(item);
        });
        keepVisible(fileList, fileList.querySelector('.is-active'));
    }

    function renderToolbar() {
        uploadButton.disabled = !active;
        downloadButton.disabled = !active;
        zipDownloadButton.disabled = !active || !window.OcZip;
        if (active) {
            var language = languageById(active.languageId);
            fileInput.setAttribute('accept', language ? language.extensions.join(',') : '');
        }
    }

    function render() {
        renderWorkspaces();
        renderFiles();
        renderToolbar();
    }

    // ------------------------------------------------------------------
    // Workspace işlemleri
    // ------------------------------------------------------------------

    function rememberActive() {
        try {
            if (!active) localStorage.removeItem(ACTIVE_KEY);
            else localStorage.setItem(ACTIVE_KEY, user ? String(active.id || '') : String(workspaces.indexOf(active)));
        } catch (e) { }
    }

    function restoreActive() {
        var saved = null;
        try { saved = localStorage.getItem(ACTIVE_KEY); } catch (e) { }
        for (var i = 0; i < workspaces.length && saved; i++) {
            if (user ? String(workspaces[i].id) === saved : String(i) === saved) return workspaces[i];
        }
        return workspaces[0] || null;
    }

    function selectWorkspace(ws) {
        active = ws;
        showActiveFile();
        render();
        rememberActive();
        selectExampleFor(ws);
        updateSaveStatus();
        // Terminal (Scripts/terminal.js) bu workspace'in çıktısını göstersin
        app.dispatchEvent(new CustomEvent('oc:workspacechange', { detail: { key: ws ? ws.key : null } }));
    }

    function selectFile(name) {
        if (!active || active.activeFile === name) return;
        active.activeFile = name;
        showActiveFile();
        renderFiles();
        markDirty(active);       // en son açık dosya da saklanır
        editor.focus();
    }

    function canAddWorkspace() {
        if (workspaces.length >= (limits.maxWorkspaces || 50)) {
            notify('En fazla ' + (limits.maxWorkspaces || 50) + ' workspace oluşturabilirsiniz. Kullanmadıklarınızı silin.', 'error');
            return false;
        }
        return true;
    }

    function addWorkspace(name, languageId, files, activeFile) {
        var ws = { key: newKey(), id: null, name: name, languageId: languageId, activeFile: activeFile, files: files };
        workspaces.push(ws);
        selectWorkspace(ws);
        markDirty(ws);
        return ws;
    }

    function workspaceNameError(name, except) {
        if (!name) return 'Bir ad yazın.';
        if (name.length > (limits.maxWorkspaceName || 60))
            return 'Ad en fazla ' + (limits.maxWorkspaceName || 60) + ' karakter olabilir.';
        for (var i = 0; i < workspaces.length; i++) {
            if (workspaces[i] !== except && workspaces[i].name.toLowerCase() === name.toLowerCase())
                return 'Bu adda bir workspace zaten var.';
        }
        return null;
    }

    function createWorkspace() {
        if (!canAddWorkspace()) return;
        var defaultLanguage = active ? active.languageId : (languages[0] && languages[0].id);
        askName({
            title: 'Yeni workspace',
            label: 'Ad',
            value: uniqueWorkspaceName('Workspace ' + (workspaces.length + 1)),
            withLanguage: true,
            languageId: defaultLanguage,
            hint: 'Dil sonradan değiştirilemez.',
            confirmText: 'Oluştur',
            validate: function (name) { return workspaceNameError(name, null); }
        }).then(function (answer) {
            if (!answer) return;
            var language = languageById(answer.languageId);
            if (!language) return;
            addWorkspace(answer.name, language.id, starterFiles(language), language.fileName);
            editor.focus();
        });
    }

    function renameWorkspace(ws) {
        askName({
            title: 'Workspace\'i yeniden adlandır',
            label: 'Ad',
            value: ws.name,
            confirmText: 'Kaydet',
            validate: function (name) { return workspaceNameError(name, ws); }
        }).then(function (answer) {
            if (!answer || answer.name === ws.name) return;
            ws.name = answer.name;
            render();
            markDirty(ws);
        });
    }

    function copyWorkspace(ws) {
        if (!canAddWorkspace()) return;
        addWorkspace(uniqueWorkspaceName(ws.name + ' (kopya)'), ws.languageId, copyFiles(ws.files), ws.activeFile);
        notify('"' + ws.name + '" kopyalandı.', 'success');
    }

    function deleteWorkspace(ws) {
        if (!window.confirm('"' + ws.name + '" workspace\'i ve içindeki ' + ws.files.length +
                            ' dosya silinsin mi? Bu işlem geri alınamaz.')) return;
        var index = workspaces.indexOf(ws);
        workspaces.splice(index, 1);
        ws.deleted = true;
        ws.dirty = false;
        // Terminal oturumu ve saklanan çıktısı da silinsin
        app.dispatchEvent(new CustomEvent('oc:workspacedelete', { detail: { key: ws.key, terminalKey: terminalKey(ws) } }));
        editor.forgetWorkspace(ws.key);
        if (user && ws.id && !ws.saving) {
            api('delete', { id: ws.id }).catch(function (err) {
                notify('Workspace sunucudan silinemedi: ' + err.message, 'error');
            });
        }
        if (!user) saveGuestNow();
        if (active === ws) selectWorkspace(workspaces[Math.min(index, workspaces.length - 1)] || null);
        else render();
        rememberActive();
    }

    // ------------------------------------------------------------------
    // Dosya işlemleri
    // ------------------------------------------------------------------

    /// Dosya adı kuralları (sunucudaki WorkspaceRules ile aynı). Sorun yoksa null.
    function fileNameError(ws, name, except) {
        var language = languageById(ws.languageId);
        if (!name) return 'Bir dosya adı yazın.';
        if (!fileNamePattern.test(name))
            return 'Dosya adında yalnızca harf, rakam, _ ve - kullanılabilir ve ad bir uzantıyla bitmeli ' +
                   '(örn. yardimci' + sourceExtension(language) + ').';
        if (language && language.extensions.indexOf(extensionOf(name)) < 0)
            return 'Bu dilde kullanılabilen uzantılar: ' + language.extensions.join(', ');
        for (var i = 0; i < ws.files.length; i++) {
            if (ws.files[i] !== except && ws.files[i].name.toLowerCase() === name.toLowerCase())
                return 'Bu adda bir dosya zaten var.';
        }
        return null;
    }

    /// Uzantısız yazılan ada dilin kaynak uzantısını ekler ("util" -> "util.py")
    function withExtension(ws, name) {
        name = (name || '').trim();
        if (name && name.indexOf('.') < 0) name += sourceExtension(languageById(ws.languageId));
        return name;
    }

    function canAddFile(ws) {
        if (ws.files.length >= (limits.maxFiles || 20)) {
            notify('Bir workspace\'te en fazla ' + (limits.maxFiles || 20) + ' dosya olabilir.', 'error');
            return false;
        }
        return true;
    }

    function createFile() {
        if (!active || !canAddFile(active)) return;
        var ws = active;
        var language = languageById(ws.languageId);
        askName({
            title: 'Yeni dosya',
            label: 'Dosya adı',
            value: '',
            placeholder: 'yardimci' + sourceExtension(language),
            hint: 'Uzantı yazmazsanız ' + sourceExtension(language) + ' eklenir. Kullanılabilen uzantılar: ' +
                  (language ? language.extensions.join(', ') : ''),
            confirmText: 'Oluştur',
            validate: function (name) { return fileNameError(ws, withExtension(ws, name), null); }
        }).then(function (answer) {
            if (!answer) return;
            var name = withExtension(ws, answer.name);
            ws.files.push({ name: name, content: '' });
            ws.activeFile = name;
            if (ws === active) { showActiveFile(); render(); editor.focus(); }
            markDirty(ws);
        });
    }

    function renameFile(file) {
        var ws = active;
        askName({
            title: 'Dosyayı yeniden adlandır',
            label: 'Dosya adı',
            value: file.name,
            confirmText: 'Kaydet',
            validate: function (name) { return fileNameError(ws, withExtension(ws, name), file); }
        }).then(function (answer) {
            if (!answer) return;
            var name = withExtension(ws, answer.name);
            if (name === file.name) return;
            if (ws.activeFile === file.name) ws.activeFile = name;
            file.name = name;
            if (ws === active) { showActiveFile(); render(); }
            markDirty(ws);
        });
    }

    function deleteFile(file) {
        var ws = active;
        if (!window.confirm('"' + file.name + '" silinsin mi?')) return;
        ws.files.splice(ws.files.indexOf(file), 1);
        if (ws.activeFile === file.name) ws.activeFile = entryName(ws);
        showActiveFile();
        render();
        markDirty(ws);
    }

    // Bilgisayardan dosya yükleme: dosyalar tarayıcıda okunur ve açık workspace'e eklenir
    // (aynı adda dosya varsa onay sorulur). Kurallar sunucuda kaydederken ve çalıştırırken tekrar kontrol edilir.
    function uploadFiles(fileObjects) {
        var ws = active;
        if (!ws) return;
        var maxBytes = limits.maxTotalBytes || 102400;
        var added = [], errors = [];

        function next(index) {
            if (index >= fileObjects.length) {
                var message = '';
                if (added.length) {
                    ws.activeFile = added[added.length - 1];
                    if (ws === active) { showActiveFile(); render(); }
                    markDirty(ws);
                    message = added.length === 1 ? '"' + added[0] + '" yüklendi.' : added.length + ' dosya yüklendi.';
                }
                if (errors.length) notify((message ? message + ' ' : '') + 'Yüklenemeyenler: ' + errors.join(' '), 'error');
                else if (message) notify(message, 'success');
                return;
            }
            var file = fileObjects[index];
            var existing = null;
            for (var i = 0; i < ws.files.length; i++)
                if (ws.files[i].name.toLowerCase() === file.name.toLowerCase()) existing = ws.files[i];

            var error = fileNameError(ws, file.name, existing);
            if (error) error = '"' + file.name + '": ' + error;
            if (!error && existing && existing.name !== file.name)
                error = '"' + file.name + '": aynı adda (farklı harf büyüklüğüyle) bir dosya var.';
            if (!error && file.size > maxBytes)
                error = '"' + file.name + '" çok büyük (en fazla ' + Math.round(maxBytes / 1024) + ' KB).';
            if (!error && !existing && ws.files.length >= (limits.maxFiles || 20))
                error = '"' + file.name + '" eklenemedi: en fazla ' + (limits.maxFiles || 20) + ' dosya olabilir.';
            if (error) {
                errors.push(error);
                next(index + 1);
                return;
            }
            if (existing && !window.confirm('"' + file.name + '" zaten var. Üzerine yazılsın mı?')) {
                next(index + 1);
                return;
            }
            var reader = new FileReader();
            reader.onload = function () {
                var text = String(reader.result || '');
                if (text.indexOf('\u0000') >= 0) {
                    errors.push('"' + file.name + '" bir metin dosyası değil.');
                } else {
                    text = text.replace(/^﻿/, '');
                    if (existing) existing.content = text;
                    else ws.files.push({ name: file.name, content: text });
                    added.push(file.name);
                }
                next(index + 1);
            };
            reader.onerror = function () {
                errors.push('"' + file.name + '" okunamadı.');
                next(index + 1);
            };
            reader.readAsText(file, 'utf-8');
        }
        next(0);
    }

    uploadButton.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
        var files = Array.prototype.slice.call(fileInput.files || []);
        fileInput.value = '';
        if (files.length) uploadFiles(files);
    });

    /// Tarayıcıda oluşturulan bir dosyayı indirir
    function saveBlob(blob, fileName) {
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    }

    /// Workspace adından indirme için güvenli bir dosya adı ("Ödev 3 / deneme" -> "Ödev 3 - deneme")
    function downloadName(name) {
        return (name.replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^[\s.]+|[\s.]+$/g, '') || 'workspace');
    }

    // Açık dosyayı indir (tarayıcıda oluşturulur; ad ve uzantı dosyanın kendi adıdır)
    downloadButton.addEventListener('click', function () {
        if (!active) return;
        var file = findFile(active, active.activeFile);
        if (!file) return;
        saveBlob(new Blob([file.content], { type: 'text/plain;charset=utf-8' }), file.name);
    });

    // ------------------------------------------------------------------
    // Zip: workspace'in tüm dosyalarını indir / zip'ten yeni workspace oluştur (Scripts/zip.js)
    // ------------------------------------------------------------------

    zipDownloadButton.addEventListener('click', function () {
        if (!active || !window.OcZip) return;
        // Dile göre requirements.txt, pom.xml / build.gradle, .csproj, Makefile, package.json ve README.md eklenir
        // (Scripts/project-files.js); kendi bilgisayarında tek komutla çalıştırılabilsin
        var files = window.OcProjectFiles
            ? window.OcProjectFiles.build({ name: active.name, mainFile: entryName(active), files: active.files })
            : active.files;
        saveBlob(window.OcZip.create(files), downloadName(active.name) + '.zip');
    });

    /// Zip'teki dosyalara bakarak dili tahmin eder: önce ana dosya adı (main.py, Main.java ...), sonra uzantılar
    function guessLanguage(names) {
        var lower = names.map(function (n) { return n.toLowerCase(); });
        var best = null, bestCount = 0;
        for (var i = 0; i < languages.length; i++) {
            if (lower.indexOf(languages[i].fileName.toLowerCase()) >= 0) return languages[i].id;
            var source = sourceExtension(languages[i]);
            var count = lower.filter(function (n) { return extensionOf(n) === source; }).length;
            if (count > bestCount) { best = languages[i].id; bestCount = count; }
        }
        return best || (active ? active.languageId : languages[0] && languages[0].id);
    }

    function importZip(zipFile) {
        if (!window.OcZip || !canAddWorkspace()) return;
        if (zipFile.size > 5 * 1024 * 1024) {
            notify('"' + zipFile.name + '" çok büyük (zip en fazla 5 MB olabilir).', 'error');
            return;
        }
        zipFile.arrayBuffer().then(window.OcZip.read).then(function (entries) {
            // Klasörler ve macOS'un ek dosyaları atlanır; tüm dosyalar tek bir klasördeyse o klasör yok sayılır
            entries = entries.filter(function (e) { return !/\/$/.test(e.name) && !/^__MACOSX\//.test(e.name); });
            if (!entries.length) throw new Error('Zip\'te dosya yok.');
            var first = entries[0].name.split('/');
            if (first.length > 1 && entries.every(function (e) { return e.name.indexOf(first[0] + '/') === 0; })) {
                entries.forEach(function (e) { e.name = e.name.substring(first[0].length + 1); });
            }
            return askName({
                title: 'Zip\'ten workspace oluştur',
                label: 'Ad',
                value: uniqueWorkspaceName(zipFile.name.replace(/\.zip$/i, '') || 'Zip'),
                withLanguage: true,
                languageId: guessLanguage(entries.map(function (e) { return e.name; })),
                hint: entries.length + ' dosya bulundu. Dil, dosyalara bakılarak tahmin edildi; sonradan değiştirilemez.',
                confirmText: 'Oluştur',
                validate: function (name) { return workspaceNameError(name, null); }
            }).then(function (answer) {
                if (!answer) return;
                var language = languageById(answer.languageId);
                if (!language) return;
                var ws = { languageId: language.id, files: [] };
                var skipped = [];
                var decoder = new TextDecoder('utf-8', { fatal: true });
                entries.forEach(function (entry) {
                    var error = entry.name.indexOf('/') >= 0 ? 'alt klasördeki dosyalar desteklenmiyor'
                              : fileNameError(ws, entry.name, null);
                    var text = null;
                    if (!error) {
                        try { text = decoder.decode(entry.bytes).replace(/^﻿/, ''); } catch (e) { error = 'metin dosyası değil'; }
                        if (text !== null && text.indexOf('\u0000') >= 0) error = 'metin dosyası değil';
                    }
                    if (!error && ws.files.length >= (limits.maxFiles || 20)) error = 'dosya sayısı sınırı aşıldı';
                    if (error) { skipped.push('"' + entry.name + '" (' + error + ')'); return; }
                    ws.files.push({ name: entry.name, content: text });
                });
                if (!findFile(ws, language.fileName)) {
                    if (ws.files.length >= (limits.maxFiles || 20)) ws.files.pop();
                    ws.files.unshift({ name: language.fileName, content: '' });
                }
                if (totalBytes(ws) > (limits.maxTotalBytes || 102400)) {
                    notify('Dosyaların toplamı ' + Math.round((limits.maxTotalBytes || 102400) / 1024) +
                           ' KB sınırını aşıyor; workspace oluşturulmadı.', 'error');
                    return;
                }
                addWorkspace(answer.name, language.id, ws.files, language.fileName);
                var message = '"' + answer.name + '" ' + ws.files.length + ' dosyayla oluşturuldu.';
                if (skipped.length) notify(message + ' Alınmayanlar: ' + skipped.join(', '), 'error');
                else notify(message, 'success');
            });
        }).catch(function (err) {
            notify('"' + zipFile.name + '" açılamadı: ' + err.message, 'error');
        });
    }

    zipImportButton.addEventListener('click', function () { zipInput.click(); });
    zipInput.addEventListener('change', function () {
        var file = zipInput.files && zipInput.files[0];
        zipInput.value = '';
        if (file) importZip(file);
    });

    newWorkspaceButton.addEventListener('click', createWorkspace);
    newFileButton.addEventListener('click', createFile);

    // ------------------------------------------------------------------
    // Örnekler: seçilen örnek yeni bir workspace olarak açılır
    // ------------------------------------------------------------------

    function fillExamples() {
        exampleList.textContent = '';
        languages.forEach(function (language) {
            var group = document.createElement('optgroup');
            group.label = language.name;
            examples.forEach(function (example) {
                if (example.languageId !== language.id) return;
                var option = document.createElement('option');
                option.value = String(example.id);
                option.textContent = example.title;
                group.appendChild(option);
            });
            if (group.children.length) exampleList.appendChild(group);
        });
        openExampleButton.disabled = !examples.length;
    }

    function selectExampleFor(ws) {
        if (!ws) return;
        for (var i = 0; i < examples.length; i++) {
            if (examples[i].languageId === ws.languageId) {
                exampleList.value = String(examples[i].id);
                return;
            }
        }
    }

    openExampleButton.addEventListener('click', function () {
        var id = parseInt(exampleList.value, 10);
        var example = null;
        for (var i = 0; i < examples.length; i++)
            if (examples[i].id === id) example = examples[i];
        var language = example && languageById(example.languageId);
        if (!language || !canAddWorkspace()) return;
        addWorkspace(uniqueWorkspaceName(example.title), language.id,
                     [{ name: language.fileName, content: example.code }], language.fileName);
        notify(example.inputHint ? '"' + example.title + '" açıldı. ' + example.inputHint
                                 : '"' + example.title + '" yeni bir workspace olarak açıldı.', 'info');
    });

    // ------------------------------------------------------------------
    // Ad / dil sorma penceresi
    // ------------------------------------------------------------------

    var dialog = document.getElementById('nameDialog');
    var dialogTitle = document.getElementById('nameDialogTitle');
    var dialogLabel = document.getElementById('nameDialogLabel');
    var dialogInput = document.getElementById('nameDialogInput');
    var dialogHint = document.getElementById('nameDialogHint');
    var dialogLanguageRow = document.getElementById('nameDialogLanguageRow');
    var dialogLanguage = document.getElementById('nameDialogLanguage');
    var dialogError = document.getElementById('nameDialogError');
    var dialogCancel = document.getElementById('nameDialogCancel');
    var dialogConfirm = document.getElementById('nameDialogConfirm');
    var dialogState = null;

    languages.forEach(function (language) {
        var option = document.createElement('option');
        option.value = String(language.id);
        option.textContent = language.name;
        dialogLanguage.appendChild(option);
    });

    /// Pencereyi açar; "Vazgeç" veya Esc ile null, onayla { name, languageId } döner.
    function askName(options) {
        return new Promise(function (resolve) {
            dialogState = { options: options, resolve: resolve };
            dialogTitle.textContent = options.title;
            dialogLabel.textContent = options.label;
            dialogInput.value = options.value || '';
            dialogInput.placeholder = options.placeholder || '';
            dialogHint.textContent = options.hint || '';
            dialogConfirm.textContent = options.confirmText;
            dialogError.textContent = '';
            dialogLanguageRow.style.display = options.withLanguage ? '' : 'none';
            if (options.withLanguage && options.languageId) dialogLanguage.value = String(options.languageId);
            dialog.showModal();
            dialogInput.focus();
            dialogInput.select();
        });
    }

    function closeDialog(answer) {
        if (!dialogState) return;
        var resolve = dialogState.resolve;
        dialogState = null;
        if (dialog.open) dialog.close();
        resolve(answer);
    }

    function confirmDialog() {
        if (!dialogState) return;
        var name = dialogInput.value.trim();
        var error = dialogState.options.validate ? dialogState.options.validate(name) : null;
        if (error) {
            dialogError.textContent = error;
            dialogInput.focus();
            return;
        }
        closeDialog({ name: name, languageId: parseInt(dialogLanguage.value, 10) });
    }

    dialogConfirm.addEventListener('click', confirmDialog);
    dialogCancel.addEventListener('click', function () { closeDialog(null); });
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); closeDialog(null); });
    dialog.addEventListener('keydown', function (e) {
        // Enter, sayfanın ASP.NET formunu göndermesin; pencereyi onaylasın
        if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
            e.preventDefault();
            confirmDialog();
        }
    });
    dialogInput.addEventListener('input', function () { dialogError.textContent = ''; });

    // Bu sayfada sunucuya form gönderilmez; bir alanda Enter'a basılınca sayfa yenilenmesin
    if (app.closest('form')) {
        app.closest('form').addEventListener('submit', function (e) { e.preventDefault(); });
    }

    /// Dosyaları dışarıdan (yapay zekâ) değişen workspace'i gösterir ve kaydeder
    function showChanged(ws) {
        if (ws === active) {
            showActiveFile();
            renderFiles();
        } else {
            selectWorkspace(ws);
        }
        markDirty(ws);
    }

    // ------------------------------------------------------------------
    // Terminal için: çalıştırılacak workspace (Scripts/terminal.js kullanır)
    // ------------------------------------------------------------------

    window.OcWorkspaces = {
        runPayload: function () {
            if (!active) return null;
            return { key: active.key, name: active.name, languageId: active.languageId, files: copyFiles(active.files) };
        },

        // Terminal için: açık workspace'in anahtarı ve bir workspace'in adı / çıktı saklama anahtarı
        activeKey: function () { return active ? active.key : null; },
        workspaceInfo: function (key) {
            var ws = findByKey(key);
            return ws ? { name: ws.name, terminalKey: terminalKey(ws) } : null;
        },

        // AI Chat (Scripts/chat.js) için: açık workspace ve editördeki dosya
        activeTarget: function () {
            if (!active) return null;
            var language = languageById(active.languageId);
            return {
                workspaceKey: active.key,
                workspaceName: active.name,
                // AI Chat için: giriş yapılmışsa sunucudaki Id (henüz kaydedilmediyse null) ve sohbetlerin
                // bu tarayıcıda saklanacağı anahtar (misafir)
                workspaceId: active.id || null,
                chatKey: user ? null : terminalKey(active),
                languageId: active.languageId,
                languageName: language ? language.name : '',
                fileName: active.activeFile,
                files: copyFiles(active.files)
            };
        },

        // AI Chat için: workspace'in şimdiki dosyaları (kopya); workspace silindiyse null
        filesOf: function (workspaceKey) {
            var ws = findByKey(workspaceKey);
            return ws ? copyFiles(ws.files) : null;
        },

        // AI Chat'in önerdiği değişiklikleri uygular: changes = [{ name, content, status: added|modified|deleted }].
        // Önceki hali döndürür (Geri al için restoreFiles'a verilir); workspace silindiyse null.
        // Kurallar (ad, sayı, boyut) sunucuda kontrol edildi; kaydederken ve çalıştırırken yine kontrol edilir.
        applyChanges: function (workspaceKey, changes) {
            var ws = findByKey(workspaceKey);
            if (!ws) return null;
            var snapshot = { files: copyFiles(ws.files), activeFile: ws.activeFile };
            var entry = entryName(ws);
            var opened = null;
            changes.forEach(function (change) {
                var file = findFile(ws, change.name);
                if (change.status === 'deleted') {
                    if (file && file.name !== entry) ws.files.splice(ws.files.indexOf(file), 1);
                    return;
                }
                if (file) file.content = change.content;
                else ws.files.push({ name: change.name, content: change.content });
                // Açık dosya değiştiyse o açık kalsın; değilse ilk değişen dosya açılsın
                if (change.name === snapshot.activeFile || opened === null) opened = change.name;
            });
            if (opened !== null) ws.activeFile = opened;
            if (!findFile(ws, ws.activeFile)) ws.activeFile = entry;
            showChanged(ws);
            return snapshot;
        },

        // applyChanges'in döndürdüğü önceki hali geri yükler. Workspace silindiyse false.
        restoreFiles: function (workspaceKey, snapshot) {
            var ws = findByKey(workspaceKey);
            if (!ws || !snapshot) return false;
            ws.files = copyFiles(snapshot.files);
            ws.activeFile = findFile(ws, snapshot.activeFile) ? snapshot.activeFile : entryName(ws);
            showChanged(ws);
            return true;
        },

        // AI Chat için: giriş yapılmışsa workspace'i hemen kaydeder ve sunucudaki Id'sini verir
        // (sohbetler veritabanında workspace'e bağlanır). Misafirde veya workspace silindiyse null.
        ensureSaved: function (workspaceKey) {
            var ws = findByKey(workspaceKey);
            if (!user || !ws) return Promise.resolve(null);
            if (ws.id && !ws.dirty && !ws.saving) return Promise.resolve(ws.id);
            if (!cloudReady) return Promise.resolve(ws.id || null);
            return (ws.saving ? ws.savePromise : saveCloud(ws)).then(function () {
                if (ws.error) throw new Error('Workspace kaydedilemedi: ' + ws.error);
                return ws.id || null;
            });
        },

        // Hızlı açma (Ctrl+P, Scripts/shortcuts.js) için: tüm workspace'ler ve açık workspace'in dosyaları
        list: function () {
            return workspaces.map(function (ws) {
                var language = languageById(ws.languageId);
                return {
                    key: ws.key,
                    name: ws.name,
                    languageName: language ? language.name : '',
                    isActive: ws === active,
                    activeFile: ws.activeFile,
                    files: ws.files.map(function (f) { return f.name; })
                };
            });
        },
        openWorkspace: function (key) {
            var ws = findByKey(key);
            if (ws && ws !== active) selectWorkspace(ws);
            editor.focus();
        },
        openFile: function (key, name) {
            var ws = findByKey(key);
            if (!ws || !findFile(ws, name)) return;
            if (ws !== active) {
                ws.activeFile = name;
                selectWorkspace(ws);
                editor.focus();
            } else if (active.activeFile !== name) {
                selectFile(name);
            } else {
                editor.focus();
            }
        },
        saveNow: saveNow,
        saveBlob: saveBlob,
        downloadName: downloadName,

        notify: notify
    };

    // ------------------------------------------------------------------
    // Başlangıç
    // ------------------------------------------------------------------

    function createDefaultWorkspace() {
        var language = languages[0];
        if (!language) return;
        addWorkspace(uniqueWorkspaceName('Workspace 1'), language.id, starterFiles(language), language.fileName);
    }

    function startGuest() {
        workspaces = loadGuest();
        if (!workspaces.length) {
            createDefaultWorkspace();
            saveGuestNow();
        } else {
            selectWorkspace(restoreActive());
            setSaveStatus('Bu tarayıcıdan yüklendi', 'ok');
        }
    }

    function startCloud() {
        setSaveStatus('Workspace\'ler yükleniyor…', 'pending');
        api('list').then(function (result) {
            workspaces = (result.workspaces || []).map(function (w) {
                return { key: newKey(), id: w.id, name: w.name, languageId: w.languageId, activeFile: w.activeFile, files: w.files || [] };
            });
            cloudReady = true;

            // Giriş yapmadan önce bu tarayıcıda oluşturulan workspace'ler hesaba aktarılır.
            // Hiç değiştirilmemiş başlangıç workspace'i (tek dosya, örnek kod aynen) aktarılmaz.
            var guest = loadGuest().filter(function (ws) {
                var language = languageById(ws.languageId);
                var untouched = ws.files.length === 1 && language &&
                                ws.files[0].content === starterFiles(language)[0].content;
                return !untouched;
            });
            var room = (limits.maxWorkspaces || 50) - workspaces.length;
            var imported = guest.slice(0, Math.max(0, room));
            imported.forEach(function (ws) {
                ws.name = uniqueWorkspaceName(ws.name);
                ws.dirty = true;
                workspaces.push(ws);
            });

            if (!workspaces.length) createDefaultWorkspace();
            else selectWorkspace(restoreActive());

            if (imported.length) {
                Promise.all(imported.map(function (ws) { return saveCloud(ws); })).then(function () {
                    var failed = imported.filter(function (ws) { return ws.error; });
                    if (failed.length) {
                        notify('Bu tarayıcıdaki workspace\'lerin bir kısmı hesabınıza aktarılamadı: ' + failed[0].error, 'error');
                        return;
                    }
                    try { localStorage.removeItem(GUEST_KEY); } catch (e) { }
                    var skipped = guest.length - imported.length;
                    notify('Bu tarayıcıdaki ' + imported.length + ' workspace hesabınıza aktarıldı.' +
                           (skipped > 0 ? ' Sınır nedeniyle ' + skipped + ' tanesi aktarılamadı ve tarayıcıda kaldı.' : ''), 'success');
                });
            } else {
                flushCloud(false);
            }
            updateSaveStatus();
        }, function (err) {
            // Liste alınamadıysa kaydetme yapılmaz (aynı workspace'ler ikinci kez oluşmasın)
            notify('Workspace\'ler yüklenemedi: ' + err.message + ' Sayfayı yenileyin.', 'error');
            setSaveStatus('Bulut bağlantısı yok; değişiklikler kaydedilmiyor', 'error');
            var language = languages[0];
            if (language) {
                workspaces = [{ key: newKey(), id: null, name: 'Geçici', languageId: language.id,
                                activeFile: language.fileName, files: starterFiles(language) }];
                selectWorkspace(workspaces[0]);
            }
        });
    }

    // Sayfadan ayrılırken bekleyen kayıtlar hemen gönderilsin
    window.addEventListener('beforeunload', function (e) {
        if (!user) {
            if (workspaces.some(function (w) { return w.dirty; })) saveGuestNow();
            return;
        }
        if (!cloudReady) return;
        flushCloud(true);
        if (workspaces.some(function (w) { return w.error; })) {
            e.preventDefault();
            e.returnValue = '';   // kaydedilemeyen değişiklik var: tarayıcı onay sorsun
        }
    });

    fillExamples();
    render();
    showActiveFile();
    if (user) startCloud();
    else startGuest();
})();
