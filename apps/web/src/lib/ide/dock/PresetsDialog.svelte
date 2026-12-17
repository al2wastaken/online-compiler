<script lang="ts">
  // Kullanıcının kendi düzenlerini (preset) yönetme penceresi: uygula, güncelle, yeniden adlandır, sil.
  import { MAX_LAYOUT_PRESETS } from '@oc/shared';
  import { dialogMotion } from '../../motion.ts';
  import { layoutStore } from './store.svelte.ts';

  let dialog: HTMLDialogElement;

  $effect(() => {
    if (layoutStore.manageOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog?.open) {
      dialog.close();
    }
  });

  function close() {
    layoutStore.manageOpen = false;
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  use:dialogMotion
  class="oc-dialog presets-dialog"
  aria-labelledby="presetsDialogTitle"
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
  onclick={(e) => {
    if (e.target === dialog) close();
  }}
>
  <h2 id="presetsDialogTitle" class="oc-dialog-title">Benim düzenlerim</h2>
  <p class="form-text presets-dialog-note">
    En fazla {MAX_LAYOUT_PRESETS} düzen kaydedebilirsiniz ({layoutStore.presets.length}/{MAX_LAYOUT_PRESETS}).
  </p>

  {#if layoutStore.presets.length === 0}
    <p class="presets-empty">Henüz kaydedilmiş bir düzeniniz yok.</p>
  {:else}
    <ul class="presets-list">
      {#each layoutStore.presets as preset (preset.id)}
        <li class="presets-item">
          <span class="presets-item-name" title={preset.name}>{preset.name}</span>
          <div class="presets-item-actions">
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              onclick={() => {
                layoutStore.applyPreset(preset);
                close();
              }}>Uygula</button
            >
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              title="Mevcut panel düzenini bu adın üzerine yazar"
              onclick={() => void layoutStore.overwritePreset(preset)}>Güncelle</button
            >
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => void layoutStore.renamePreset(preset)}>Ad değiştir</button>
            <button type="button" class="btn btn-sm btn-ghost presets-delete" onclick={() => void layoutStore.deletePreset(preset)}>Sil</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="oc-dialog-actions">
    <button
      type="button"
      class="btn btn-ghost"
      disabled={layoutStore.presets.length >= MAX_LAYOUT_PRESETS}
      onclick={() => void layoutStore.saveAsPreset()}>Mevcut düzeni kaydet…</button
    >
    <button type="button" class="btn btn-primary" onclick={close}>Kapat</button>
  </div>
</dialog>
