<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { extensionOf, type SourceFile } from '@oc/shared';
  import { api, errorText } from '#lib/api.ts';
  import { languageById, loadCatalog } from '#lib/ide/catalog.svelte.ts';
  import CodeView from '#lib/ide/CodeView.svelte';
  import { queueSharedCopy } from '#lib/ide/workspaces.svelte.ts';
  import { session } from '#lib/session.svelte.ts';

  /**
   * Paylaşılan workspace (salt okunur). "Editörde aç" kopyayı yeni bir workspace olarak editöre taşır; giriş
   * gerekmez. Paylaşanın adı veya e-postası gösterilmez (sunucu da göndermez).
   */
  interface Share {
    code: string;
    name: string;
    languageId: number;
    languageName: string | null;
    activeFile: string | null;
    files: SourceFile[];
    updatedAt: string;
  }

  let share = $state<Share | null>(null);
  let error = $state('');
  let selected = $state('');
  let opening = $state(false);
  let copied = $state(false);

  const language = $derived(share ? languageById(share.languageId) : undefined);
  const file = $derived(share?.files.find((f) => f.name === selected) ?? share?.files[0]);
  const mainExt = $derived(language ? extensionOf(language.fileName) : '');
  const lineCount = $derived(file ? file.content.split('\n').length : 0);

  $effect(() => {
    void load(page.params.code ?? '');
  });

  async function load(code: string) {
    share = null;
    error = '';
    try {
      const [result] = await Promise.all([
        api.get<{ share: Share }>(`/api/shares/${encodeURIComponent(code)}`),
        loadCatalog().catch(() => {}),
      ]);
      share = result.share;
      selected = share.activeFile && share.files.some((f) => f.name === share!.activeFile) ? share.activeFile : (share.files[0]?.name ?? '');
    } catch (e) {
      error = errorText(e);
    }
  }

  async function openInEditor() {
    if (!share || !language) return;
    opening = true;
    // Sayaç başarısız olsa da kopya açılır
    await api.post(`/api/shares/${share.code}/copy`).catch(() => {});
    queueSharedCopy({ name: share.name, languageId: share.languageId, activeFile: selected, files: share.files });
    await goto('/');
  }

  async function copyFile() {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.content);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      /* pano izni yok */
    }
  }
</script>

<svelte:head>
  <title>{share ? `${share.name} · Paylaşılan kod` : 'Paylaşılan kod'} · Online Compiler</title>
  <!-- Kullanıcı kodu arama sonuçlarında görünmesin -->
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="share-wrap">
  {#if error}
    <div class="panel share-empty">
      <h1>Paylaşım bulunamadı</h1>
      <p>{error}</p>
      <a class="btn btn-primary" href="/">Editörü aç</a>
    </div>
  {:else if !share}
    <p class="text-muted">Yükleniyor…</p>
  {:else}
    <header class="share-head">
      <div>
        <h1>{share.name}</h1>
        <p class="text-muted">
          {share.languageName ?? 'Artık desteklenmeyen dil'} · {share.files.length} dosya · salt okunur paylaşım
        </p>
      </div>
      <div class="share-actions">
        <button type="button" class="btn btn-ghost" disabled={!file} onclick={copyFile}>{copied ? 'Kopyalandı' : 'Dosyayı kopyala'}</button>
        <button type="button" class="btn btn-primary" disabled={!language || opening} onclick={openInEditor}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.53.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z" /></svg>
          Editörde aç
        </button>
      </div>
    </header>

    <div class="panel share-code">
      <div class="share-tabs" role="tablist" aria-label="Dosyalar">
        {#each share.files as f (f.name)}
          <button
            type="button"
            role="tab"
            class="share-tab"
            aria-selected={f.name === file?.name}
            onclick={() => (selected = f.name)}>{f.name}</button
          >
        {/each}
        <span class="share-lines text-muted">{lineCount} satır</span>
      </div>
      <!-- Yükseklik satır sayısına göre (14 px yazı × 1.6 satır aralığı + kenar boşluğu); uzun dosyada kaydırılır -->
      <div class="share-editor" style:height="{Math.min(Math.max(lineCount, 8) * 22.4 + 26, 640)}px">
        {#if file}
          <CodeView fileName={file.name} {mainExt} content={file.content} sqlDialect={language?.sqlDialect ?? null} />
        {/if}
      </div>
    </div>

    <p class="share-hint text-muted">
      "Editörde aç" bu kodun bir kopyasını senin editöründe yeni bir çalışma ortamı olarak açar; paylaşan kişinin kodu değişmez.
    </p>

    {#if session.loaded && !session.user}
      <aside class="panel share-cta">
        <div>
          <strong>Sen de kodunu bir bağlantıyla paylaş.</strong>
          <span class="text-muted">Ücretsiz hesapla çalışma ortamların her cihazdan açılır, AI asistanının bütçesi büyür.</span>
        </div>
        <a class="btn btn-ghost" href="/kayit">Hesap oluştur</a>
      </aside>
    {/if}
  {/if}
</div>

<style>
  .share-wrap {
    max-width: 960px;
    margin: 28px auto;
    padding: 0 16px;
  }
  .share-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px 24px;
    margin-bottom: 16px;
  }
  .share-head h1 {
    font-size: 26px;
    margin: 0 0 4px;
    overflow-wrap: anywhere;
  }
  .share-head p {
    margin: 0;
  }
  .share-actions {
    display: flex;
    gap: 8px;
  }
  .share-actions .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .share-tabs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
  }
  .share-tab {
    border: 0;
    background: none;
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 13px;
    padding: 5px 10px;
    border-radius: var(--r-sm, 6px);
    cursor: pointer;
  }
  .share-tab[aria-selected='true'] {
    background: var(--action-tint);
    color: var(--ink);
  }
  .share-lines {
    margin-left: auto;
    font-size: 13px;
  }
  .share-editor {
    max-height: 70vh;
    background: var(--code-bg);
  }
  .share-hint {
    font-size: 14px;
    margin: 12px 2px 20px;
  }
  .share-cta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 20px;
  }
  .share-cta span {
    display: block;
    font-size: 14px;
    margin-top: 2px;
  }
  .share-empty {
    padding: 32px;
    text-align: center;
  }
  .share-empty h1 {
    font-size: 24px;
    margin: 0 0 8px;
  }
</style>
