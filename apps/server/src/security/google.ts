import * as client from 'openid-client';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config';
import { seal, unseal } from './crypto';

export const GOOGLE_STATE_COOKIE = 'oc_google_state';
export const GOOGLE_PENDING_COOKIE = 'oc_google_pending';
export const GOOGLE_COOKIE_PATH = '/api/auth/google';
export const STATE_LIFETIME_MS = 10 * 60_000;
export const PENDING_LIFETIME_MS = 15 * 60_000;

/** Google'a yönlendirmeden önce çerezde (şifreli) saklanan değerler. */
interface LoginRequest {
  state: string;
  nonce: string;
  codeVerifier: string;
  mode: 'login' | 'link';
  linkUserId: number;
  returnUrl: string | null;
  createdAt: number;
}

/** Google'dan doğrulanarak alınan kullanıcı bilgisi. */
export interface GoogleUser {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  createdAt: number;
}

/**
 * "Google ile giriş" (OpenID Connect, authorization code + PKCE). openid-client; ID token'ın imzası, iss, aud, exp ve
 * nonce alanlarını doğrular. state (CSRF'ye karşı), nonce ve PKCE doğrulayıcısı tarayıcıda şifreli bir çerezde
 * tutulur. Eşleştirme yalnızca Google'ın değişmeyen kimliği (sub) ile yapılır; e-postayla otomatik hesap bağlama yok.
 * Anahtarlar yoksa özellik kapalıdır.
 */
export class GoogleAuth {
  private configuration: Promise<client.Configuration> | null = null;

  constructor(
    private readonly config: Config,
    private readonly log: FastifyBaseLogger,
  ) {}

  get enabled(): boolean {
    return !!this.config.GOOGLE_CLIENT_ID && !!this.config.GOOGLE_CLIENT_SECRET;
  }

  /** Google Cloud Console'daki "izinli yönlendirme adresi" ile birebir aynı olmalı. */
  get redirectUri(): string {
    return new URL('/api/auth/google/callback', this.config.PUBLIC_URL).toString();
  }

  /** Giriş isteğini oluşturur: Google'ın adresi ve çereze yazılacak şifreli değer. */
  async start(mode: 'login' | 'link', linkUserId: number, returnUrl: string | null): Promise<{ url: string; cookie: string }> {
    const configuration = await this.getConfiguration();
    const request: LoginRequest = {
      state: client.randomState(),
      nonce: client.randomNonce(),
      codeVerifier: client.randomPKCECodeVerifier(),
      mode,
      linkUserId,
      returnUrl,
      createdAt: Date.now(),
    };
    const url = client.buildAuthorizationUrl(configuration, {
      redirect_uri: this.redirectUri,
      scope: 'openid email profile',
      state: request.state,
      nonce: request.nonce,
      code_challenge: await client.calculatePKCECodeChallenge(request.codeVerifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return { url: url.toString(), cookie: seal(request, this.config.COOKIE_SECRET, GOOGLE_STATE_COOKIE) };
  }

  /** Çerezdeki isteği çözer; yoksa, bozuksa veya süresi dolmuşsa null. */
  readRequest(cookie: string | undefined): LoginRequest | null {
    const request = unseal<LoginRequest>(cookie, this.config.COOKIE_SECRET, GOOGLE_STATE_COOKIE);
    if (!request || Date.now() - request.createdAt > STATE_LIFETIME_MS) return null;
    return request;
  }

  /** Google'ın geri dönüşünü doğrular (state dahil) ve kullanıcı bilgisini döndürür. Başarısızsa null. */
  async finish(callbackQuery: string, request: LoginRequest): Promise<GoogleUser | null> {
    try {
      const configuration = await this.getConfiguration();
      const currentUrl = new URL(this.redirectUri);
      currentUrl.search = callbackQuery;
      const tokens = await client.authorizationCodeGrant(configuration, currentUrl, {
        pkceCodeVerifier: request.codeVerifier,
        expectedState: request.state,
        expectedNonce: request.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims?.sub || claims.sub.length > 255) return null;
      return {
        sub: claims.sub,
        email: typeof claims.email === 'string' ? claims.email : null,
        emailVerified: claims.email_verified === true,
        name: typeof claims.name === 'string' ? claims.name : null,
        createdAt: Date.now(),
      };
    } catch (error) {
      // Gizli değerler, code ve token'lar günlüğe yazılmaz; yalnızca hatanın türü
      const e = error as { code?: string; error?: string; name?: string };
      this.log.warn(`Google girişi doğrulanamadı (${e.code ?? e.error ?? e.name ?? 'bilinmiyor'}).`);
      return null;
    }
  }

  sealPending(user: GoogleUser): string {
    return seal(user, this.config.COOKIE_SECRET, GOOGLE_PENDING_COOKIE);
  }

  readPending(cookie: string | undefined): GoogleUser | null {
    const user = unseal<GoogleUser>(cookie, this.config.COOKIE_SECRET, GOOGLE_PENDING_COOKIE);
    if (!user?.sub || Date.now() - user.createdAt > PENDING_LIFETIME_MS) return null;
    return user;
  }

  private getConfiguration(): Promise<client.Configuration> {
    this.configuration ??= client
      .discovery(new URL('https://accounts.google.com'), this.config.GOOGLE_CLIENT_ID!, this.config.GOOGLE_CLIENT_SECRET!)
      .catch((error: unknown) => {
        this.configuration = null; // bir sonraki istekte yeniden dene
        throw error;
      });
    return this.configuration;
  }
}

/** Girişten sonra dönülecek adres yalnızca bu sitedeki bir yol olabilir (açık yönlendirmeye karşı). */
export function safeReturnUrl(url: string | undefined | null): string | null {
  if (!url || url.length > 500 || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return null;
  return url;
}
