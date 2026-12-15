<script lang="ts" module>
  interface TurnstileApi {
    render(element: HTMLElement, options: Record<string, unknown>): string;
    reset(id: string): void;
    remove(id: string): void;
  }
  declare global {
    interface Window {
      turnstile?: TurnstileApi;
    }
  }

  let loading: Promise<void> | null = null;
  function loadScript(): Promise<void> {
    loading ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        loading = null;
        reject(new Error('Turnstile yüklenemedi'));
      };
      document.head.appendChild(script);
    });
    return loading;
  }
</script>

<script lang="ts">
  import { session } from '#lib/session.svelte.ts';

  /**
   * Cloudflare Turnstile ("robot değilim"). Sunucuda site anahtarı yoksa hiçbir şey çizilmez ve token boş kalır.
   * Gönderimden sonra reset() çağrılmalı (her token bir kez kullanılabilir).
   */
  let { token = $bindable('') }: { token?: string } = $props();

  let element: HTMLDivElement | undefined = $state();
  let widgetId: string | null = null;
  let failed = $state(false);

  $effect(() => {
    const siteKey = session.turnstileSiteKey;
    if (!siteKey || !element) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !element || !window.turnstile) return;
        widgetId = window.turnstile.render(element, {
          sitekey: siteKey,
          language: 'tr',
          theme: 'auto',
          callback: (value: string) => (token = value),
          'expired-callback': () => (token = ''),
          'error-callback': () => (token = ''),
        });
      })
      .catch(() => (failed = true));
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
      widgetId = null;
    };
  });

  export function reset(): void {
    token = '';
    if (widgetId && window.turnstile) window.turnstile.reset(widgetId);
  }
</script>

{#if session.turnstileSiteKey}
  <div class="cf-turnstile mb-3" bind:this={element}></div>
  {#if failed}
    <div class="alert alert-warning">Doğrulama penceresi yüklenemedi. Sayfayı yenileyip tekrar deneyin.</div>
  {/if}
{/if}
