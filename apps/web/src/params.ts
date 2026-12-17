import { defineParams } from '@sveltejs/kit/params';
import { LANGUAGE_PAGES } from '#lib/seo/languages.ts';

/** URL parametre eşleyicileri. dil: /python, /c, /cpp ... yalnızca bilinen dil adları; diğer yollar eşleşmez. */
export const params = defineParams({
  dil: (param: string) => (LANGUAGE_PAGES.some((p) => p.slug === param) ? param : undefined),
});
