import { api } from './api.ts';

export interface SessionUser {
  id: number;
  username: string;
  emailVerified: boolean;
}

interface MeResponse {
  user: SessionUser | null;
  features: { google: boolean; turnstileSiteKey: string | null };
}

/** Giriş durumu ve sunucunun açık özellikleri (Google, Turnstile). Uygulama açılınca bir kez yüklenir. */
export const session = $state({
  loaded: false,
  user: null as SessionUser | null,
  google: false,
  turnstileSiteKey: null as string | null,
});

export async function refreshSession(): Promise<void> {
  try {
    const me = await api.get<MeResponse>('/api/auth/me');
    session.user = me.user;
    session.google = me.features.google;
    session.turnstileSiteKey = me.features.turnstileSiteKey;
  } catch {
    session.user = null; // sunucuya ulaşılamıyor: misafir gibi çalış (workspace'ler tarayıcıda)
  } finally {
    session.loaded = true;
  }
}

export async function logout(): Promise<void> {
  try {
    await api.post('/api/auth/logout');
  } finally {
    session.user = null;
  }
}

/** Girişten sonra dönülecek adres yalnızca bu sitedeki bir yol olabilir (açık yönlendirmeye karşı). */
export function safeReturnUrl(url: string | null | undefined): string | null {
  if (!url || url.length > 500 || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return null;
  return url;
}
