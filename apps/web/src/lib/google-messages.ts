/** Sunucunun Google dönüşünde ?google=<kod> ile bildirdiği durumların metni. */
export function googleMessage(code: string | null): { text: string; ok: boolean } | null {
  switch (code) {
    case 'iptal':
      return { text: 'Google ile giriş iptal edildi.', ok: false };
    case 'sure':
      return { text: 'Google ile giriş isteğinin süresi doldu veya geçersiz. Lütfen tekrar deneyin.', ok: false };
    case 'hata':
      return { text: 'Google ile giriş şu anda yapılamadı. Lütfen tekrar deneyin.', ok: false };
    case 'cok':
      return { text: 'Çok fazla giriş denemesi. Birkaç dakika sonra tekrar deneyin.', ok: false };
    case 'dogrulanmamis':
      return { text: 'Google hesabınızın e-posta adresi doğrulanmamış; bu hesapla kayıt olunamaz.', ok: false };
    case 'baskasi':
      return { text: 'Bu Google hesabı başka bir kullanıcıya bağlı.', ok: false };
    case 'zaten':
      return { text: 'Hesabınıza zaten bir Google hesabı bağlı.', ok: false };
    case 'baglandi':
      return { text: 'Google hesabınız bağlandı. Artık "Google ile devam et" ile giriş yapabilirsiniz.', ok: true };
    default:
      return null;
  }
}
