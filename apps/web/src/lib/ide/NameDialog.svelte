<script lang="ts">
  import { catalog } from './catalog.svelte.ts';
  import { nameDialog } from './ui.svelte.ts';

  // Ad / dil sorma penceresi: yeni workspace, yeni dosya, yeniden adlandırma, zip'ten workspace
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let name = $state('');
  let languageId = $state(0);
  let error = $state('');

  const options = $derived(nameDialog.request?.options ?? null);

  $effect(() => {
    const request = nameDialog.request;
    if (!request) {
      if (dialog?.open) dialog.close();
      return;
    }
    name = request.options.value ?? '';
    languageId = request.options.languageId ?? catalog.languages[0]?.id ?? 0;
    error = '';
    if (!dialog.open) dialog.showModal();
    queueMicrotask(() => {
      input.focus();
      input.select();
    });
  });

  function close(answer: { name: string; languageId: number } | null) {
    const request = nameDialog.request;
    nameDialog.request = null;
    request?.resolve(answer);
  }

  function confirm() {
    if (!options) return;
    const value = name.trim();
    const problem = options.validate?.(value) ?? null;
    if (problem) {
      error = problem;
      input.focus();
      return;
    }
    close({ name: value, languageId });
  }
</script>

<dialog
  bind:this={dialog}
  class="oc-dialog"
  aria-labelledby="nameDialogTitle"
  oncancel={(e) => {
    e.preventDefault();
    close(null);
  }}
>
  <form
    method="dialog"
    onsubmit={(e) => {
      e.preventDefault();
      confirm();
    }}
  >
    <h2 id="nameDialogTitle" class="oc-dialog-title">{options?.title}</h2>
    <div class="mb-3">
      <label for="nameDialogInput" class="form-label">{options?.label}</label>
      <input
        bind:this={input}
        bind:value={name}
        oninput={() => (error = '')}
        type="text"
        id="nameDialogInput"
        class="form-control"
        autocomplete="off"
        spellcheck="false"
        placeholder={options?.placeholder ?? ''}
      />
      <div class="form-text">{options?.hint ?? ''}</div>
    </div>
    {#if options?.withLanguage}
      <div class="mb-3">
        <label for="nameDialogLanguage" class="form-label">Dil</label>
        <select id="nameDialogLanguage" class="form-select" bind:value={languageId}>
          {#each catalog.languages as language (language.id)}
            <option value={language.id}>{language.name}</option>
          {/each}
        </select>
      </div>
    {/if}
    <div class="oc-dialog-error" role="alert">{error}</div>
    <div class="oc-dialog-actions">
      <button type="button" class="btn btn-ghost" onclick={() => close(null)}>Vazgeç</button>
      <button type="submit" class="btn btn-primary">{options?.confirmText}</button>
    </div>
  </form>
</dialog>
