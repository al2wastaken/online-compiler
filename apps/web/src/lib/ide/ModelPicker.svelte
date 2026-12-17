<script lang="ts" module>
  export interface PickerModel {
    id: string;
    label: string;
    weight: number;
    /** Modelin geldiği servis: gemini | groq | cloudflare */
    provider: string;
    /** Modeli geliştiren şirket: google | openai | meta | alibaba | zai | other */
    owner: string;
  }

  // Logolar static/ai-logos (lobehub/lobe-icons, MIT). Tek renkli olanlar maske ile temanın yazı rengini alır.
  const OWNERS: Record<string, { name: string; src: string; mono: boolean }> = {
    google: { name: 'Google', src: '/ai-logos/google-color.svg', mono: false },
    openai: { name: 'OpenAI', src: '/ai-logos/openai.svg', mono: true },
    meta: { name: 'Meta', src: '/ai-logos/meta-color.svg', mono: false },
    alibaba: { name: 'Alibaba Cloud', src: '/ai-logos/alibabacloud-color.svg', mono: false },
    zai: { name: 'Z.ai', src: '/ai-logos/zai.svg', mono: true },
  };
  const PROVIDERS: Record<string, { name: string; src: string }> = {
    gemini: { name: 'Google', src: '/ai-logos/google.svg' },
    groq: { name: 'Groq', src: '/ai-logos/groq.svg' },
    cloudflare: { name: 'Cloudflare', src: '/ai-logos/cloudflare.svg' },
  };

  /** Sağlayıcının görünen adı (ör. gizlilik notunda). */
  export function providerName(provider: string | undefined): string {
    return (provider && PROVIDERS[provider]?.name) || 'yapay zekâ sağlayıcısı';
  }
</script>

<script lang="ts">
  // AI Chat'in model menüsü: her modelin yanında geliştiren şirketin logosu ve modelin hangi sağlayıcıdan geldiğini
  // gösteren, seçilemeyen bir etiket. Yerleşik <select> logo gösteremediği için listbox olarak yazıldı
  // (klavye: ↑ ↓ Home End, Enter/Space seçer, Esc kapatır; yazarak ada göre atlanır).
  import { onDestroy, tick } from 'svelte';
  import { popMenu } from '../motion.ts';

  let {
    models,
    value,
    disabled = false,
    onchange,
  }: { models: PickerModel[]; value: string; disabled?: boolean; onchange: (id: string) => void } = $props();

  let open = $state(false);
  let active = $state(0);
  /** Listenin açılma yönü ve en büyük yüksekliği: sığan tarafa açılır (üstte menü çubuğu da yer kaplar). */
  let placement = $state<'up' | 'down'>('up');
  let maxHeight = $state(360);
  let root: HTMLDivElement;
  let list = $state<HTMLUListElement>();
  const listId = `model-list-${Math.random().toString(36).slice(2, 8)}`;

  const selected = $derived(models.find((m) => m.id === value) ?? models[0]);

  const owner = (m: PickerModel) => OWNERS[m.owner] ?? null;
  const provider = (m: PickerModel) => PROVIDERS[m.provider] ?? { name: m.provider, src: '' };

  async function show() {
    if (disabled || !models.length) return;
    measure();
    open = true;
    active = Math.max(0, models.findIndex((m) => m.id === selected?.id));
    window.addEventListener('pointerdown', onOutside, true);
    await tick();
    list?.focus();
    scrollToActive();
  }

  function measure() {
    const rect = root.getBoundingClientRect();
    // Üstteki sınır: sabit üst menünün altı (yoksa ekranın üstü)
    const top = document.querySelector('.app-nav')?.getBoundingClientRect().bottom ?? 0;
    const gap = 6 + 8;
    const above = rect.top - top - gap;
    const below = window.innerHeight - rect.bottom - gap;
    const wanted = Math.min(360, models.length * 44 + 8);
    placement = above >= wanted || above >= below ? 'up' : 'down';
    maxHeight = Math.max(120, Math.min(360, placement === 'up' ? above : below));
  }

  function hide(refocus = true) {
    if (!open) return;
    open = false;
    window.removeEventListener('pointerdown', onOutside, true);
    if (refocus) root?.querySelector<HTMLButtonElement>('.model-picker-button')?.focus();
  }

  onDestroy(() => window.removeEventListener('pointerdown', onOutside, true));

  function onOutside(e: PointerEvent) {
    if (!root.contains(e.target as Node)) hide(false);
  }

  function choose(index: number) {
    const model = models[index];
    if (!model) return;
    hide();
    if (model.id !== value) onchange(model.id);
  }

  function scrollToActive() {
    list?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  function onButtonKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      void show();
    }
  }

  function onListKey(e: KeyboardEvent) {
    const last = models.length - 1;
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = Math.min(last, active + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, active - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(active);
      return;
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      hide(e.key === 'Escape');
      return;
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      // Yazılan harfle başlayan sonraki model
      const letter = e.key.toLocaleLowerCase('tr');
      for (let i = 1; i <= models.length; i++) {
        const index = (active + i) % models.length;
        if (models[index]!.label.toLocaleLowerCase('tr').startsWith(letter)) {
          next = index;
          break;
        }
      }
    }
    if (next !== null) {
      e.preventDefault();
      active = next;
      scrollToActive();
    }
  }
