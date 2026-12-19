<script lang="ts">
  import { goto } from '$app/navigation';
  import { api, errorText } from '#lib/api.ts';
  import GoogleButton from '#lib/components/GoogleButton.svelte';
  import Turnstile from '#lib/components/Turnstile.svelte';
  import { refreshSession, session } from '#lib/session.svelte.ts';

  const USERNAME = /^[A-Za-z0-9_.-]{3,30}$/;
  const EMAIL = /^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$/;

  let username = $state('');
  let email = $state('');
  let password = $state('');
  let confirm = $state('');
  let turnstileToken = $state('');
  let turnstile: Turnstile | undefined = $state();
  let error = $state('');
  let busy = $state(false);

  $effect(() => {
    if (session.loaded && session.user) void goto('/', { replaceState: true });
  });

  function validate(): string | null {
    if (!USERNAME.test(username.trim())) return 'Kullanıcı adı 3-30 karakter olmalı; yalnızca harf, rakam, . _ - kullanılabilir.';
    if (!EMAIL.test(email)) return 'Geçerli bir e-posta adresi girin (ör. ad@ornek.com).';
    if (password.length < 8 || password.length > 128) return 'Şifre 8-128 karakter olmalı.';
    if (password !== confirm) return 'Şifreler eşleşmiyor.';
    if (session.turnstileSiteKey && !turnstileToken) return 'Lütfen "robot değilim" doğrulamasını tamamlayın.';
    return null;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    error = validate() ?? '';
    if (error) return;
    busy = true;
    try {
      await api.post('/api/auth/register', { username: username.trim(), email, password, turnstileToken });
      await refreshSession();
      await goto('/eposta-dogrula?yeni=1');
    } catch (e) {
      error = errorText(e);
      turnstile?.reset();
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Hesap oluştur · Online Compiler</title></svelte:head>

<div class="auth-wrap">
  <div class="panel auth-card">
    <h1>Yeni hesap</h1>
    <p class="subtitle">Hesap açtığınızda çalışma ortamlarınız buluta kaydedilir. Bu tarayıcıda oluşturduklarınız da hesabınıza aktarılır.</p>
    {#if error}<div class="alert alert-danger" role="alert">{error}</div>{/if}
    <GoogleButton />
    <form onsubmit={submit} novalidate>
      <div class="mb-3">
        <label class="form-label" for="username">Kullanıcı adı</label>
        <input id="username" class="form-control" maxlength="30" autocomplete="username" bind:value={username} />
        <div class="form-text">3-30 karakter: harf, rakam, nokta, alt çizgi, tire.</div>
      </div>
      <div class="mb-3">
        <label class="form-label" for="email">E-posta adresi</label>
        <input id="email" type="email" class="form-control" maxlength="254" autocomplete="email" bind:value={email} />
        <div class="form-text">Adresinize 6 haneli bir doğrulama kodu göndereceğiz.</div>
      </div>
      <div class="mb-3">
        <label class="form-label" for="password">Şifre</label>
        <input id="password" type="password" class="form-control" maxlength="128" autocomplete="new-password" bind:value={password} />
        <div class="form-text">En az 8 karakter.</div>
      </div>
      <div class="mb-3">
        <label class="form-label" for="confirm">Şifre (tekrar)</label>
        <input id="confirm" type="password" class="form-control" maxlength="128" autocomplete="new-password" bind:value={confirm} />
      </div>
      <Turnstile bind:this={turnstile} bind:token={turnstileToken} />
      <p class="form-text mb-3">
        Hesap oluşturarak <a href="/kosullar">Kullanım Koşulları</a>'nı kabul etmiş ve
        <a href="/gizlilik">Gizlilik ve Aydınlatma Metni</a>'ni okumuş olursunuz.
      </p>
      <button type="submit" class="btn btn-primary w-100" disabled={busy}>Hesap oluştur</button>
    </form>
    <p class="auth-footer">Zaten hesabınız var mı? <a href="/giris">Giriş yapın</a></p>
  </div>
</div>
