import { error } from '@sveltejs/kit';
import { LANGUAGE_PAGES, languagePage } from '#lib/seo/languages.ts';
import type { EntryGenerator, PageLoad } from './$types';

// Dil sayfaları derleme sırasında HTML'e çizilir (sitenin geri kalanı tarayıcıda çizilen SPA'dır)
export const prerender = true;
export const ssr = true;

export const entries: EntryGenerator = () => LANGUAGE_PAGES.map((p) => ({ dil: p.slug }));

export const load: PageLoad = ({ params }) => {
  const page = languagePage(params.dil);
  if (!page) error(404, 'Bulunamadı');
  return { page };
};
