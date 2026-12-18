<script lang="ts">
  // Programın çalışırken workspace klasörüne yazdığı dosyalar: AI Chat'teki öneri kartıyla aynı görünüm.
  // Kullanıcı "Uygula" derse dosyalar workspace'e yazılır (Geri al ile eski hâline döner), "Yok say" derse hiçbir şey
  // değişmez. İçerik yalnızca metin olarak çizilir ({...} kaçışlı).
  import { collapsedDiff } from './diff.ts';
  import type { TerminalSession } from './terminal.svelte.ts';
  import { askConfirm, notify } from './ui.svelte.ts';
  import { workspaces } from './workspaces.svelte.ts';

  let { session }: { session: TerminalSession } = $props();

  const STATUS_LABELS: Record<string, string> = { added: 'yeni', modified: 'değişti', deleted: 'silindi' };
  const files = $derived(session.written);

  async function apply() {
    const key = session.key;
    const ws = workspaces.byKey(key);
    if (!ws) {
      notify('Bu çalışma ortamı artık yok.', 'error');
      return;
    }
    // Program çalışırken kullanıcı aynı dosyaları değiştirdiyse üzerine yazmadan önce sor
    const current = new Map(ws.files.map((f) => [f.name, f.content.replace(/\r\n?/g, '\n')]));
    const edited = files
      .filter((f) => f.before !== null && current.has(f.name) && current.get(f.name) !== f.before)
      .map((f) => f.name);
    if (
      edited.length &&
      !(await askConfirm({
        title: 'Dosyalar değiştirilmiş',
        message: `${edited.join(', ')} program çalıştıktan sonra değiştirilmiş. Uygularsan o değişikliklerin üzerine yazılır.`,
        confirmText: 'Yine de uygula',
      }))
    ) {
      return;
    }
    if (session.written !== files || session.writtenState === 'applied') return;
    const snapshot = workspaces.applyChanges(
      ws.key,
      files.map((f) => ({ name: f.name, content: f.content, status: f.status })),
    );
    if (!snapshot) return;
    session.writtenUndo = snapshot;
    session.writtenState = 'applied';
    notify(`Programın yazdığı ${files.length} dosya çalışma ortamına alındı.`, 'success', { label: 'Geri al', onClick: revert });
  }

  function revert() {
    const snapshot = session.writtenUndo;
    if (!snapshot || !workspaces.restoreFiles(session.key ?? '', snapshot)) return;
    session.writtenUndo = null;
    session.writtenState = 'ignored';
    notify('Çalışma ortamı programın dosyalarından önceki hâline döndürüldü.', 'info');
  }
</script>

{#if files.length}
  <div
    class="chat-changes term-files"
    class:is-applied={session.writtenState === 'applied'}
    role="region"
    aria-label="Programın yazdığı dosyalar"
  >
    <div class="chat-changes-head">
      <span class="chat-changes-title">Program dosya yazdı ({files.length} dosya)</span>
      <span class="chat-changes-actions">
        {#if session.writtenState === 'applied'}
          <span class="chat-changes-state">Çalışma ortamına alındı ✓</span>
          {#if session.writtenUndo}<button type="button" class="btn btn-sm btn-ghost" onclick={revert}>Geri al</button>{/if}
        {:else if session.writtenState === 'ignored'}
          <span class="chat-changes-state">Yok sayıldı</span>
          <button type="button" class="btn btn-sm btn-ghost" onclick={() => void apply()}>Yine de uygula</button>
        {:else}
          <button type="button" class="btn btn-sm btn-ghost" onclick={() => (session.writtenState = 'ignored')}>Yok say</button>
          <button type="button" class="btn btn-sm btn-primary" onclick={() => void apply()}>Uygula</button>
        {/if}
      </span>
    </div>
    {#if session.writtenState === 'pending'}
      <div class="term-files-body">
        {#each files as file, index (file.name)}
          {@const diff = collapsedDiff(file.before ?? '', file.content)}
          <details class="chat-file" open={files.length <= 2 && index === 0}>
            <summary>
              <code>{file.name}</code>
              <span class="chat-file-tag is-{file.status}">{STATUS_LABELS[file.status] ?? file.status}</span>
              <span class="chat-file-stats">+{diff.added} −{diff.removed}</span>
            </summary>
            <pre class="chat-diff">{#each diff.lines as line, i (i)}<span class="diff-line is-{line.type}">{line.text}</span>{/each}</pre>
          </details>
        {/each}
      </div>
    {/if}
  </div>
{/if}
