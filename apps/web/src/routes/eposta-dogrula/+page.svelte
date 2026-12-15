<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { api, errorText } from '#lib/api.ts';
  import { refreshSession, session } from '#lib/session.svelte.ts';

  /**
   * E-posta adresi belirleme ve doğrulama. Adresi doğrulanmamış kullanıcılar buraya yönlendirilir.
   *  - Adres yoksa: adres istenir, kaydedilince kod gönderilir.
   *  - Adres var, doğrulanmamış: geçerli bekleyen kod yoksa sayfa açılınca kod gönderilir; kod girilir.
   *    "Farklı bir adres" formu da gösterilir (doğrulanmış adres yalnızca Hesabım'dan, şifreyle değiştirilir).
   *  - Doğrulandıysa: bilgi verilir. Kayıttan gelindiyse (?yeni=1) doğrudan editöre gidilir.
   */
  interface Status {
    email: string | null;
    verified: boolean;
    googleEmail: string | null;
    codeMinutes: number;
    pendingCode: { sentAt: string; attemptsLeft: number } | null;
    devLogOnly: boolean;
  }

  let status = $state<Status | null>(null);
  let code = $state('');
  let newEmail = $state('');
  let success = $state('');
  let error = $state('');
  let busy = $state(false);
  let started = false;

  const isNew = page.url.searchParams.get('yeni') === '1';

  const codeIntro = $derived.by(() => {
    if (!status?.email) return '';
    if (!status.pendingCode) return `Adresiniz: ${status.email}. Geçerli bir kod yok; "Yeni kod gönder" ile kod isteyin.`;
    const until = new Date(new Date(status.pendingCode.sentAt).getTime() + status.codeMinutes * 60_000);
    const time = until.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    return `${status.email} adresine gönderilen 6 haneli kodu girin (kod ${status.codeMinutes} dakika geçerlidir; saat ${time}'e kadar).`;
  });

  $effect(() => {
    if (!session.loaded || started) return;
    started = true;
    if (!session.user) {
      void goto('/giris?returnUrl=%2Feposta-dogrula', { replaceState: true });
      return;
    }
    void load(true);
  });

  async function load(autoSend: boolean) {
    try {
      status = await api.get<Status>('/api/email/status');
      if (!status.email && status.googleEmail) newEmail = status.googleEmail; // bağlı Google hesabının adresini öner
      if (status.verified && isNew) await goto('/', { replaceState: true });
      else if (autoSend && status.email && !status.verified && !status.pendingCode) await send();
    } catch (e) {
      error = errorText(e);
    }
  }

  async function send() {
    busy = true;
    error = '';
    try {
      await api.post('/api/email/send');
      success = `Doğrulama kodu ${status?.email} adresine gönderildi.`;
      status = await api.get<Status>('/api/email/status');
    } catch (e) {
      error = errorText(e);
      success = '';
    } finally {
      busy = false;
    }
  }

  async function verify(event: SubmitEvent) {
    event.preventDefault();
    if (!code.trim()) {
      error = 'Kodu girin.';
      return;
    }
    busy = true;
    error = '';
    try {
      await api.post('/api/email/verify', { code });
      await refreshSession();
      if (isNew) {
        await goto('/');
        return;
      }
      success = 'E-posta adresiniz doğrulandı.';
      code = '';
      await load(false);
    } catch (e) {
      error = errorText(e);
      success = '';
      status = await api.get<Status>('/api/email/status').catch(() => status);
    } finally {
      busy = false;
    }
  }

  async function saveEmail(event: SubmitEvent) {
    event.preventDefault();
    if (!newEmail.trim()) {
      error = 'E-posta adresi gerekli.';
      return;
    }
    busy = true;
    error = '';
    try {
      const result = await api.post<{ ok: true; sendError: string | null }>('/api/email/address', { email: newEmail });
      newEmail = '';
      status = await api.get<Status>('/api/email/status');
      if (result.sendError) {
        error = result.sendError;
        success = '';
      } else success = `Doğrulama kodu ${status.email} adresine gönderildi.`;
    } catch (e) {
      error = errorText(e);
      success = '';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>E-posta doğrulama · Online Compiler</title></svelte:head>

<div class="auth-wrap">
  <div class="panel auth-card">
    <h1>E-posta doğrulama</h1>
    {#if success}<div class="alert alert-success" role="status">{success}</div>{/if}
    {#if error}<div class="alert alert-danger" role="alert">{error}</div>{/if}
    {#if status && status.devLogOnly && !status.verified}
      <!-- Yalnızca geliştirmede ve SMTP ayarlı değilken -->
      <div class="alert alert-warning">SMTP ayarlı değil (geliştirme ortamı): e-posta gönderilmez, doğrulama kodları sunucu günlüğüne yazılır.</div>
    {/if}

    {#if status}
      {#if status.verified}
        <p class="subtitle">E-posta adresiniz (<strong>{status.email}</strong>) doğrulandı.</p>
        <a class="btn btn-primary w-100" href="/">Editöre git</a>
      {:else}
        {#if status.email}
          <p class="subtitle">Devam etmek için e-posta adresinizi doğrulamanız gerekiyor. {codeIntro}</p>
          <form onsubmit={verify} novalidate>
            <div class="mb-3">
              <label class="form-label" for="code">Doğrulama kodu</label>
              <input id="code" class="form-control" maxlength="12" autocomplete="one-time-code" inputmode="numeric" placeholder="6 haneli kod" bind:value={code} />
            </div>
            <button type="submit" class="btn btn-primary w-100 mb-2" disabled={busy}>Doğrula</button>
          </form>
          <button type="button" class="btn btn-ghost w-100" disabled={busy} onclick={send}>Yeni kod gönder</button>
          <p class="form-text mt-3">Kod gelmediyse istenmeyen (spam) klasörünü kontrol edin. Adres yanlışsa aşağıdan değiştirebilirsiniz.</p>
        {/if}

        <p class={status.email ? 'mt-3 mb-0' : 'subtitle'}>
          {status.email
            ? 'Farklı bir adres kullanmak için:'
            : 'Hesabınızda kayıtlı bir e-posta adresi yok. Devam etmek için adresinizi girin; adrese 6 haneli bir doğrulama kodu göndereceğiz.'}
        </p>
        <form class="mt-3" onsubmit={saveEmail} novalidate>
          <div class="mb-3">
            <label class="form-label" for="email">E-posta adresi</label>
            <input id="email" type="email" class="form-control" maxlength="254" autocomplete="email" bind:value={newEmail} />
          </div>
          <button type="submit" class="btn btn-primary w-100" disabled={busy}>Kaydet ve kod gönder</button>
        </form>
      {/if}
    {/if}

    <p class="auth-footer">
      E-posta adresiniz hesabınızı doğrulamak için kullanılır; reklam veya bülten gönderilmez (<a href="/gizlilik">Gizlilik</a>).
      Hesabınızı silmek veya verilerinizi indirmek için <a href="/hesap">Hesabım</a>.
    </p>
  </div>
</div>
