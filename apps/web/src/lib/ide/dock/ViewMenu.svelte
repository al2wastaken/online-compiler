<script lang="ts">
  // Araç çubuğundaki "Görünüm" menüsü (açılma davranışı ToolbarMenu'de).
  // Panellerin açık / kapalı işaretleri, düzenleme modu, hazır düzenler, sıfırlama.
  import { LAYOUT_PRESETS, PANEL_IDS, PANEL_LABELS, presetLayout, type LayoutPresetId } from '@oc/shared';
  import ToolbarMenu from '../ToolbarMenu.svelte';
  import { dock } from './dock.svelte.ts';
  import { layoutStore, resetLayout, saveLayoutNow } from './store.svelte.ts';

  const panels = $derived(PANEL_IDS.filter((p) => !dock.unavailable.includes(p)));
  const presets = Object.entries(LAYOUT_PRESETS) as [LayoutPresetId, (typeof LAYOUT_PRESETS)[LayoutPresetId]][];
</script>

<ToolbarMenu label="Görünüm">
  {#snippet children(choose)}
    <div class="oc-menu-heading">Paneller</div>
    {#each panels as panel (panel)}
      {@const checked = dock.mobile ? dock.mobileActive === panel : dock.isOpen(panel)}
      <button
        type="button"
        role="menuitemcheckbox"
        class="oc-menu-item"
        aria-checked={checked}
        disabled={!dock.mobile && panel === 'editor'}
        title={!dock.mobile && panel === 'editor' ? 'Editör gizlenemez' : ''}
        onclick={() => (dock.mobile ? choose(() => dock.selectMobile(panel)) : dock.toggle(panel))}
      >
        <span class="oc-menu-check" aria-hidden="true">{checked ? '✓' : ''}</span>
        <span class="oc-menu-label">{PANEL_LABELS[panel]}</span>
        {#if panel === 'workspaces'}<span class="oc-menu-key">Ctrl+B</span>{:else if panel === 'terminal'}<span class="oc-menu-key">Ctrl+J</span>{/if}
      </button>
    {/each}
    {#if !dock.mobile}
      <div class="oc-menu-sep" role="separator"></div>
      <button type="button" role="menuitem" class="oc-menu-item" disabled={!!dock.editing} onclick={() => choose(() => dock.startEditing())}>
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Düzeni düzenle…</span>
      </button>
    {/if}
    <div class="oc-menu-sep" role="separator"></div>
    <div class="oc-menu-heading">Hazır düzenler</div>
    {#each presets as [id, preset] (id)}
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => dock.apply(presetLayout(id)))}>
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">{preset.name}</span>
      </button>
    {/each}
    <div class="oc-menu-sep" role="separator"></div>
    <div class="oc-menu-heading">Benim düzenlerim</div>
    {#each layoutStore.presets as preset (preset.id)}
      <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => layoutStore.applyPreset(preset))}>
        <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">{preset.name}</span>
      </button>
    {/each}
    <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => void layoutStore.saveAsPreset())}>
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Mevcut düzeni kaydet…</span>
    </button>
    <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => (layoutStore.manageOpen = true))}>
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Düzenleri yönet…</span>
    </button>
    <div class="oc-menu-sep" role="separator"></div>
    <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(() => void saveLayoutNow())}>
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Düzeni kaydet</span>
    </button>
    <button type="button" role="menuitem" class="oc-menu-item" onclick={() => choose(resetLayout)}>
      <span class="oc-menu-check" aria-hidden="true"></span><span class="oc-menu-label">Varsayılana sıfırla</span>
    </button>
  {/snippet}
</ToolbarMenu>
