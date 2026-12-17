// Üst menüye (routes/+layout.svelte) yerleşen editör araçları. Editör sayfası kendi araç snippet'ini buraya verir;
// menü onu yalnızca IDE açıkken (karşılama ekranında değil) çizer.
import type { Snippet } from 'svelte';

export const navTools = $state<{ snippet: Snippet | null }>({ snippet: null });
