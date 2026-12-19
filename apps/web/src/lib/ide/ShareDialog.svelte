<script lang="ts">
  import { api, ApiError } from '../api.ts';
  import { dialogMotion } from '../motion.ts';
  import { session } from '../session.svelte.ts';
  import GoogleButton from '../components/GoogleButton.svelte';
  import { workspaces, type Workspace } from './workspaces.svelte.ts';

  /**
   * "Paylaş" penceresi. Üye: açık workspace'in o anki kopyası için /s/<kod> bağlantısı oluşturur, günceller veya
   * kaldırır. Misafir: bağlantı için hesap gerektiği anlatılır (bu tarayıcıdaki workspace'ler girişte aktarılır).
   */
  interface ShareStatus {
    code: string;
    updatedAt: string;
    views: number;
    copies: number;
  }

  let { target = $bindable() }: { target: Workspace | null } = $props();

  let dialog: HTMLDialogElement;
  let status = $state<ShareStatus | null>(null);
  let workspaceId = $state<number | null>(null);
  let loading = $state(false);
  let busy = $state(false);
  let error = $state('');
  let copied = $state(false);

  const url = $derived(status ? `${location.origin}/s/${status.code}` : '');
  const member = $derived(session.user !== null && session.user.emailVerified);

  $effect(() => {
    const ws = target;
    if (!ws) {
      if (dialog?.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    status = null;
    workspaceId = null;
    error = '';
    copied = false;
    if (session.user?.emailVerified) void load(ws);
  });

  function message(e: unknown): string {
    if (e instanceof ApiError || e instanceof Error) return e.message;
    return 'Beklenmeyen bir hata oluştu.';
  }

  /** Paylaşımdan önce workspace sunucuya kaydedilir; paylaşılan, kaydedilmiş hâlidir. */
  async function saved(ws: Workspace): Promise<number> {
    const id = await workspaces.ensureSaved(ws.key);
    if (!id) throw new Error('Çalışma ortamı henüz kaydedilmedi. Birkaç saniye sonra tekrar deneyin.');
    return id;
  }

  async function load(ws: Workspace) {
    loading = true;
    try {
      workspaceId = await saved(ws);
      const result = await api.get<{ share: ShareStatus | null }>(`/api/workspaces/${workspaceId}/share`);
      if (target === ws) status = result.share;
    } catch (e) {
      error = message(e);
    } finally {
      loading = false;
    }
  }

  async function publish() {
    const ws = target;
    if (!ws) return;
    busy = true;
    error = '';
    try {
      const id = await saved(ws);
      const first = status === null;
      status = (await api.post<{ share: ShareStatus }>(`/api/workspaces/${id}/share`)).share;
      if (first) await copy();
    } catch (e) {
      error = message(e);
    } finally {
      busy = false;
    }
  }

  async function unshare() {
    if (workspaceId === null) return;
    busy = true;
    error = '';
    try {
      await api.delete(`/api/workspaces/${workspaceId}/share`);
      status = null;
    } catch (e) {
      error = message(e);
    } finally {
      busy = false;
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      // Pano izni yoksa bağlantı seçili bırakılır; kullanıcı kendisi kopyalar
      (document.getElementById('shareUrl') as HTMLInputElement | null)?.select();
    }
  }

  function close() {
    target = null;
  }

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  }
</script>

<dialog
  bind:this={dialog}
  use:dialogMotion
  class="oc-dialog share-dialog"
  aria-labelledby="shareDialogTitle"
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
  onclick={(e) => {
    if (e.target === dialog) close();
  }}
>
  <h2 id="shareDialogTitle" class="oc-dialog-title">Paylaşım bağlantısı</h2>

  {#if !session.user}
    <p class="oc-dialog-message">
      Kodunu tek bir bağlantıyla arkadaşına ya da hocana gönder: bağlantıyı açan kişi kodu görür, tek tıkla kendi
      editöründe açıp çalıştırır. Bağlantı oluşturmak için ücretsiz bir hesap gerekir.
    </p>
    <p class="form-text share-note">Bu tarayıcıdaki çalışma ortamların giriş yapınca hesabına aktarılır, hiçbiri kaybolmaz.</p>
    <GoogleButton />
    <div class="share-auth">
      <a class="btn btn-primary" href="/kayit">Hesap oluştur</a>
      <a class="btn btn-ghost" href="/giris">Giriş yap</a>
    </div>
    <div class="oc-dialog-actions">
      <button type="button" class="btn btn-ghost" onclick={close}>Vazgeç</button>
    </div>
  {:else if !member}
    <p class="oc-dialog-message">Bağlantı oluşturmak için önce e-posta adresini doğrulaman gerekiyor.</p>
    <div class="oc-dialog-actions">
      <button type="button" class="btn btn-ghost" onclick={close}>Vazgeç</button>
      <a class="btn btn-primary" href="/eposta-dogrula">E-postamı doğrula</a>
    </div>
  {:else}
    <p class="oc-dialog-message">
      <strong>{target?.name}</strong>
      {#if status}
        bu bağlantıyla paylaşılıyor. Bağlantı, son güncellediğin andaki kopyayı gösterir; sonraki değişikliklerin
        için "Güncelle"ye bas.
      {:else}
        için salt okunur bir bağlantı oluşturulur. Bağlantıyı açan kişi kodu görür ve kendi editöründe açabilir;
        senin çalışma ortamını değiştiremez.
      {/if}
    </p>

    {#if loading}
      <p class="form-text">Yükleniyor…</p>
    {:else if status}
      <div class="share-url">
        <input id="shareUrl" class="form-control" type="text" readonly value={url} onfocus={(e) => e.currentTarget.select()} aria-label="Paylaşım bağlantısı" />
        <button type="button" class="btn btn-primary" onclick={copy}>{copied ? 'Kopyalandı' : 'Kopyala'}</button>
      </div>
      <p class="form-text share-note">
        Son güncelleme {formatDate(status.updatedAt)} · {status.views} görüntülenme · {status.copies} kez editörde açıldı
      </p>
    {/if}

    <div class="oc-dialog-error" role="alert">{error}</div>
    <div class="oc-dialog-actions">
      {#if status}
        <button type="button" class="btn btn-ghost btn-danger-text me-auto" disabled={busy} onclick={unshare}>Paylaşımı kaldır</button>
        <button type="button" class="btn btn-ghost" onclick={close}>Kapat</button>
        <button type="button" class="btn btn-primary" disabled={busy} onclick={publish}>Güncelle</button>
      {:else}
        <button type="button" class="btn btn-ghost" onclick={close}>Vazgeç</button>
        <button type="button" class="btn btn-primary" disabled={busy || loading} onclick={publish}>Bağlantı oluştur</button>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  .share-dialog {
    width: min(520px, calc(100vw - 32px));
  }
  .share-url {
    display: flex;
    gap: 8px;
  }
  .share-url .form-control {
    flex: 1;
    min-width: 0;
    font-family: var(--font-mono);
    font-size: 14px;
  }
  .share-note {
    margin: 8px 0 14px;
  }
  .share-auth {
    display: flex;
    gap: 8px;
    margin-bottom: 18px;
  }
  .share-auth .btn {
    flex: 1;
  }
  .btn-danger-text {
    color: var(--err);
  }
  .me-auto {
    margin-right: auto;
  }
</style>
