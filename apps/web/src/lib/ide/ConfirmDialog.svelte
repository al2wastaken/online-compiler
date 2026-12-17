<script lang="ts">
  import { dialogMotion } from '../motion.ts';
  import { confirmDialog } from './ui.svelte.ts';

  // Onay penceresi (silme, üzerine yazma...): tarayıcının confirm() penceresi yerine temaya uygun <dialog>
  let dialog: HTMLDialogElement;
  let cancelButton: HTMLButtonElement;
  let confirmButton: HTMLButtonElement;

  const options = $derived(confirmDialog.request?.options ?? null);

  $effect(() => {
    const request = confirmDialog.request;
    if (!request) {
      if (dialog?.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    // Geri alınamaz işlemlerde Enter'a yanlışlıkla basmak silmesin: odak "Vazgeç"te başlar
    queueMicrotask(() => (request.options.danger ? cancelButton : confirmButton).focus());
  });

  function close(ok: boolean) {
    const request = confirmDialog.request;
    confirmDialog.request = null;
    request?.resolve(ok);
  }
</script>

<dialog
  bind:this={dialog}
  use:dialogMotion
  class="oc-dialog"
  aria-labelledby="confirmDialogTitle"
  aria-describedby="confirmDialogMessage"
  oncancel={(e) => {
    e.preventDefault();
    close(false);
  }}
  onclick={(e) => {
    // Pencerenin dışına (arka plana) tıklamak vazgeçmek demektir
    if (e.target === dialog) close(false);
  }}
>
  <h2 id="confirmDialogTitle" class="oc-dialog-title">{options?.title}</h2>
  <p id="confirmDialogMessage" class="oc-dialog-message">{options?.message}</p>
  <div class="oc-dialog-actions">
    <button bind:this={cancelButton} type="button" class="btn btn-ghost" onclick={() => close(false)}>{options?.cancelText ?? 'Vazgeç'}</button>
    <button
      bind:this={confirmButton}
      type="button"
      class="btn {options?.danger ? 'btn-danger' : 'btn-primary'}"
      onclick={() => close(true)}>{options?.confirmText}</button
    >
  </div>
</dialog>
