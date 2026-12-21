<script lang="ts">
  import '#lib/styles/base.css';
  import '#lib/styles/site.css';
  import '#lib/styles/syntax.css';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { setUnverifiedHandler } from '#lib/api.ts';
  import ThemeMenu from '#lib/components/ThemeMenu.svelte';
  import { navTools } from '#lib/ide/nav-tools.svelte.ts';
  import { openIde, openWelcome, welcome } from '#lib/ide/welcome.svelte.ts';
  import { logout, refreshSession, session } from '#lib/session.svelte.ts';
  import { LANGUAGE_PAGES } from '#lib/seo/languages.ts';
  import { loadAccountTheme, syncThemeColor } from '#lib/theme.svelte.ts';
  import { startLaunchHandling } from '#lib/pwa.ts';

  let { children } = $props();

  // E-postası doğrulanmamış kullanıcı korumalı bir uç noktaya gelirse doğrulama sayfasına (eski Global.asax yönlendirmesi)
  setUnverifiedHandler(() => {
    if (page.url.pathname !== '/eposta-dogrula') void goto('/eposta-dogrula');
  });

  $effect(() => {
    void refreshSession().then(loadAccountTheme);
    // Stil dosyaları artık yüklü: başlık çubuğu rengi temaya eşitlenir. Kurulmuş uygulamada "Birlikte aç" ile
    // gelen dosyalar dinlenmeye başlar.
    syncThemeColor();
    startLaunchHandling();
  });

  const isEditor = $derived(page.url.pathname === '/');
  const loginHref = $derived(
    page.url.pathname === '/' || page.url.pathname.startsWith('/giris')
      ? '/giris'
      : `/giris?returnUrl=${encodeURIComponent(page.url.pathname)}`,
  );

  async function signOut() {
    await logout();
    // Misafir workspace'leri tarayıcıda; sayfayı yenileyerek editör misafir durumuyla açılsın
    window.location.href = '/';
  }
</script>

<nav class="app-nav">
  <div class="container-fluid nav-row">
    <!-- Logo: favicon.svg ile aynı çizim; zemin rengi temaya göre --action değişkeninden gelir -->
    <a
      class="brand"
      href="/"
      onclick={(e) => {
        if (isEditor) {
          e.preventDefault();
          openWelcome();
        }
      }}
    >
      <svg class="brand-logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect width="32" height="32" rx="7" />
        <polyline points="8.5,10 14.5,16 8.5,22" />
        <line x1="17.5" y1="22" x2="24" y2="22" />
      </svg>
      <span>Online Compiler</span>
    </a>
    <a
      class="nav-link"
      class:active={isEditor && welcome.open}
      href="/"
      onclick={(e) => {
        if (isEditor) {
          e.preventDefault();
          openWelcome();
        }
      }}>Ana sayfa</a
    >
    <a
      class="nav-link"
      class:active={isEditor && !welcome.open}
      href="/"
      onclick={(e) => {
        if (isEditor) {
          e.preventDefault();
          openIde();
        }
      }}>Editör</a
    >
    {#if isEditor && !welcome.open && navTools.snippet}
      <div class="nav-tools" role="toolbar" aria-label="Editör araçları">{@render navTools.snippet()}</div>
    {:else}
      <span class="nav-spacer"></span>
    {/if}
    <div class="nav-actions">
      <ThemeMenu />
      {#if session.loaded}
        {#if session.user}
          <a class="nav-user" href="/hesap" title="Hesabım: şifre, e-posta, verilerim">{session.user.username}</a>
          <button type="button" class="btn btn-sm btn-ghost" onclick={signOut}>Çıkış yap</button>
        {:else}
          <a class="nav-text-link" href={loginHref}>Giriş yap</a>
          <a class="btn btn-sm btn-ghost" href="/kayit">Hesap oluştur</a>
        {/if}
      {/if}
    </div>
  </div>
</nav>

<!-- Editör sayfasında (/) kaydırma menünün altındaki bu alanda olur: menü, kaydırma çubuğu yüzünden daralıp kaymaz -->
<div class="page-scroll" class:is-app={isEditor}>
  <main class="body-content">
    {@render children()}
  </main>

  <footer class="app-footer">
    <span>&copy; {new Date().getFullYear()} Online Compiler</span>
    <nav class="footer-langs" aria-label="Diller">
      {#each LANGUAGE_PAGES as lang, i (lang.slug)}{#if i > 0}{' · '}{/if}<a href="/{lang.slug}">{lang.label}</a>{/each}
    </nav>
    <span><a href="/proje-sahibinin-mesaji">Proje sahibinin mesajı</a> · <a href="/gizlilik">Gizlilik ve Aydınlatma Metni</a> · <a href="/kosullar">Kullanım Koşulları</a></span>
  </footer>
</div>

<style>
  .nav-row {
    display: flex;
    align-items: center;
    gap: 8px 16px;
    flex-wrap: wrap;
  }
  .brand {
    margin-right: 16px;
  }
  .nav-spacer {
    flex: 1 1 auto;
  }
  .nav-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
