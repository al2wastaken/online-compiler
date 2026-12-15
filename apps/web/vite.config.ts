import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Statik SPA: üretimde Caddy build/ klasörünü sunar, bilinmeyen yolları 200.html'e düşürür; /api ve /ws Node'a gider.
// Geliştirmede Vite aynı yönlendirmeyi yapar (sunucu: pnpm dev:server, port 8090).
const API = process.env.OC_API_URL ?? 'http://127.0.0.1:8090';

export default defineConfig({
  plugins: [
    sveltekit({
      adapter: adapter({ fallback: '200.html' }),
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: API, changeOrigin: false },
      '/ws': { target: API.replace(/^http/, 'ws'), ws: true, changeOrigin: false },
    },
  },
});
