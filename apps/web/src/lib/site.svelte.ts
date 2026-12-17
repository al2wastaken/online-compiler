import { api } from './api.ts';

/** Gizlilik ve koşullar metnindeki değişken bilgiler (sunucu ayarları). İlk kullanımda yüklenir. */
export const site = $state({
  privacyOwner: 'Online Compiler site yöneticisi',
  privacyContact: 'site yöneticisi',
  aiRetentionDays: 90,
  activityRetentionDays: 180,
  logRetentionDays: 30,
  sessionIdleDays: 7,
});

api
  .get<typeof site>('/api/site')
  .then((value) => Object.assign(site, value))
  .catch(() => {
    /* varsayılanlar kalır */
  });
