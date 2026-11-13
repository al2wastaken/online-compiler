// Online Compiler - AI Chat (terminalin yanındaki "AI Chat" sekmesi).
//
// Kullanıcı açık workspace hakkında yapay zekâyla yazışır. Yapay zekâ kodu açıklayabilir, hata bulabilir ve araç
// kullanarak dosya yazıp programı Docker sandbox'ında çalıştırabilir (sunucu: Ai.ashx + Ai/ChatAgent.cs).
//
//   - Bağlam workspace'e özeldir: her workspace'in kendi sohbetleri vardır; yapay zekâ yalnızca o workspace'in
//     dosyalarını ve o sohbetin mesajlarını görür. "Yeni sohbet" bağlamı sıfırlar.
//   - Cevap arka planda üretilir; bu dosya ~0,6 saniyede bir Ai.ashx?action=status ile yeni parçaları alır.
//     Modelin düşünme süreci, yazdığı cevap ve araç adımları (dosya yazıldı, program çalıştırıldı) canlı görünür.
//   - Yapay zekânın dosya değişiklikleri öneridir: fark (diff) olarak gösterilir; "Uygula" ile workspace'e yazılır,
//     "Geri al" ile önceki hale döner.
//   - Giriş yapılmışsa sohbetler veritabanında saklanır. Misafirin sohbetleri bu tarayıcıda (localStorage) durur
//     ve geçmiş her mesajla sunucuya gönderilir.
//   - Kullanım token'a göre ölçülür; sekme çubuğunda kullanılan bütçe yüzde olarak görünür.
//
// Güvenlik: yapay zekânın yazdığı hiçbir metin HTML olarak yorumlanmaz; her şey createElement + textContent ile çizilir.
(function () {
    'use strict';

    var dataElement = document.getElementById('appData');
    var app = document.getElementById('terminalApp');
    var pane = document.getElementById('terminalPane');
    var panel = document.getElementById('chatPanel');
    if (!dataElement || !app || !pane || !panel) return;

    var data = {};
    try { data = JSON.parse(dataElement.textContent || '{}'); } catch (e) { }
    var settings = data.ai || {};
    var user = data.user || null;
    if (!settings.enabled) return;     // sunucuda API anahtarı yok: sekme gizli kalır

    var POLL_MS = 600;
    var GUEST_PREFIX = 'oc_chat_';
    var MAX_GUEST_CONVERSATIONS = 10;

    var tabTerminal = document.getElementById('tabTerminal');
    var tabChat = document.getElementById('tabChat');
    var usageBadge = document.getElementById('chatUsage');
    var conversationSelect = document.getElementById('chatConversation');
    var newButton = document.getElementById('chatNew');
    var deleteButton = document.getElementById('chatDelete');
    var log = document.getElementById('chatLog');
    var input = document.getElementById('chatInput');
    var modelSelect = document.getElementById('chatModel');
    var hint = document.getElementById('chatHint');
    var sendButton = document.getElementById('chatSend');
    var stopButton = document.getElementById('chatStop');

    var target = null;            // açık workspace (OcWorkspaces.activeTarget)
    var conversations = [];       // [{id, title, updated}] — misafirde mesajlarıyla birlikte
    var conversationId = null;    // seçili sohbet (giriş: sunucu Id'si, misafir: yerel Id)
    var messages = [];            // seçili sohbetin mesajları
    var job = null;               // süren cevap: {id, blocks, workspaceKey, chatKey, conversationId, element, timer}
    var quota = null;
    var undo = {};                // mesaj Id → uygulamadan önceki workspace hali (Geri al için, bu sayfada)
    var loadToken = 0;            // workspace hızlı değişirse eski yükleme sonucu yok sayılsın

    tabChat.classList.remove('d-none');
    input.maxLength = settings.maxMessage || 4000;

    function workspaces() { return window.OcWorkspaces; }
    function fingerprint() { return window.OcFingerprint ? window.OcFingerprint() : ''; }

    function storageGet(key) {
        try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
    }
    function storageSet(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }

    function postJson(action, body) {
        return fetch(settings.url + '?action=' + action, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-OC-Request': '1' },
            body: JSON.stringify(body || {})
        }).then(function (response) {
            return response.json().catch(function () { return {}; }).then(function (json) {
                if (!response.ok || json.error) {
                    var error = new Error(json.error || ('Sunucu hatası (' + response.status + ').'));
                    error.status = response.status;
                    throw error;
                }
                return json;
            });
        });
    }

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    function formatTokens(n) {
        if (!n) return '0';
        return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + 'k' : String(n);
    }

    // ==================================================================
    // Sekmeler: Terminal / AI Chat
    // ==================================================================

    function showTab(name) {
        var chat = name === 'chat';
        pane.classList.toggle('is-chat', chat);
        panel.hidden = !chat;
        tabChat.classList.toggle('is-active', chat);
        tabTerminal.classList.toggle('is-active', !chat);
        tabChat.setAttribute('aria-selected', String(chat));
        tabTerminal.setAttribute('aria-selected', String(!chat));
        usageBadge.classList.toggle('d-none', !chat || !quota);
        try { localStorage.setItem('oc_pane_tab', name); } catch (e) { }
        if (chat) {
            scrollToBottom(true);
            input.focus();
        }
    }

    tabTerminal.addEventListener('click', function () { showTab('terminal'); });
    tabChat.addEventListener('click', function () { showTab('chat'); });

    // Program çalışmaya başlayınca (Çalıştır, Ctrl+Enter) çıktı görünsün diye terminale dön
    new MutationObserver(function () {
        if (app.classList.contains('is-running') && !panel.hidden) showTab('terminal');
    }).observe(app, { attributes: true, attributeFilter: ['class'] });

    // ==================================================================
    // Bütçe ve modeller
    // ==================================================================

    function loadQuota() {
        return postJson('quota', { fingerprint: fingerprint() }).then(showQuota).catch(function (err) {
            hint.textContent = err.message;
        });
    }

    function showQuota(q) {
        if (!q) return;
        quota = q;
        var left = Math.max(0, 100 - q.percentUsed);
        usageBadge.textContent = 'Bütçe %' + left;
        usageBadge.className = 'chat-usage' + (left <= 10 ? ' is-low' : '') + (panel.hidden ? ' d-none' : '');
        usageBadge.title = q.loggedIn
            ? 'Son ' + q.windowHours + ' saatte bütçenin %' + q.percentUsed + '\'i kullanıldı (' +
              formatTokens(q.used) + ' / ' + formatTokens(q.budget) + ' birim).' +
              (q.resetText ? ' Yer açılmaya başlaması: ~' + q.resetText + '.' : '')
            : 'Giriş yapmadan kullanılan deneme bütçesi: %' + q.percentUsed + ' (' + formatTokens(q.used) + ' / ' +
              formatTokens(q.budget) + ' birim). Giriş yapınca her ' + 24 + ' saatte yenilenen daha büyük bir bütçe.';
        fillModels(q.models || []);
        updateComposer();
    }

    function fillModels(models) {
        if (modelSelect.options.length) return;
        var saved = null;
        try { saved = localStorage.getItem('oc_chat_model'); } catch (e) { }
        models.forEach(function (m) {
            var option = el('option', null, m.label + (m.weight < 1 ? ' · daha az bütçe' : ''));
            option.value = m.id;
            modelSelect.appendChild(option);
        });
        if (saved && models.some(function (m) { return m.id === saved; })) modelSelect.value = saved;
    }

    modelSelect.addEventListener('change', function () {
        try { localStorage.setItem('oc_chat_model', modelSelect.value); } catch (e) { }
    });

    function updateComposer() {
        var busy = !!job;
        var empty = quota && quota.message;
        sendButton.hidden = busy;
        stopButton.hidden = !busy;
        sendButton.disabled = !!empty || !target;
        input.disabled = !target;
        hint.textContent = '';
        hint.className = 'chat-hint';
        if (empty) {
            hint.textContent = quota.message;
            hint.className = 'chat-hint is-error';
            if (!quota.loggedIn) {
                hint.appendChild(document.createTextNode(' '));
                var a = el('a', null, 'Giriş yap');
                a.href = settings.loginUrl;
                hint.appendChild(a);
            }
        } else if (busy) {
            hint.textContent = 'Yapay zekâ çalışıyor…';
        }
    }

    // ==================================================================
    // Sohbetler (workspace başına)
    // ==================================================================

    function guestKey(t) { return GUEST_PREFIX + (t ? t.chatKey : ''); }

    function guestLoad(t) {
        var stored = storageGet(guestKey(t));
        return stored && Array.isArray(stored.conversations) ? stored.conversations : [];
    }

    // Misafirin sohbetlerini kaydeder; yer kalmadıysa en eski sohbetleri atarak tekrar dener
    function guestSave(t, list) {
        list = list.slice(0, MAX_GUEST_CONVERSATIONS);
        while (!storageSet(guestKey(t), { conversations: list }) && list.length > 1) list.pop();
    }

    function activeKey(t) {
        return 'oc_chat_active_' + (user ? 'u' + user.id + '-' + t.workspaceId : t.chatKey);
    }

    // Açık workspace değişti (veya sayfa açıldı): sohbet listesini ve son açık sohbeti yükle
    function loadWorkspace() {
        var token = ++loadToken;
        target = workspaces() ? workspaces().activeTarget() : null;
        conversations = [];
        conversationId = null;
        messages = [];
        if (!target) {
            renderConversations();
            renderLog();
            updateComposer();
            return;
        }
        if (!user) {
            conversations = guestLoad(target);
            selectConversation(pickRemembered());
            return;
        }
        if (!target.workspaceId) {      // yeni workspace henüz kaydedilmedi: sohbeti yok
            renderConversations();
            renderLog();
            updateComposer();
            return;
        }
        postJson('conversations', { workspaceId: target.workspaceId }).then(function (result) {
            if (token !== loadToken) return;
            conversations = result.conversations || [];
            selectConversation(pickRemembered());
        }).catch(function (err) {
            if (token !== loadToken) return;
            renderConversations();
            renderLog(err.message);
        });
    }

    function pickRemembered() {
        var remembered = null;
        try { remembered = localStorage.getItem(activeKey(target)); } catch (e) { }
        for (var i = 0; i < conversations.length; i++)
            if (String(conversations[i].id) === remembered) return conversations[i].id;
        return conversations.length ? conversations[0].id : null;
    }

    function selectConversation(id) {
        var token = ++loadToken;
        conversationId = id;
        messages = [];
        try {
            if (id === null) localStorage.removeItem(activeKey(target));
            else localStorage.setItem(activeKey(target), String(id));
        } catch (e) { }
        renderConversations();
        if (id === null) {
            renderLog();
            updateComposer();
            return;
        }
        if (!user) {
            var conversation = findConversation(id);
            messages = conversation ? conversation.messages || [] : [];
            renderLog();
            updateComposer();
            return;
        }
        renderLog('Sohbet yükleniyor…');
        postJson('messages', { conversationId: id }).then(function (result) {
            if (token !== loadToken) return;
            messages = result.messages || [];
            renderLog();
            updateComposer();
        }).catch(function (err) {
            if (token !== loadToken) return;
            renderLog(err.message);
        });
    }

    function findConversation(id) {
        for (var i = 0; i < conversations.length; i++)
            if (conversations[i].id === id) return conversations[i];
        return null;
    }

    function renderConversations() {
        conversationSelect.textContent = '';
        var current = el('option', null, 'Yeni sohbet');
        current.value = '';
        conversationSelect.appendChild(current);
        conversations.forEach(function (c) {
            var option = el('option', null, c.title);
            option.value = String(c.id);
            conversationSelect.appendChild(option);
        });
        conversationSelect.value = conversationId === null ? '' : String(conversationId);
        conversationSelect.disabled = !target || !!job;
        newButton.disabled = !target || !!job || conversationId === null;
        deleteButton.disabled = !target || !!job || conversationId === null;
    }

    conversationSelect.addEventListener('change', function () {
        var value = conversationSelect.value;
        var id = null;
        conversations.forEach(function (c) { if (String(c.id) === value) id = c.id; });
        selectConversation(id);
    });

    newButton.addEventListener('click', function () {
        selectConversation(null);
        input.focus();
    });

    deleteButton.addEventListener('click', function () {
        var conversation = findConversation(conversationId);
        if (!conversation || !window.confirm('"' + conversation.title + '" sohbeti silinsin mi? Bu işlem geri alınamaz.')) return;
        var id = conversationId;
        var done = function () {
            conversations = conversations.filter(function (c) { return c.id !== id; });
            selectConversation(conversations.length ? conversations[0].id : null);
        };
        if (!user) {
            guestSave(target, conversations.filter(function (c) { return c.id !== id; }));
            done();
            return;
        }
        postJson('delete', { conversationId: id }).then(done).catch(function (err) {
            workspaces().notify('Sohbet silinemedi: ' + err.message, 'error');
        });
    });

    // ==================================================================
    // Mesaj gönderme ve canlı cevap
    // ==================================================================

    function send(text) {
        text = (text === undefined ? input.value : text).trim();
        if (!text || job || !target) return;
        if (quota && quota.message) return;
        var sent = workspaces().activeTarget();
        if (!sent) return;
        target = sent;

        var userMessage = { role: 'user', text: text, date: new Date().toISOString() };
        var history = messages.slice();
        input.value = '';
        messages.push(userMessage);

        job = {
            id: null, blocks: [], since: 0, failures: 0,
            workspaceKey: sent.workspaceKey, chatKey: sent.chatKey,
            conversationId: conversationId, element: null, timer: null
        };
        renderLog();
        updateComposer();
        renderConversations();

        var prepare = user ? workspaces().ensureSaved(sent.workspaceKey) : Promise.resolve(null);
        prepare.then(function (workspaceId) {
            var body = {
                workspaceId: workspaceId,
                conversationId: user ? conversationId : null,
                languageId: sent.languageId,
                activeFile: sent.fileName,
                files: sent.files,
                message: text,
                model: modelSelect.value,
                fingerprint: fingerprint()
            };
            if (!user) body.history = history.map(guestHistoryItem);
            return postJson('send', body);
        }).then(function (started) {
            job.id = started.jobId;
            if (user) {
                if (conversationId === null && started.conversationId) {
                    conversationId = job.conversationId = started.conversationId;
                    conversations.unshift({ id: conversationId, title: titleFrom(text), updated: new Date().toISOString() });
                    try { localStorage.setItem(activeKey(sent), String(conversationId)); } catch (e) { }
                    renderConversations();
                }
            } else {
                saveGuestMessage(job, userMessage, text);
            }
            poll();
        }).catch(function (err) {
            messages.pop();           // gönderilemeyen mesaj geri kutuya
            input.value = text;
            finishJob();
            renderLog();
            hint.textContent = err.message;
            hint.className = 'chat-hint is-error';
            loadQuota();
        });
    }

    function guestHistoryItem(m) {
        return {
            role: m.role, text: m.text, applied: m.applied === true,
            changes: (m.changes || []).map(function (c) { return { name: c.name, status: c.status }; })
        };
    }

    function titleFrom(text) {
        text = text.replace(/\s+/g, ' ').trim();
        return text.length <= 60 ? text : text.slice(0, 59) + '…';
    }

    // Misafir: mesajı ait olduğu workspace'in yerel sohbetine yazar (gerekirse sohbet açar)
    function saveGuestMessage(owner, message, firstText) {
        var t = { chatKey: owner.chatKey };
        var list = guestLoad(t);
        var conversation = null;
        list.forEach(function (c) { if (c.id === owner.conversationId) conversation = c; });
        if (!conversation) {
            conversation = { id: 'l' + Date.now().toString(36), title: titleFrom(firstText || message.text), messages: [] };
            list.unshift(conversation);
            owner.conversationId = conversation.id;
        }
        conversation.messages.push(message);
        conversation.updated = new Date().toISOString();
        list.sort(function (a, b) { return (b.updated || '').localeCompare(a.updated || ''); });
        guestSave(t, list);
        // Şu an bu workspace açıksa listeyi tazele
        if (target && target.chatKey === owner.chatKey) {
            conversations = guestLoad(target);
            if (conversationId === null || conversationId === owner.conversationId) {
                conversationId = owner.conversationId;
                try { localStorage.setItem(activeKey(target), String(conversationId)); } catch (e) { }
            }
            renderConversations();
        }
    }

    function poll() {
        if (!job || !job.id) return;
        var current = job;
        postJson('status', { jobId: current.id, since: current.since }).then(function (status) {
            if (job !== current) return;
            current.failures = 0;
            current.blocks.splice(status.offset, current.blocks.length - status.offset);
            Array.prototype.push.apply(current.blocks, status.blocks || []);
            current.since = current.blocks.length;
            renderLive();
            if (status.state === 'running') {
                current.timer = setTimeout(poll, POLL_MS);
                return;
            }
            var result = status.result || {
                role: 'model', text: '⚠ ' + (status.error || 'Cevap alınamadı.'), steps: current.blocks.concat([
                    { type: 'error', text: status.error || 'Cevap alınamadı.' }])
            };
            completeJob(current, result);
        }).catch(function (err) {
            if (job !== current) return;
            if (err.status !== 404 && ++current.failures < 5) {
                current.timer = setTimeout(poll, POLL_MS * 3);
                return;
            }
            completeJob(current, { role: 'model', text: '⚠ ' + err.message, steps: [{ type: 'error', text: err.message }] });
        });
    }

    function completeJob(current, result) {
        result.role = 'model';
        if (!user) {
            result.id = 'm' + Date.now().toString(36);
            saveGuestMessage(current, stripForStorage(result));
        }
        // Bu cevabın sohbeti açıksa listeye ekle
        var visible = target && target.workspaceKey === current.workspaceKey && conversationId === current.conversationId;
        finishJob();
        if (visible) messages.push(result);
        renderLog();
        if (result.quota) showQuota(result.quota);
        else loadQuota();
        if (!visible && result.changes && result.changes.length)
            workspaces().notify('AI Chat cevabı hazır (başka bir workspace\'te). O workspace\'e dönünce görebilirsin.', 'info');
    }

    // Tarayıcıda saklanacak mesaj (bütçe bilgisi gerekmez)
    function stripForStorage(m) {
        var copy = {};
        Object.keys(m).forEach(function (k) { if (k !== 'quota') copy[k] = m[k]; });
        return copy;
    }

    function finishJob() {
        if (job && job.timer) clearTimeout(job.timer);
        job = null;
        updateComposer();
        renderConversations();
    }

    stopButton.addEventListener('click', function () {
        if (!job || !job.id) return;
        stopButton.disabled = true;
        postJson('cancel', { jobId: job.id }).catch(function () { }).then(function () { stopButton.disabled = false; });
    });

    sendButton.addEventListener('click', function () { send(); });
    input.addEventListener('keydown', function (e) {
        // Enter gönderir, Shift+Enter yeni satır
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            send();
        }
    });

    // ==================================================================
    // Çizim
    // ==================================================================

    function nearBottom() {
        return log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    }

    function scrollToBottom(force) {
        if (force || nearBottom()) log.scrollTop = log.scrollHeight;
    }

    function renderLog(notice) {
        log.textContent = '';
        if (notice) {
            log.appendChild(el('p', 'chat-empty', notice));
            return;
        }
        if (!messages.length && !job) {
            renderEmpty();
            return;
        }
        messages.forEach(function (m) { log.appendChild(m.role === 'user' ? userBubble(m) : modelMessage(m, false)); });
        if (job && target && job.workspaceKey === target.workspaceKey && job.conversationId === conversationId) {
            job.element = el('div', 'chat-msg is-model is-live');
            log.appendChild(job.element);
            renderLive();
        }
        scrollToBottom(true);
    }

    function renderEmpty() {
        var box = el('div', 'chat-empty');
        box.appendChild(el('p', 'chat-empty-title', target ? 'Bu workspace hakkında sor' : 'Önce bir workspace seç'));
        if (!target) { log.appendChild(box); return; }
        box.appendChild(el('p', null,
            'Yapay zekâ bu workspace\'in dosyalarını görür; kodu açıklar, hata bulur, kod yazar ve yazdığını çalıştırıp dener. ' +
            'Dosya değişiklikleri önce fark olarak gösterilir, "Uygula" demeden workspace değişmez.'));
        var chips = el('div', 'chat-chips');
        ['Bu kod ne yapıyor? Adım adım anlat.', 'Kodda hata var mı? Bul ve düzelt.',
         'Programa kullanıcıdan girdi alan bir menü ekle ve dene.'].forEach(function (text) {
            var chip = el('button', 'chat-chip', text);
            chip.type = 'button';
            chip.addEventListener('click', function () { input.value = text; input.focus(); });
            chips.appendChild(chip);
        });
        box.appendChild(chips);
        if (!user) {
            var note = el('p', 'chat-empty-note',
                'Giriş yapmadan küçük bir deneme bütçen var ve sohbetler yalnızca bu tarayıcıda saklanır. ');
            var a = el('a', null, 'Giriş yap');
            a.href = settings.loginUrl;
            note.appendChild(a);
            box.appendChild(note);
        }
        box.appendChild(el('p', 'chat-empty-note', 'Mesajlar ve workspace dosyaları Google Gemini\'ye gönderilir; gizli bilgi paylaşma.'));
        log.appendChild(box);
    }

    function userBubble(m) {
        var item = el('div', 'chat-msg is-user');
        item.appendChild(el('div', 'chat-bubble', m.text));
        return item;
    }

    // Süren cevabın kutusunu (bloklar geldikçe) yeniden çizer
    function renderLive() {
        if (!job || !job.element || !job.element.isConnected) return;
        var stick = nearBottom();
        var open = {};
        job.element.querySelectorAll('details[data-index]').forEach(function (d) { open[d.dataset.index] = d.open; });
        job.element.textContent = '';
        var head = el('div', 'chat-msg-head');
        head.appendChild(el('span', 'chat-spinner'));
        head.appendChild(document.createTextNode(job.blocks.length ? ' Yapay zekâ çalışıyor…' : ' Yapay zekâ düşünüyor…'));
        job.element.appendChild(head);
        renderBlocks(job.element, job.blocks, true, open);
        if (stick) scrollToBottom(true);
    }

    function modelMessage(m, live) {
        var item = el('div', 'chat-msg is-model');
        var blocks = Array.isArray(m.steps) && m.steps.length ? m.steps : null;
        if (!blocks) {
            blocks = [];
            if (m.thought) blocks.push({ type: 'thought', text: m.thought });
            blocks.push({ type: 'text', text: m.text || '' });
        } else if (!blocks.some(function (b) { return b.type === 'text'; }) && m.text && m.text.indexOf('⚠') !== 0) {
            blocks = blocks.concat([{ type: 'text', text: m.text }]);
        }
        renderBlocks(item, blocks, live, {});
        if (m.changes && m.changes.length) item.appendChild(changesCard(m));
        var meta = [];
        if (m.modelLabel) meta.push(m.modelLabel);
        var t = m.tokens || {};
        if (t.input || t.output) {
            meta.push(formatTokens((t.input || 0) + (t.output || 0) + (t.thoughts || 0)) + ' token');
            if (t.units && quota && quota.budget) {
                var percent = t.units * 100 / quota.budget;
                meta.push('bütçenin %' + (percent < 1 ? percent.toFixed(1).replace('.', ',') : Math.round(percent)) + '\'i');
            }
        }
        if (meta.length) {
            var foot = el('div', 'chat-msg-foot', meta.join(' · '));
            foot.title = 'Girdi ' + (t.input || 0) + ', çıktı ' + (t.output || 0) + ', düşünme ' + (t.thoughts || 0) +
                         ' token; ' + (t.units || 0) + ' bütçe birimi';
            item.appendChild(foot);
        }
        return item;
    }

    var TOOL_ICONS = { write: '✎', delete: '🗑', run: '▶', ok: '✓', error: '✗' };

    function renderBlocks(container, blocks, live, open) {
        blocks.forEach(function (block, index) {
            var last = index === blocks.length - 1;
            if (block.type === 'thought') {
                var details = el('details', 'chat-thought');
                details.dataset.index = String(index);
                details.open = open[String(index)] !== undefined ? open[String(index)] : (live && last);
                var words = (block.text || '').split(/\s+/).filter(Boolean).length;
                details.appendChild(el('summary', null, (live && last ? 'Düşünüyor… ' : 'Düşünme süreci ') + '(' + words + ' kelime)'));
                var body = el('div', 'chat-thought-body');
                renderMarkdown(body, block.text || '');
                details.appendChild(body);
                container.appendChild(details);
            } else if (block.type === 'text') {
                if (!(block.text || '').trim()) return;
                var md = el('div', 'chat-md');
                renderMarkdown(md, block.text);
                container.appendChild(md);
            } else if (block.type === 'tool') {
                var status = block.status || 'ok';
                var tool = el('div', 'chat-tool is-' + status);
                var line = el('div', 'chat-tool-line');
                line.appendChild(el('span', 'chat-tool-icon' + (status === 'run' && live && last ? ' is-active' : ''),
                    TOOL_ICONS[status] || '•'));
                line.appendChild(el('span', null, block.text));
                tool.appendChild(line);
                if (block.detail) {
                    var more = el('details', 'chat-tool-detail');
                    more.dataset.index = String(index);
                    more.open = open[String(index)] !== undefined ? open[String(index)] : status === 'error';
                    more.appendChild(el('summary', null, 'Ayrıntı'));
                    more.appendChild(el('pre', null, block.detail));
                    tool.appendChild(more);
                }
                container.appendChild(tool);
            } else {
                container.appendChild(el('div', block.type === 'error' ? 'chat-error' : 'chat-info', block.text));
            }
        });
    }

    // ---- Önerilen değişiklikler: fark, Uygula / Reddet / Geri al -------------------------------

    var STATUS_LABELS = { added: 'yeni', modified: 'değişti', deleted: 'silinecek' };

    function changesCard(m) {
        var card = el('div', 'chat-changes' + (m.applied === true ? ' is-applied' : m.applied === false ? ' is-rejected' : ''));
        var head = el('div', 'chat-changes-head');
        head.appendChild(el('span', 'chat-changes-title', 'Önerilen değişiklikler (' + m.changes.length + ' dosya)'));
        var actions = el('span', 'chat-changes-actions');
        if (m.applied === true) {
            actions.appendChild(el('span', 'chat-changes-state', 'Uygulandı ✓'));
            if (undo[m.id]) actions.appendChild(actionButton('Geri al', function () { revert(m); }));
        } else if (m.applied === false) {
            actions.appendChild(el('span', 'chat-changes-state', 'Uygulanmadı'));
            actions.appendChild(actionButton('Yine de uygula', function () { apply(m); }));
        } else {
            actions.appendChild(actionButton('Reddet', function () { setApplied(m, false); renderLog(); }));
            actions.appendChild(actionButton('Uygula', function () { apply(m); }, true));
        }
        head.appendChild(actions);
        card.appendChild(head);

        m.changes.forEach(function (change, index) {
            var details = el('details', 'chat-file');
            details.open = m.applied !== true && m.changes.length <= 2 && index === 0;
            var summary = el('summary');
            summary.appendChild(el('code', null, change.name));
            summary.appendChild(el('span', 'chat-file-tag is-' + change.status, STATUS_LABELS[change.status] || change.status));
            var diff = renderDiff(change.before || '', change.content || '');
            summary.appendChild(el('span', 'chat-file-stats', '+' + diff.added + ' −' + diff.removed));
            details.appendChild(summary);
            details.appendChild(diff.element);
            card.appendChild(details);
        });
        return card;
    }

    function actionButton(text, onClick, primary) {
        var button = el('button', 'btn btn-sm ' + (primary ? 'btn-primary' : 'btn-ghost'), text);
        button.type = 'button';
        button.addEventListener('click', onClick);
        return button;
    }

    function apply(m) {
        if (!target) return;
        var current = workspaces().filesOf(target.workspaceKey);
        if (!current) return;
        // Yapay zekâ çalışırken (veya sonra) aynı dosyalar değiştirildiyse üzerine yazmadan önce sor
        var byName = {};
        current.forEach(function (f) { byName[f.name] = f.content; });
        var edited = m.changes.filter(function (c) {
            return c.status !== 'added' && byName[c.name] !== undefined && byName[c.name] !== (c.before || '');
        }).map(function (c) { return c.name; });
        if (edited.length && !window.confirm(edited.join(', ') + ' bu öneriden sonra değiştirilmiş. Uygularsan o ' +
                                             'değişikliklerin üzerine yazılır. Devam edilsin mi?')) return;
        var snapshot = workspaces().applyChanges(target.workspaceKey, m.changes);
        if (!snapshot) return;
        undo[m.id] = snapshot;
        setApplied(m, true);
        renderLog();
        workspaces().notify(m.changes.length + ' dosya AI Chat önerisiyle güncellendi.', 'success', {
            label: 'Geri al', onClick: function () { revert(m); }
        });
    }

    function revert(m) {
        if (!target || !undo[m.id]) return;
        if (workspaces().restoreFiles(target.workspaceKey, undo[m.id])) {
            delete undo[m.id];
            setApplied(m, false);
            renderLog();
            workspaces().notify('Workspace AI Chat önerisinden önceki haline döndürüldü.', 'info');
        }
    }

    // Uygulandı bilgisi kaydedilir: yapay zekâ sonraki mesajlarda önerisinin uygulanıp uygulanmadığını bilir
    function setApplied(m, applied) {
        m.applied = applied;
        if (user) {
            if (m.id) postJson('applied', { messageId: m.id, applied: applied }).catch(function () { });
            return;
        }
        var list = guestLoad(target);
        list.forEach(function (c) {
            (c.messages || []).forEach(function (x) { if (x.id === m.id) x.applied = applied; });
        });
        guestSave(target, list);
    }

    // ---- Satır farkı (en uzun ortak alt dizi) ----------------------------------------------------

    function lineDiff(oldText, newText) {
        var a = oldText ? oldText.replace(/\r\n?/g, '\n').split('\n') : [];
        var b = newText ? newText.replace(/\r\n?/g, '\n').split('\n') : [];
        // Baştaki ve sondaki ortak satırlar tabloya girmesin (çoğu değişiklik küçüktür)
        var start = 0;
        while (start < a.length && start < b.length && a[start] === b[start]) start++;
        var endA = a.length, endB = b.length;
        while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }

        var ops = [], i, k;
        for (i = 0; i < start; i++) ops.push({ type: 'same', text: a[i] });
        var n = endA - start, m = endB - start;
        if (n * m > 4000000) {          // çok büyük: ayrıntısız (hepsi silindi + eklendi)
            for (i = start; i < endA; i++) ops.push({ type: 'del', text: a[i] });
            for (i = start; i < endB; i++) ops.push({ type: 'add', text: b[i] });
        } else {
            var lcs = [];
            for (i = n; i >= 0; i--) {
                lcs[i] = new Uint32Array(m + 1);
                for (var j = m - 1; j >= 0 && i < n; j--)
                    lcs[i][j] = a[start + i] === b[start + j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
            }
            i = 0; k = 0;
            while (i < n || k < m) {
                if (i < n && k < m && a[start + i] === b[start + k]) { ops.push({ type: 'same', text: a[start + i] }); i++; k++; }
                // Eşitlikte önce silinen satır gelir (alışılmış "- eski / + yeni" düzeni)
                else if (i < n && (k >= m || lcs[i + 1][k] >= lcs[i][k + 1])) { ops.push({ type: 'del', text: a[start + i] }); i++; }
                else { ops.push({ type: 'add', text: b[start + k] }); k++; }
            }
        }
        for (i = endA; i < a.length; i++) ops.push({ type: 'same', text: a[i] });
        return ops;
    }

    // Değişen satırların çevresinde 3 satır bağlam; uzun değişmeyen bölümler tek satıra iner
    function renderDiff(oldText, newText) {
        var ops = lineDiff(oldText, newText);
        var near = new Array(ops.length);
        var added = 0, removed = 0;
        ops.forEach(function (op, index) {
            if (op.type === 'same') return;
            if (op.type === 'add') added++; else removed++;
            for (var d = Math.max(0, index - 3); d <= Math.min(ops.length - 1, index + 3); d++) near[d] = true;
        });
        var pre = el('pre', 'chat-diff');
        var skipped = 0;
        function flush() {
            if (skipped > 0) pre.appendChild(el('span', 'diff-line is-skip', '⋯ ' + skipped + ' satır değişmedi'));
            skipped = 0;
        }
        ops.forEach(function (op, index) {
            if (op.type === 'same' && !near[index]) { skipped++; return; }
            flush();
            pre.appendChild(el('span', 'diff-line is-' + op.type, (op.type === 'add' ? '+ ' : op.type === 'del' ? '- ' : '  ') + op.text));
        });
        flush();
        return { element: pre, added: added, removed: removed };
    }

    // ---- Basit ve güvenli Markdown -----------------------------------------------------------------
    // Başlık, liste, kod bloğu, `kod`, **kalın** ve _eğik_. Her şey createElement + textContent ile oluşturulur.

    function appendInline(parent, text) {
        var pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(_[^_\s][^_]*_)|(\*[^*\s][^*]*\*)/g;
        var last = 0, match;
        while ((match = pattern.exec(text)) !== null) {
            if (match.index > last) parent.appendChild(document.createTextNode(text.slice(last, match.index)));
            var token = match[0], node;
            if (match[1]) node = el('code', null, token.slice(1, -1));
            else if (match[2]) node = el('strong', null, token.slice(2, -2));
            else node = el('em', null, token.slice(1, -1));
            parent.appendChild(node);
            last = match.index + token.length;
        }
        if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
    }

    function renderMarkdown(container, markdown) {
        container.textContent = '';
        var lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
        var paragraph = null, list = null, lastItem = null;

        function closeParagraph() {
            if (!paragraph) return;
            var p = el('p');
            appendInline(p, paragraph.join(' '));
            container.appendChild(p);
            paragraph = null;
        }
        function closeList() { list = null; lastItem = null; }

        for (var i = 0; i < lines.length; i++) {
            var line = lines[i], match;
            if (/^\s*```/.test(line)) {          // kod bloğu (akış sırasında kapanmamış olabilir)
                closeParagraph();
                closeList();
                var code = [];
                for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
                var pre = el('pre');
                pre.appendChild(el('code', null, code.join('\n')));
                container.appendChild(pre);
                continue;
            }
            if (!line.trim()) { closeParagraph(); lastItem = null; continue; }
            if ((match = /^\s*(#{1,6})\s+(.*)$/.exec(line))) {
                closeParagraph();
                closeList();
                var heading = el(match[1].length <= 2 ? 'h3' : 'h4');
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
                    list = el(tag.toLowerCase());
                    container.appendChild(list);
                }
                lastItem = el('li');
                appendInline(lastItem, (bullet || number)[1]);
                list.appendChild(lastItem);
                continue;
            }
            if (lastItem && /^\s+/.test(line)) { appendInline(lastItem, ' ' + line.trim()); continue; }
            closeList();
            (paragraph = paragraph || []).push(line.trim());
        }
        closeParagraph();
    }

    // ==================================================================
    // Başlangıç
    // ==================================================================

    app.addEventListener('oc:workspacechange', loadWorkspace);
    app.addEventListener('oc:workspacedelete', function (e) {
        if (user || !e.detail || !e.detail.terminalKey) return;
        try {
            localStorage.removeItem(GUEST_PREFIX + e.detail.terminalKey);
            localStorage.removeItem('oc_chat_active_' + e.detail.terminalKey);
        } catch (err) { }
    });

    var savedTab = null;
    try { savedTab = localStorage.getItem('oc_pane_tab'); } catch (e) { }
    if (savedTab === 'chat') showTab('chat');
    loadWorkspace();
    loadQuota();
})();
