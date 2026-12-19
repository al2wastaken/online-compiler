<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { api, errorText } from '#lib/api.ts';
  import { googleMessage } from '#lib/google-messages.ts';
  import { refreshSession, session } from '#lib/session.svelte.ts';

  /**
   * Hesap yönetimi: e-posta, Google, şifre değiştirme (e-posta koduyla, /sifremi-unuttum), verilerimi indir, hesabı sil.
   * Şifre isteyen işlemler kullanıcı adı başına hatalı deneme sınırına tabidir.
   */
  interface Account {
    username: string;
    createdAt: string;
    workspaceCount: number;
    hasGoogle: boolean;
    googleEmail: string | null;
    email: string | null;
    emailVerified: boolean;
    googleAvailable: boolean;
  }

  let account = $state<Account | null>(null);
  let success = $state('');
  let error = $state('');
  let busy = $state(false);
  let newEmail = $state('');
  let emailPassword = $state('');
  let googlePassword = $state('');
  let deletePassword = $state('');
  let deleteConfirm = $state(false);
  let started = false;

  const initialGoogle = googleMessage(page.url.searchParams.get('google'));
  if (page.url.searchParams.get('sifre') === '1') {
    success = 'Şifreniz değiştirildi. Hesabınızdaki bütün oturumlar kapatıldı; bu tarayıcıda yeni bir oturum açıldı.';
  } else if (initialGoogle) {
    if (initialGoogle.ok) success = initialGoogle.text;
    else error = initialGoogle.text;
  }

  $effect(() => {
    if (!session.loaded || started) return;
    started = true;
    if (!session.user) void goto('/giris?returnUrl=%2Fhesap', { replaceState: true });
    else void load();
  });

  async function load() {
    try {
      account = await api.get<Account>('/api/account');
    } catch (e) {
      error = errorText(e);
    }
  }

  async function run(action: () => Promise<void>) {
    busy = true;
    error = '';
    success = '';
    try {
      await action();
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
    }
  }

  const changeEmail = (event: SubmitEvent) => {
    event.preventDefault();
    return run(async () => {
      await api.post('/api/account/email', { email: newEmail, password: emailPassword });
      await refreshSession();
      await goto('/eposta-dogrula'); // kod orada gönderilir
    });
  };

  const unlinkGoogle = (event: SubmitEvent) => {
    event.preventDefault();
    return run(async () => {
      await api.post('/api/account/google/unlink', { password: googlePassword });
      googlePassword = '';
      success = 'Google hesabınızın bağlantısı kaldırıldı. Kullanıcı adı ve şifrenizle giriş yapabilirsiniz.';
      await load();
    });
  };

  const deleteAccount = (event: SubmitEvent) => {
    event.preventDefault();
    if (!deleteConfirm) {
      error = 'Silmek için onay kutusunu işaretleyin.';
      return;
    }
    return run(async () => {
      await api.post('/api/account/delete', { password: deletePassword, confirm: true });
      window.location.href = '/';
    });
  };

  const createdText = $derived(
    account ? new Date(account.createdAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '',
  );
</script>

<svelte:head><title>Hesabım · Online Compiler</title></svelte:head>

<div class="account-wrap">
  <h1>Hesabım</h1>
  {#if success}<div class="alert alert-success" role="status">{success}</div>{/if}
  {#if error}<div class="alert alert-danger" role="alert">{error}</div>{/if}

  {#if account}
    <section class="panel account-card">
      <h2>Hesap bilgileri</h2>
      <dl class="account-facts">
        <dt>Kullanıcı adı</dt><dd>{account.username}</dd>
        <dt>E-posta</dt><dd>{account.email ?? '(yok)'}</dd>
        <dt>Kayıt tarihi</dt><dd>{createdText}</dd>
        <dt>Çalışma ortamı</dt><dd>{account.workspaceCount}</dd>
      </dl>
    </section>

    <section class="panel account-card" id="eposta">
      <h2>E-posta adresi</h2>
      <p class="subtitle">
        Adresinizi değiştirirseniz yeni adrese bir doğrulama kodu gönderilir; kodu girene kadar siteyi kullanmak için önce adresi
        doğrulamanız istenir.
      </p>
      <p class="account-status">
        {account.email ? `${account.email} (${account.emailVerified ? 'doğrulandı' : 'doğrulanmadı'})` : 'Kayıtlı bir e-posta adresiniz yok.'}
        {#if !account.emailVerified}<a href="/eposta-dogrula">Şimdi doğrula</a>{/if}
      </p>
      <form onsubmit={changeEmail} novalidate>
        <div class="mb-3">
          <label class="form-label" for="new-email">Yeni e-posta adresi</label>
          <input id="new-email" type="email" class="form-control" maxlength="254" autocomplete="email" bind:value={newEmail} />
        </div>
        <div class="mb-3">
          <label class="form-label" for="email-password">Şifreniz</label>
          <input id="email-password" type="password" class="form-control" maxlength="128" autocomplete="current-password" bind:value={emailPassword} />
        </div>
        <button type="submit" class="btn btn-primary" disabled={busy || !newEmail || !emailPassword}>Adresi değiştir</button>
      </form>
    </section>

    {#if account.googleAvailable}
      <section class="panel account-card" id="google">
        <h2>Google hesabı</h2>
        <p class="subtitle">
          Bağlı Google hesabınızla giriş sayfasındaki <strong>Google ile devam et</strong> düğmesinden giriş yapabilirsiniz. Kullanıcı adı ve
          şifrenizle giriş de çalışmaya devam eder.
        </p>
        <p class="account-status">
          {account.hasGoogle ? `Bağlı Google hesabı: ${account.googleEmail ?? '(e-posta bilinmiyor)'}` : 'Bağlı bir Google hesabı yok.'}
        </p>
        {#if account.hasGoogle}
          <form onsubmit={unlinkGoogle} novalidate>
            <div class="mb-3">
              <label class="form-label" for="google-password">Şifreniz</label>
              <input id="google-password" type="password" class="form-control" maxlength="128" autocomplete="current-password" bind:value={googlePassword} />
            </div>
            <button type="submit" class="btn btn-ghost" disabled={busy || !googlePassword}>Google bağlantısını kaldır</button>
          </form>
        {:else if session.google}
          <a class="btn btn-primary" href="/api/auth/google/start?mode=link" data-sveltekit-reload>Google hesabını bağla</a>
        {/if}
      </section>
    {/if}

    <section class="panel account-card" id="sifre">
      <h2>Şifre değiştir</h2>
      <p class="subtitle">
        Şifrenizi değiştirmek için doğrulanmış e-posta adresinize 6 haneli bir kod gönderilir. Şifre değişince hesabınızdaki
        <strong>bütün oturumlar</strong> kapatılır; diğer cihazlarda yeniden giriş yapmanız gerekir.
      </p>
      <a class="btn btn-primary" href="/sifremi-unuttum">Şifre değiştir</a>
    </section>

    <section class="panel account-card">
      <h2>Verilerim</h2>
      <p class="subtitle">
        Hesabınızla ilgili sakladığımız her şeyin (kullanıcı adı, e-posta adresi, çalışma ortamları ve dosyaları, yapay zekâ kullanım
        kayıtları) bir kopyasını JSON dosyası olarak indirin. Ayrıntılar: <a href="/gizlilik">Gizlilik ve Aydınlatma Metni</a>.
      </p>
      <a class="btn btn-ghost" href="/api/account/export" download data-sveltekit-reload>Verilerimi indir</a>
    </section>

    <section class="panel account-card account-danger">
      <h2>Hesabı sil</h2>
      <p class="subtitle">
        Hesabınız, tüm çalışma ortamlarınız ve dosyalarınız, oturumlarınız ve yapay zekâ kullanım kayıtlarınız <strong>kalıcı olarak</strong>
        silinir. Bu işlem geri alınamaz.
      </p>
      <form onsubmit={deleteAccount} novalidate>
        <div class="mb-3">
          <label class="form-label" for="delete-password">Şifreniz</label>
          <input id="delete-password" type="password" class="form-control" maxlength="128" autocomplete="current-password" bind:value={deletePassword} />
        </div>
        <div class="form-check mb-3">
          <input id="delete-confirm" type="checkbox" bind:checked={deleteConfirm} />
          <label class="form-check-label" for="delete-confirm">Hesabımın ve tüm verilerimin kalıcı olarak silineceğini anlıyorum.</label>
        </div>
        <button type="submit" class="btn btn-danger" disabled={busy || !deletePassword}>Hesabımı kalıcı olarak sil</button>
      </form>
    </section>
  {/if}
</div>
