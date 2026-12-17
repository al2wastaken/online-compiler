<script lang="ts">
  import { goto } from '$app/navigation';
  import { api, errorText } from '#lib/api.ts';
  import Turnstile from '#lib/components/Turnstile.svelte';
  import { refreshSession } from '#lib/session.svelte.ts';

  /**
   * Google ile ilk kez gelen (henüz bağlı hesabı olmayan) kullanıcı: kullanıcı adı ve şifre seçer, hesap bu Google
   * hesabına bağlı olarak açılır. Doğrulanmış Google kimliği sunucuda şifreli, kısa ömürlü bir çerezde bekler.
   */
  let googleEmail = $state('');
  let username = $state('');
  let password = $state('');
  let confirm = $state('');
  let turnstileToken = $state('');
  let turnstile: Turnstile | undefined = $state();
  let error = $state('');
  let busy = $state(false);
  let ready = $state(false);

  $effect(() => {
    api
      .get<{ email: string | null; suggestedUsername: string }>('/api/auth/google/pending')
      .then((pending) => {
        googleEmail = pending.email ?? '';
        username = pending.suggestedUsername;
        ready = true;
      })
      .catch(() => goto('/giris?google=sure', { replaceState: true })); // doğrudan gelindi ya da 15 dakika geçti
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username.trim())) {
      error = 'Kullanıcı adı 3-30 karakter olmalı; yalnızca harf, rakam, . _ - kullanılabilir.';
      return;
    }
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
      await api.post('/api/auth/google/register', { username: username.trim(), password, turnstileToken });
      await refreshSession();
      await goto('/'); // Google adresi zaten doğrulanmış: doğrudan editöre
    } catch (e) {
      error = errorText(e);
      turnstile?.reset();
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Google ile hesap oluştur · Online Compiler</title></svelte:head>

<div class="auth-wrap">
  <div class="panel auth-card">
    <h1>Hesabınızı oluşturun</h1>
    {#if ready}
      <p class="subtitle">
        Google hesabınız (<strong>{googleEmail}</strong>) doğrulandı; bu adres hesabınızın doğrulanmış e-posta adresi olarak kaydedilir.
        Bu sitede kullanacağınız kullanıcı adını ve bir şifre seçin; sonraki girişlerde ikisinden birini (Google veya kullanıcı adı +
        şifre) kullanabilirsiniz.
      </p>
      {#if error}<div class="alert alert-danger" role="alert">{error}</div>{/if}
      <form onsubmit={submit} novalidate>
        <div class="mb-3">
          <label class="form-label" for="username">Kullanıcı adı</label>
          <input id="username" class="form-control" maxlength="30" autocomplete="username" bind:value={username} />
          <div class="form-text">3-30 karakter: harf, rakam, nokta, alt çizgi, tire.</div>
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
          Hesap oluşturarak <a href="/kosullar">Kullanım Koşulları</a>'nı kabul etmiş ve <a href="/gizlilik">Gizlilik ve Aydınlatma Metni</a>'ni
          okumuş olursunuz.
        </p>
        <button type="submit" class="btn btn-primary w-100" disabled={busy}>Hesap oluştur</button>
      </form>
    {/if}
    <p class="auth-footer">
      Zaten bir hesabınız var mı? Önce <a href="/giris">kullanıcı adı ve şifrenizle giriş yapın</a>, sonra Google hesabınızı
      <strong>Hesabım</strong> sayfasından bağlayın.
    </p>
  </div>
</div>
