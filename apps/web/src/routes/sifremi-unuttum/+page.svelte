<script lang="ts">
  import { goto } from '$app/navigation';
  import { api, errorText } from '#lib/api.ts';
  import Turnstile from '#lib/components/Turnstile.svelte';
  import { refreshSession, session } from '#lib/session.svelte.ts';

  /**
   * E-posta koduyla şifre sıfırlama ("Şifremi unuttum") ve şifre değiştirme (Hesabım → "Şifre değiştir").
   * Üç adım: kod iste → kodu doğrula → yeni şifre. Giriş yapılmışsa adres sunucuda hesaptan okunur. Şifre değişince
   * hesabın bütün oturumları kapanır, bu tarayıcıda yeni oturum açılır.
   */
  type Step = 'request' | 'code' | 'password';
  let step: Step = $state('request');
  let email = $state('');
  let accountEmail = $state(''); // giriş yapılmışsa sunucunun bildirdiği adres
  let code = $state('');
  let token = '';
  let password = $state('');
  let confirm = $state('');
  let turnstileToken = $state('');
  let turnstile: Turnstile | undefined = $state();
  let info = $state('');
  let error = $state('');
  let devLog = $state(false);
  let busy = $state(false);

  const loggedIn = $derived(!!session.user);
  const shownEmail = $derived(loggedIn ? accountEmail : email);

  async function sendCode() {
    if (!loggedIn) {
      if (!/^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$/.test(email)) {
        error = 'Geçerli bir e-posta adresi girin (ör. ad@ornek.com).';
        return;
      }
      if (session.turnstileSiteKey && !turnstileToken) {
        error = 'Lütfen "robot değilim" doğrulamasını tamamlayın.';
        return;
      }
    }
    busy = true;
    error = '';
    try {
      const result = await api.post<{ ok: true; loggedOnly: boolean; email?: string }>('/api/password/request', {
        email: loggedIn ? undefined : email,
        turnstileToken,
      });
      if (result.email) accountEmail = result.email;
      devLog = result.loggedOnly;
      info = '';
      code = '';
      step = 'code';
    } catch (e) {
      error = errorText(e);
      turnstile?.reset();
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
      ({ token } = await api.post<{ token: string }>('/api/password/verify', { email: loggedIn ? undefined : email, code }));
      step = 'password';
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
    }
  }

  /** "Yeni kod iste": giriş yapılmışsa doğrudan gönderilir; değilse ilk adıma dönülür (robot doğrulaması yeniden). */
  async function resend() {
    if (loggedIn) return sendCode();
    step = 'request';
    error = '';
    turnstile?.reset();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (password.length < 8 || password.length > 128) {
      error = 'Şifre 8-128 karakter olmalı.';
      return;
    }
    if (password !== confirm) {
      error = 'Şifreler eşleşmiyor.';
      return;
    }
    busy = true;
    error = '';
    try {
      await api.post('/api/password/reset', { email: loggedIn ? undefined : email, token, password });
      await refreshSession();
      await goto('/hesap?sifre=1');
    } catch (e) {
      error = errorText(e);
      step = 'request'; // jeton geçersiz veya süresi dolmuş: baştan başla
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{loggedIn ? 'Şifre değiştir' : 'Şifremi unuttum'} · Online Compiler</title></svelte:head>

<div class="auth-wrap">
  <div class="panel auth-card">
    <h1>{loggedIn ? 'Şifre değiştir' : 'Şifremi unuttum'}</h1>
    {#if info}<div class="alert alert-success" role="status">{info}</div>{/if}
    {#if error}<div class="alert alert-danger" role="alert">{error}</div>{/if}
    {#if devLog}<div class="alert alert-warning">SMTP ayarlı değil (geliştirme ortamı): e-posta gönderilmez, kod sunucu günlüğüne yazılır.</div>{/if}

    {#if step === 'request'}
      {#if loggedIn}
        <p class="subtitle">
          Güvenliğiniz için şifre değiştirmeden önce e-posta adresinizi doğrulamanız gerekiyor. Hesabınızın doğrulanmış adresine
          6 haneli bir kod göndereceğiz.
        </p>
        <button type="button" class="btn btn-primary w-100" disabled={busy} onclick={sendCode}>Kod gönder</button>
      {:else}
        <p class="subtitle">Hesabınızın doğrulanmış e-posta adresini girin; şifrenizi yenilemek için 6 haneli bir kod gönderelim.</p>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            void sendCode();
          }}
          novalidate
        >
          <div class="mb-3">
            <label class="form-label" for="email">E-posta adresi</label>
            <input id="email" type="email" class="form-control" maxlength="254" autocomplete="email" bind:value={email} />
          </div>
          <Turnstile bind:this={turnstile} bind:token={turnstileToken} />
          <button type="submit" class="btn btn-primary w-100" disabled={busy}>Kod gönder</button>
        </form>
      {/if}
    {:else if step === 'code'}
      <p class="subtitle">
        {loggedIn
          ? `${shownEmail} adresine gönderdiğimiz 6 haneli kodu girin.`
          : `${shownEmail} adresi doğrulanmış bir hesaba aitse 6 haneli bir kod gönderdik. Kodu girin.`}
      </p>
      <form onsubmit={verify} novalidate>
        <div class="mb-3">
          <label class="form-label" for="code">Doğrulama kodu</label>
          <input id="code" class="form-control" maxlength="12" autocomplete="one-time-code" inputmode="numeric" placeholder="6 haneli kod" bind:value={code} />
        </div>
        <button type="submit" class="btn btn-primary w-100 mb-2" disabled={busy}>Doğrula</button>
      </form>
      <button type="button" class="btn btn-ghost w-100" disabled={busy} onclick={resend}>Yeni kod iste</button>
      <p class="form-text mt-3">Kod gelmediyse istenmeyen (spam) klasörünü kontrol edin. Kod 15 dakika geçerlidir.</p>
    {:else}
      <p class="subtitle">
        E-posta adresiniz doğrulandı. Yeni şifrenizi belirleyin; kaydedince hesabınızdaki <strong>bütün oturumlar kapatılır</strong>
        (diğer cihazlarda yeniden giriş gerekir).
      </p>
      <form onsubmit={save} novalidate>
        <div class="mb-3">
          <label class="form-label" for="password">Yeni şifre</label>
          <input id="password" type="password" class="form-control" maxlength="128" autocomplete="new-password" bind:value={password} />
        </div>
        <div class="mb-3">
          <label class="form-label" for="confirm">Yeni şifre (tekrar)</label>
          <input id="confirm" type="password" class="form-control" maxlength="128" autocomplete="new-password" bind:value={confirm} />
        </div>
        <button type="submit" class="btn btn-primary w-100" disabled={busy}>Şifreyi kaydet</button>
      </form>
    {/if}

    <p class="auth-footer">
      {#if loggedIn}
        <a href="/hesap">Hesabım'a dön</a>
      {:else}
        Şifre yalnızca hesabın <strong>doğrulanmış</strong> e-posta adresiyle sıfırlanabilir. <a href="/giris">Girişe dön</a>
      {/if}
    </p>
  </div>
</div>
