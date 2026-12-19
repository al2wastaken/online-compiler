<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { api, errorText } from '#lib/api.ts';
  import GoogleButton from '#lib/components/GoogleButton.svelte';
  import { googleMessage } from '#lib/google-messages.ts';
  import { refreshSession, safeReturnUrl, session } from '#lib/session.svelte.ts';
  import { loadAccountTheme } from '#lib/theme.svelte.ts';

  let username = $state('');
  let password = $state('');
  let error = $state(googleMessage(page.url.searchParams.get('google'))?.text ?? '');
  let busy = $state(false);

  const returnUrl = $derived(safeReturnUrl(page.url.searchParams.get('returnUrl')) ?? '/');

  // Zaten giriş yapılmışsa
  $effect(() => {
    if (session.loaded && session.user) void goto(returnUrl, { replaceState: true });
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!username.trim() || !password) {
      error = 'Kullanıcı adı ve şifre gerekli.';
      return;
    }
    busy = true;
    error = '';
    try {
      await api.post('/api/auth/login', { username, password });
      await refreshSession();
      await loadAccountTheme();
      await goto(session.user?.emailVerified === false ? '/eposta-dogrula' : returnUrl);
    } catch (e) {
      error = errorText(e);
      password = '';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Giriş · Online Compiler</title></svelte:head>

<div class="auth-wrap">
  <div class="panel auth-card">
    <h1>Hesabınıza giriş</h1>
    <p class="subtitle">Giriş yaptığınızda çalışma ortamlarınız buluta kaydedilir ve sonraki girişlerinizde otomatik yüklenir.</p>
    {#if error}<div class="alert alert-danger" role="alert">{error}</div>{/if}
    <GoogleButton />
    <form onsubmit={submit} novalidate>
      <div class="mb-3">
        <label class="form-label" for="username">Kullanıcı adı</label>
        <input id="username" class="form-control" maxlength="30" autocomplete="username" bind:value={username} />
      </div>
      <div class="mb-3">
        <label class="form-label" for="password">Şifre</label>
        <input id="password" type="password" class="form-control" maxlength="128" autocomplete="current-password" bind:value={password} />
      </div>
      <button type="submit" class="btn btn-primary w-100" disabled={busy}>Giriş yap</button>
    </form>
    <p class="auth-footer">
      Hesabınız yok mu? <a href="/kayit">Hesap oluşturun</a><br />
      <a href="/sifremi-unuttum">Şifremi unuttum</a>
    </p>
  </div>
</div>
