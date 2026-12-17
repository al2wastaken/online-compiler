<script lang="ts">
  // Düzenleme modu şeridi: açıklama ve Kaydet / Vazgeç / Varsayılana dön.
  import { defaultLayout } from '@oc/shared';
  import { noticeMotion } from '../../motion.ts';
  import { dock } from './dock.svelte.ts';
</script>

<div class="dock-editbar" role="region" aria-label="Düzenleme modu" use:noticeMotion>
  <span class="dock-editbar-title">Düzenleme modu</span>
  <span class="dock-editbar-hint">Panelleri kartlarından tutup sürükleyin: kenara bırakınca bölünür, ortaya bırakınca sekme olur. Ekranın dış kenarı bütün bir kenar demektir.</span>
  <span class="pane-spacer"></span>
  <button type="button" class="btn btn-sm btn-ghost" onclick={() => dock.apply(defaultLayout())}>Varsayılana dön</button>
  <button type="button" class="btn btn-sm btn-ghost" onclick={() => dock.cancelEditing()}>Vazgeç</button>
  <button type="button" class="btn btn-sm btn-primary" onclick={() => dock.finishEditing()}>Kaydet</button>
</div>
