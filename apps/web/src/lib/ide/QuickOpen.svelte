<script lang="ts">
  import { dialogMotion } from '../motion.ts';
  import { languageById } from './catalog.svelte.ts';
  import { workspaces } from './workspaces.svelte.ts';

  // Hızlı açma (Ctrl+P): açık workspace'in dosyaları ve diğer workspace'ler; yazdıkça süzülür
  interface Props {
    onopen: () => void;
  }
  let { onopen }: Props = $props();

  interface Item {
    kind: 'file' | 'workspace';
    key: string;
    name: string;
    detail: string;
    isActive: boolean;
  }

  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let list: HTMLUListElement;
  let query = $state('');
  let items: Item[] = [];
  let selected = $state(0);

  /** Küçük harfe çevirir ve Türkçe harfleri sadeleştirir: "Ödev" de "odev" de "odv" ile bulunur. */
  const PLAIN: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  function fold(text: string): string {
    return text.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => PLAIN[c] ?? c);
  }

  /** Basit bulanık eşleşme: sorgunun harfleri adda aynı sırayla geçmeli. Puan küçükse daha iyi; -1 eşleşmez. */
  function score(name: string, q: string): number {
    if (!q) return 0;
    const lower = fold(name);
    const direct = lower.indexOf(q);
    if (direct >= 0) return direct; // doğrudan geçiyorsa en iyisi; başta olan önde
    let at = -1;
    let gaps = 0;
    for (const ch of q) {
      const next = lower.indexOf(ch, at + 1);
      if (next < 0) return -1;
      gaps += next - at - 1;
      at = next;
    }
    return 100 + gaps;
  }

  const shown = $derived.by(() => {
    const q = fold(query.trim());
    return items
      .map((item, order) => ({ item, order, score: score(item.name, q) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => a.score - b.score || a.order - b.order)
      .slice(0, 50)
      .map((x) => x.item);
  });

  export function open() {
    if (document.querySelector('dialog[open]')) return;
    items = [];
    const active = workspaces.active;
    // Önce açık workspace'in dosyaları, sonra workspace'ler
    if (active) {
      for (const file of active.files)
        items.push({ kind: 'file', key: active.key, name: file.name, detail: active.name, isActive: file.name === active.activeFile });
    }
    for (const ws of workspaces.list) {
      items.push({
        kind: 'workspace',
        key: ws.key,
        name: ws.name,
        detail: 'Çalışma ortamı · ' + (languageById(ws.languageId)?.name ?? ''),
        isActive: ws === active,
      });
    }
    query = '';
    selected = 0;
    dialog.showModal();
    input.focus();
  }

  function choose(index: number) {
    const item = shown[index];
    if (!item) return;
    dialog.close();
    const ws = workspaces.byKey(item.key);
    if (!ws) return;
    if (item.kind === 'file') ws.activeFile = item.name;
    if (ws !== workspaces.active) workspaces.select(ws);
    onopen();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown.length) return;
      selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      queueMicrotask(() => list.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' }));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(selected);
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  use:dialogMotion
  class="oc-dialog quick-open"
  aria-label="Dosya veya çalışma ortamı aç"
  onclick={(e) => {
    if (e.target === dialog) dialog.close(); // arka plana tıklayınca kapansın
  }}
>
  <input
    bind:this={input}
    bind:value={query}
    oninput={() => (selected = 0)}
    onkeydown={onKeyDown}
    type="text"
    class="form-control"
    placeholder="Dosya veya çalışma ortamı adı yazın…"
    autocomplete="off"
    spellcheck="false"
    role="combobox"
    aria-expanded="true"
    aria-controls="quickOpenList"
    aria-autocomplete="list"
    aria-activedescendant={shown.length ? `quickOpenItem${selected}` : undefined}
  />
  <ul bind:this={list} id="quickOpenList" class="quick-open-list" role="listbox" aria-label="Sonuçlar">
    {#each shown as item, index (item.kind + item.key + item.name)}
      <li
        id="quickOpenItem{index}"
        class="quick-open-item"
        class:is-selected={index === selected}
        role="option"
        aria-selected={index === selected}
        onmousedown={(e) => e.preventDefault()}
        onclick={() => choose(index)}
      >
        <span class="quick-open-kind">{item.kind === 'file' ? 'Dosya' : 'WS'}</span>
        <span class="quick-open-name" class:is-file={item.kind === 'file'}>{item.name}</span>
        <span class="quick-open-detail">{item.isActive ? item.detail + ' · açık' : item.detail}</span>
      </li>
    {:else}
      <li class="quick-open-empty">Eşleşen dosya veya çalışma ortamı yok.</li>
    {/each}
  </ul>
  <div class="quick-open-hint"><kbd>↑</kbd><kbd>↓</kbd> seç · <kbd>Enter</kbd> aç · <kbd>Esc</kbd> kapat</div>
</dialog>