</script>

{#snippet logo(m: PickerModel)}
  {@const o = owner(m)}
  {#if o?.mono}
    <span class="model-logo is-mono" style:--logo="url({o.src})" title={o.name} role="img" aria-label={o.name}></span>
  {:else if o}
    <img class="model-logo" src={o.src} alt={o.name} title={o.name} width="16" height="16" />
  {:else}
    <span class="model-logo is-blank" aria-hidden="true"></span>
  {/if}
{/snippet}

{#snippet chip(m: PickerModel)}
  {@const p = provider(m)}
  <!-- Seçilemeyen bilgi etiketi: modelin geldiği sağlayıcı -->
  <span class="model-provider" title="Sağlayıcı: {p.name}">
    {#if p.src}<span class="model-provider-logo" style:--logo="url({p.src})" aria-hidden="true"></span>{/if}
    <span>{p.name}</span>
  </span>
{/snippet}

<div class="model-picker" class:is-open={open} class:is-down={placement === 'down'} bind:this={root}>
  <button
    type="button"
    class="model-picker-button"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={listId}
    aria-label="Yapay zekâ modeli: {selected ? `${selected.label}, ${provider(selected).name}` : 'yok'}"
    {disabled}
    onclick={() => (open ? hide() : void show())}
    onkeydown={onButtonKey}
  >
    {#if selected}
      {@render logo(selected)}
      <span class="model-name">{selected.label}</span>
      {@render chip(selected)}
    {/if}
    <svg class="model-caret" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4" /></svg>
  </button>

  {#if open}
    <ul
      bind:this={list}
      use:popMenu={{ origin: placement === 'up' ? 'bottom left' : 'top left', y: placement === 'up' ? 4 : -4 }}
      id={listId}
      class="model-list"
      style:max-height="{maxHeight}px"
      role="listbox"
      tabindex="-1"
      aria-label="Yapay zekâ modelleri"
      aria-activedescendant="{listId}-{active}"
      onkeydown={onListKey}
    >
      {#each models as m, index (m.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events (klavye listbox'ın onkeydown'ında) -->
        <li
          id="{listId}-{index}"
          data-index={index}
          class="model-option"
          class:is-active={index === active}
          role="option"
          aria-selected={m.id === selected?.id}
          onclick={() => choose(index)}
          onpointermove={() => (active = index)}
        >
          {@render logo(m)}
          <span class="model-option-text">
            <span class="model-name">{m.label}</span>
            {#if m.weight < 1}<span class="model-note">daha az bütçe</span>{/if}
          </span>
          {@render chip(m)}
          <svg class="model-check" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </li>
      {/each}
    </ul>
  {/if}
</div>
