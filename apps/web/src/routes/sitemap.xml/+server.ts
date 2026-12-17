import { LANGUAGE_PAGES } from '#lib/seo/languages.ts';
import { SITE_URL } from '#lib/seo/site.ts';

// Derleme sırasında build/sitemap.xml olarak yazılır
export const prerender = true;

/** Arama motorları için site haritası: editör, dil sayfaları, proje sahibinin mesajı ve yasal metinler. Paylaşım bağlantıları eklenmez. */
export function GET(): Response {
  const paths = ['/', ...LANGUAGE_PAGES.map((p) => `/${p.slug}`), '/proje-sahibinin-mesaji', '/gizlilik', '/kosullar'];
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths.map((p) => `  <url><loc>${SITE_URL}${p}</loc></url>`).join('\n') +
    '\n</urlset>\n';
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
