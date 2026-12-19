<script lang="ts">
  // Misafirin AI deneme bütçesi bittiğinde veya %10'un altına düştüğünde gösterilen kart / uyarı.
  // Tüm metinler düz metindir ({@html} kullanılmaz).
  import { page } from '$app/state';
  import { enterItem } from '../motion.ts';
  import type { Quota } from './chat.svelte.ts';

  interface Props {
    quota: Quota;
  }
  let { quota }: Props = $props();

  const exhausted = $derived(!!quota.message || quota.code === 'guest_budget');
  const budgetLeft = $derived(Math.max(0, 100 - quota.percentUsed));
  const showLow = $derived(!exhausted && budgetLeft <= 10);
  const ratio = $derived(
    quota.guestBudget && quota.userBudget && quota.userBudget > quota.guestBudget
      ? Math.round(quota.userBudget / quota.guestBudget)
      : null,
  );
  const returnQuery = $derived.by(() => {
    const path = page.url.pathname + page.url.search;
    return path && path !== '/' ? `?returnUrl=${encodeURIComponent(path)}` : '';
  });
</script>

{#if !quota.loggedIn && exhausted}
  <div class="guest-budget-card" role="status" use:enterItem={{ y: 6, scale: 0.985 }}>
    <div class="guest-budget-title">Deneme bütçesi bitti</div>
    <p class="guest-budget-text">
      {#if quota.resetText}Yaklaşık {quota.resetText} sonra yer açılmaya başlar.{/if}
      Ücretsiz bir hesap açarsanız çok daha yüksek bir yapay zekâ bütçesi alırsınız{#if ratio && ratio >= 2} (≈ {ratio} kat){/if}.
    </p>
    <p class="guest-budget-text">
      Bu tarayıcıda yazdığınız kodlar (çalışma ortamları) ve sohbetleriniz giriş yaptığınız hesaba otomatik aktarılır.
    </p>
    <p class="guest-budget-note">
      Hiç değiştirilmemiş başlangıç çalışma ortamı ve çalışma ortamı sınırını aşanlar aktarılmaz.
    </p>
    <div class="guest-budget-actions">
      <a class="btn btn-sm btn-primary" href="/giris{returnQuery}">Giriş yap</a>
      <a class="btn btn-sm btn-ghost" href="/kayit{returnQuery}">Ücretsiz kayıt ol</a>
    </div>
  </div>
{:else if !quota.loggedIn && showLow}
  <div class="guest-budget-banner" role="status" use:enterItem={{ y: 4 }}>
    <span>
      Deneme bütçeniz azalıyor (%{budgetLeft}). Ücretsiz hesapla{#if ratio && ratio >= 2} ≈ {ratio} kat{/if} daha yüksek bütçe
      alabilir, kodlarınızı ve sohbetlerinizi hesabınıza aktarabilirsiniz.
    </span>
    <span class="guest-budget-banner-links">
      <a href="/giris{returnQuery}">Giriş yap</a>
      <a href="/kayit{returnQuery}">Kayıt ol</a>
    </span>
  </div>
{/if}
