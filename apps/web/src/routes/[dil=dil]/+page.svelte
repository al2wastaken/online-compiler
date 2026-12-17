<script lang="ts">
  import SponsorCard from '#lib/components/SponsorCard.svelte';
  import { goto } from '$app/navigation';
  import { queueSharedCopy } from '#lib/ide/workspaces.svelte.ts';
  import { inViewReveal, staggerChildren } from '#lib/motion.ts';
  import CodeSample from '#lib/seo/CodeSample.svelte';
  import { LANGUAGE_PAGES } from '#lib/seo/languages.ts';
  import { SITE_URL } from '#lib/seo/site.ts';

  /**
   * Dil tanıtım sayfası (/python, /c ...). Derleme sırasında HTML olarak çizilir; arama motorları JavaScript
   * çalıştırmadan başlığı, açıklamayı, örneği ve soruları okur. Ana düğme editörü bu dille açar (/?dil=python).
   */
  let { data } = $props();
  const page = $derived(data.page);
  const url = $derived(`${SITE_URL}/${page.slug}`);
  const others = $derived(LANGUAGE_PAGES.filter((p) => p.slug !== page.slug));

  /** Örnek kod, paylaşım bağlantılarıyla aynı yoldan yeni bir workspace olarak editöre taşınır. */
  async function openExample() {
    queueSharedCopy({
      name: `${page.label} örneği`,
      languageId: page.languageId,
      activeFile: page.fileName,
      files: [{ name: page.fileName, content: page.example }],
    });
    await goto('/');
  }
</script>

<svelte:head>
  <title>{page.title}</title>
  <meta name="description" content={page.description} />
  <link rel="canonical" href={url} />
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="tr_TR" />
  <meta property="og:site_name" content="Online Compiler" />
  <meta property="og:title" content={page.title} />
  <meta property="og:description" content={page.description} />
  <meta property="og:url" content={url} />
</svelte:head>

<article class="lang-wrap">
  <header class="lang-hero" use:staggerChildren={{ y: 10, step: 0.04 }}>
    <h1>{page.h1}</h1>
    <p class="lang-lead">{page.lead}</p>
    <div class="lang-cta">
      <a class="btn btn-primary btn-lg" href="/?dil={page.slug}">{page.label} editörünü aç</a>
      <span class="text-muted">Ücretsiz · hesap gerekmez · kurulum yok</span>
    </div>
  </header>

  <section class="lang-example" aria-labelledby="exampleTitle" use:inViewReveal={{ y: 12 }}>
    <div class="lang-example-head">
      <h2 id="exampleTitle">{page.exampleTitle}</h2>
      <button type="button" class="btn btn-ghost" onclick={openExample}>Bu örneği editörde aç</button>
    </div>
    <CodeSample code={page.example} highlight={page.highlight} fileName={page.fileName} />
  </section>

  <section aria-labelledby="featuresTitle" use:inViewReveal={{ y: 12, staggerSelector: '.lang-feature' }}>
    <h2 id="featuresTitle">Neler yapabilirsin?</h2>
    <div class="lang-features">
      {#each page.features as feature (feature.title)}
        <div class="panel lang-feature">
          <h3>{feature.title}</h3>
          <p>{feature.text}</p>
        </div>
      {/each}
    </div>
  </section>

  <section aria-labelledby="faqTitle" use:inViewReveal={{ y: 10, staggerSelector: 'details' }}>
    <h2 id="faqTitle">Sık sorulan sorular</h2>
    <div class="lang-faq">
      {#each page.faq as item (item.q)}
        <details class="panel">
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      {/each}
    </div>
  </section>

  <div class="lang-sponsor" use:inViewReveal={{ y: 10 }}><SponsorCard /></div>

  <nav class="lang-others" aria-label="Diğer diller" use:inViewReveal={{ y: 10 }}>
    <h2>Diğer diller</h2>
    <ul>
      {#each others as other (other.slug)}
        <li><a href="/{other.slug}">Online {other.label} derleyici</a></li>
      {/each}
    </ul>
  </nav>
</article>

<style>
  .lang-sponsor {
    margin: 8px 0 32px;
  }
  .lang-wrap {
    max-width: 920px;
    margin: 0 auto;
    padding: 40px 20px 56px;
  }
  .lang-hero h1 {
    font-size: clamp(30px, 5vw, 44px);
    line-height: 1.1;
    margin: 0 0 14px;
  }
  .lang-lead {
    font-size: 18px;
    line-height: 1.55;
    max-width: 62ch;
    margin: 0 0 22px;
  }
  .lang-cta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 16px;
    margin-bottom: 40px;
  }
  .btn-lg {
    padding: 10px 20px;
    font-size: 16px;
  }
  h2 {
    font-size: 22px;
    margin: 0 0 14px;
  }
  section {
    margin-bottom: 40px;
  }
  .lang-example-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px 16px;
  }
  .lang-features {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 12px;
  }
  .lang-feature {
    padding: 18px 20px;
  }
  .lang-feature h3 {
    font-size: 16px;
    margin: 0 0 6px;
  }
  .lang-feature p {
    margin: 0;
    line-height: 1.55;
    color: var(--muted);
  }
  .lang-faq {
    display: grid;
    gap: 8px;
  }
  .lang-faq details {
    padding: 14px 18px;
  }
  .lang-faq summary {
    cursor: pointer;
    font-weight: 600;
  }
  .lang-faq p {
    margin: 10px 0 0;
    line-height: 1.55;
  }
  .lang-others ul {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 18px;
    padding: 0;
    margin: 0;
    list-style: none;
  }
</style>
