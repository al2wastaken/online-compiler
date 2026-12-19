<script lang="ts">
  // Sponsor kartı (karşılama ekranı ve dil sayfaları). Sunucuda da çizilir (dil sayfaları prerender): window yok.
  // Yazının sınıfı "supporter-text": "sponsor-text" adını reklam engelleyicilerin genel listeleri gizliyor.
  // Hostlayıcı logosunun yazısı beyaz olduğu için logo her temada koyu bir zeminin üstünde durur.
  let { compact = false }: { compact?: boolean } = $props();
</script>

<aside class="sponsor-card" class:is-compact={compact} aria-label="Sponsor">
  <a class="sponsor-logo" href="https://hostlayici.com" target="_blank" rel="noopener" title="Hostlayıcı">
    <img src="/sponsors/hostlayici.svg" alt="Hostlayıcı" width="4096" height="907" loading="lazy" decoding="async" />
  </a>
  <div class="supporter-text">
    <span class="sponsor-kicker">Sponsor</span>
    <p>
      Online Compiler, <a href="https://hostlayici.com" target="_blank" rel="noopener">Hostlayıcı</a>'nın
      sponsorluğuyla yayında. Sanal sunucu, GPU sunucu ve web hosting ihtiyaçlarınız için Hostlayıcı'ya göz atın.
    </p>
  </div>
</aside>

<style>
  .sponsor-card {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: var(--r-lg, 12px);
    background: var(--surface);
  }
  .sponsor-logo {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    padding: 8px 12px;
    border-radius: var(--r-md, 8px);
    background: #0d1117;
    transition: transform var(--m-out, 0.15s) var(--m-ease, ease);
  }
  .sponsor-logo:hover {
    transform: translateY(-1px);
  }
  .sponsor-logo img {
    display: block;
    width: 132px;
    height: auto;
  }
  .supporter-text {
    min-width: 0;
  }
  .sponsor-kicker {
    display: block;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 2px;
  }
  .supporter-text p {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--muted);
  }
  .supporter-text a {
    color: var(--ink);
    font-weight: 600;
  }
  .is-compact .sponsor-logo img {
    width: 108px;
  }
  @media (max-width: 575.98px) {
    .sponsor-card {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
