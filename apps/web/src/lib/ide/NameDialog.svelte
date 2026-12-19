<script lang="ts">
  import { untrack } from 'svelte';
  import { dialogMotion } from '../motion.ts';
  import { catalog, languageById } from './catalog.svelte.ts';
  import { nameDialog, type NameAnswer } from './ui.svelte.ts';

  // Ad / dil / örnek sorma penceresi: yeni workspace, yeni dosya, yeniden adlandırma, zip'ten workspace
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let name = $state('');
  let languageId = $state(0);
  let exampleId = $state(0);
  let error = $state('');
  /** Kullanıcı adı elle değiştirdiyse örnek seçimi ada dokunmaz. */
  let userEditedName = false;
  let defaultName = '';

  const options = $derived(nameDialog.request?.options ?? null);
  const examples = $derived(languageById(languageId)?.examples ?? []);

  $effect(() => {
    const request = nameDialog.request;
    if (!request) {
      if (dialog?.open) dialog.close();
      return;
    }
    // Yalnızca yeni istekte kurulur: içeride okunan languageId izlenirse dil her değiştiğinde form başa döner
    untrack(() => open(request));
  });

  function open(request: NonNullable<typeof nameDialog.request>) {
    defaultName = request.options.value ?? '';
    name = defaultName;
    userEditedName = false;
    languageId = request.options.languageId ?? catalog.languages[0]?.id ?? 0;
    exampleId = languageById(languageId)?.examples[0]?.id ?? 0;
    error = '';
    if (!dialog.open) dialog.showModal();
    queueMicrotask(() => {
      input.focus();
      input.select();
    });
  }

  function onLanguageChange() {
    const list = languageById(languageId)?.examples ?? [];
    exampleId = list[0]?.id ?? 0;
    if (!userEditedName) name = defaultName;
  }

  function onExampleChange() {
    if (userEditedName || !options?.withExample) return;
    const list = languageById(languageId)?.examples ?? [];
    const selected = list.find((e) => e.id === exampleId);
    if (!selected || selected === list[0]) {
      name = defaultName;
    } else {
      name = options.suggestName ? options.suggestName(selected.title) : selected.title;
    }
    error = '';
  }

  function close(answer: NameAnswer | null) {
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
    close({ name: value, languageId, exampleId: options.withExample ? exampleId : undefined });
  }
</script>

<dialog
  bind:this={dialog}
  use:dialogMotion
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
        oninput={() => {
          error = '';
          userEditedName = true;
        }}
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
        <select id="nameDialogLanguage" class="form-select" bind:value={languageId} onchange={onLanguageChange}>
          {#each catalog.languages as language (language.id)}
            <option value={language.id}>{language.name}</option>
          {/each}
        </select>
      </div>
    {/if}
    {#if options?.withExample && examples.length > 0}
      <div class="mb-3">
        <label for="nameDialogExample" class="form-label">Başlangıç örneği</label>
        <select id="nameDialogExample" class="form-select" bind:value={exampleId} onchange={onExampleChange}>
          {#each examples as example (example.id)}
            <option value={example.id}>{example.title}</option>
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
