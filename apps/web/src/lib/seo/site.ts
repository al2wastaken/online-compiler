/** Sitenin kalıcı adresi (canonical, Open Graph, sitemap). Başka alan adında yayınlanırsa derlerken VITE_SITE_URL verilir. */
export const SITE_URL: string = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://compiler.al2.dev';
