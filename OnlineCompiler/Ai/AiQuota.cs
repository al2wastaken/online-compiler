using System;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler.Ai
{
    /// <summary>
    /// Yapay zekâ token bütçesi için isteği yapanın kimliği ve bütçe işlemleri.
    ///
    /// Giriş yapmamış kullanıcı üç ayrı işaretle tanınır; bütçe, BUNLARDAN BİRİNE ait tüm kullanımların toplamıdır:
    ///   1. IP adresi    : sunucunun gördüğü adres (tarayıcı değiştiremez). IPv6'da /64 ön eki kullanılır, çünkü
    ///                     tek bir ev/telefon bağlantısı bu aralıktaki sayısız adresi kullanabilir.
    ///   2. Parmak izi   : tarayıcı ve cihaz özellikleri (Scripts/fingerprint.js) + istek başlıkları, sunucuda SHA-256.
    ///                     Gizli sekme, çerez silme veya aynı tarayıcıyla başka bir ağa geçince de aynı kalır.
    ///   3. Cihaz anahtarı: tarayıcıya verilen, JavaScript'in okuyamadığı (HttpOnly) rastgele çerez.
    /// Giriş yapmış kullanıcı yalnızca hesabıyla sayılır (son AiUserWindowHours saatte en fazla AiUserBudget birim).
    /// Bu sınıf HttpContext'ten bağımsız bir kopya olarak arka plandaki chat görevine de verilir.
    /// </summary>
    public class AiQuota
    {
        private const string DeviceCookieName = "oc_ai_device";
        private const int MaxFingerprintLength = 4000;
        private static readonly Regex DeviceTokenPattern = new Regex("^[0-9a-f]{32}$");

        public int? UserId { get; private set; }
        public string Ip { get; private set; }
        public string Fingerprint { get; private set; }
        public string Device { get; private set; }

        /// <summary>
        /// İstekten kimliği çıkarır. Giriş yapılmamışsa cihaz çerezi yoksa oluşturulur.
        /// fingerprintComponents: tarayıcının gönderdiği ham bileşenler (giriş yapmamış kullanıcıda zorunlu).
        /// </summary>
        public static AiQuota FromRequest(HttpContext context, string fingerprintComponents)
        {
            var quota = new AiQuota
            {
                UserId = CurrentUser.Id,
                Ip = NormalizeIp(ClientIp.Get(context.Request))
            };
            if (quota.UserId.HasValue)
                return quota;

            if (!string.IsNullOrWhiteSpace(fingerprintComponents) && fingerprintComponents.Length <= MaxFingerprintLength)
            {
                // Bileşenler tarayıcıdan gelir; istek başlıkları da eklenip sunucuda özetlenir
                string raw = fingerprintComponents + "|ua=" + context.Request.UserAgent +
                             "|al=" + context.Request.Headers["Accept-Language"];
                quota.Fingerprint = Sha256Hex(raw);
            }
            quota.Device = GetOrCreateDeviceToken(context);
            return quota;
        }

        /// <summary>Giriş yapmamış kullanıcı parmak izi göndermediyse (ör. tarayıcı dışı bir araç) hata mesajı.</summary>
        public string ValidationError
        {
            get
            {
                return !UserId.HasValue && Fingerprint == null
                    ? "Tarayıcı doğrulanamadı. Sayfayı yenileyip tekrar deneyin veya giriş yapın."
                    : null;
            }
        }

        public AiQuotaStatus GetStatus()
        {
            return AiUsageRepository.GetStatus(UserId, Ip, Fingerprint, Device);
        }

        /// <summary>Bir Gemini çağrısını bu kullanıcının bütçesine yazar.</summary>
        public void Record(string model, AiTokens tokens, int units)
        {
            AiUsageRepository.Record(UserId, Ip, Fingerprint, Device, model, tokens, units);
        }

        /// <summary>Bütçe bittiğinde kullanıcıya gösterilecek mesaj.</summary>
        public string LimitMessage(AiQuotaStatus status)
        {
            if (!UserId.HasValue)
                return "Giriş yapmadan kullanılabilecek deneme bütçesi bitti. Devam etmek için giriş yapın veya ücretsiz " +
                       "kayıt olun (her " + AiService.UserWindowHours + " saatte yenilenen daha büyük bir bütçe).";
            return "Son " + AiService.UserWindowHours + " saatteki yapay zekâ bütçenizi kullandınız. Yaklaşık " +
                   FormatDuration(status.ResetSeconds) + " sonra yer açılmaya başlar.";
        }

        internal static string FormatDuration(int seconds)
        {
            if (seconds < 3600)
                return Math.Max(1, (int)Math.Ceiling(seconds / 60.0)) + " dakika";
            return (int)Math.Ceiling(seconds / 3600.0) + " saat";
        }

        // ------------------------------------------------------------------

        /// <summary>
        /// IPv4 olduğu gibi; IPv4'e eşlenmiş IPv6 (::ffff:1.2.3.4) IPv4'e çevrilir; IPv6'nın ilk 64 biti alınır.
        /// </summary>
        internal static string NormalizeIp(string address)
        {
            IPAddress ip;
            if (!IPAddress.TryParse(address ?? "", out ip))
                return "?";
            if (ip.IsIPv4MappedToIPv6)
                ip = ip.MapToIPv4();
            if (ip.AddressFamily != AddressFamily.InterNetworkV6 || IPAddress.IsLoopback(ip))
                return ip.ToString();
            byte[] bytes = ip.GetAddressBytes();
            for (int i = 8; i < 16; i++)
                bytes[i] = 0;
            return new IPAddress(bytes) + "/64";
        }

        private static string GetOrCreateDeviceToken(HttpContext context)
        {
            HttpCookie cookie = context.Request.Cookies[DeviceCookieName];
            if (cookie != null && DeviceTokenPattern.IsMatch(cookie.Value ?? ""))
                return cookie.Value;

            string token = Guid.NewGuid().ToString("N");     // 32 hex karakter, rastgele
            context.Response.Cookies.Add(new HttpCookie(DeviceCookieName, token)
            {
                HttpOnly = true,                           // JavaScript okuyamaz/silemez
                Secure = context.Request.IsSecureConnection,
                SameSite = SameSiteMode.Lax,
                Expires = DateTime.UtcNow.AddYears(1)
            });
            return token;
        }

        private static string Sha256Hex(string text)
        {
            using (var sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(text));
                var builder = new StringBuilder(64);
                foreach (byte b in hash)
                    builder.Append(b.ToString("x2"));
                return builder.ToString();
            }
        }
    }
}
