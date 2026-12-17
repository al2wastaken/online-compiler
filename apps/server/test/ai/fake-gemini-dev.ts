import { demoScript, startFakeGemini } from './fake-gemini';

/**
 * AI Chat arayüzünü gerçek Gemini olmadan denemek için sahte sunucu:
 *   corepack pnpm --filter @oc/server exec tsx test/ai/fake-gemini-dev.ts
 * Sonra apps/server/.env'e GEMINI_API_KEY=sahte ve GEMINI_BASE_URL=http://127.0.0.1:8099/v1beta/models/ yazıp sunucuyu
 * yeniden başlatın.
 */
const fake = await startFakeGemini(demoScript, 8099, 150);
console.log(`Sahte Gemini: ${fake.url}`);
