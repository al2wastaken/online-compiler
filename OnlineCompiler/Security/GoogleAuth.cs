using System;
using System.Collections.Generic;
using System.Configuration;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Web;
using System.Web.Script.Serialization;
using System.Web.Security;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// "Google ile giriş" (OAuth 2.0 / OpenID Connect, authorization code akışı). GoogleLogin.ashx bunu kullanır.
    ///
    /// Akış:
    ///   1. Tarayıcı Google'a yönlendirilir. Yanında rastgele "state" (CSRF'ye karşı), "nonce" (ID token'ın bu isteğe ait
    ///      olduğunu doğrulamak için) ve PKCE "code_challenge" (S256) gönderilir. Bu üç değerin gizli yarıları tarayıcıda
    ///      şifreli ve imzalı (MachineKey) bir çerezde tutulur.
    ///   2. Google kullanıcıyı ?code=...&amp;state=... ile geri yollar. state çerezdekiyle aynı olmalıdır; değilse başka bir
    ///      sitenin başlattığı bir giriş isteğidir ve reddedilir.
    ///   3. code SUNUCUDAN Google'ın token adresine gönderilir (client_secret ve PKCE code_verifier ile) ve ID token alınır.
    ///      ID token doğrudan Google'dan HTTPS ile alındığı için imzası ayrıca doğrulanmaz (OpenID Connect Core 3.1.3.7);
    ///      ama içindeki iss, aud, exp ve nonce alanları kontrol edilir.
    ///
    /// Anahtarlar (GoogleClientId, GoogleClientSecret) yalnızca Secrets.config'te durur; yoksa özellik kapalıdır ve
    /// "Google ile devam et" düğmeleri gösterilmez. Gizli değerler, code ve token'lar günlüğe yazılmaz.
    /// </summary>
    public static class GoogleAuth
    {
        private const string AuthorizeUrl = "https://accounts.google.com/o/oauth2/v2/auth";
        private const string TokenUrl = "https://oauth2.googleapis.com/token";
        private const int TimeoutMs = 15000;

        private const string StateCookie = "oc-google-istek";      // 1. adımın gizli değerleri
        private const string PendingCookie = "oc-google-yeni";     // hesabı olmayan kullanıcının doğrulanmış Google kimliği
        private static readonly TimeSpan StateLifetime = TimeSpan.FromMinutes(10);
        private static readonly TimeSpan PendingLifetime = TimeSpan.FromMinutes(15);

        public static string ClientId
        {
            get { return (ConfigurationManager.AppSettings["GoogleClientId"] ?? "").Trim(); }
        }

        private static string ClientSecret
        {
            get { return (ConfigurationManager.AppSettings["GoogleClientSecret"] ?? "").Trim(); }
        }

        /// <summary>İki anahtar da girilmişse (örnek dosyadaki "BURAYA-..." değerleri sayılmaz) Google girişi açıktır.</summary>
        public static bool Enabled
        {
            get
            {
                return ClientId.Length > 0 && ClientSecret.Length > 0 &&
                       !ClientId.StartsWith("BURAYA", StringComparison.Ordinal) &&
                       !ClientSecret.StartsWith("BURAYA", StringComparison.Ordinal);
            }
        }

        /// <summary>
        /// Google'ın geri döneceği adres. Google Cloud Console'daki "izinli yönlendirme adresleri" listesindekiyle
        /// birebir aynı olmalıdır. Sunucuda kurulum script'i web.config'e GoogleRedirectUri olarak yazar
        /// (https://compiler.al2.dev/GoogleLogin.ashx): Cloudflare arkasında isteğin adresine güvenmek yerine sabit değer
        /// kullanılır. Boşsa (geliştirme) isteğin kendi adresinden üretilir: http://localhost:8090/GoogleLogin.ashx
        /// </summary>
        public static string RedirectUri(HttpRequest request)
        {
            string configured = (ConfigurationManager.AppSettings["GoogleRedirectUri"] ?? "").Trim();
            if (configured.Length > 0)
                return configured;
            return request.Url.GetLeftPart(UriPartial.Authority) + VirtualPathUtility.ToAbsolute("~/GoogleLogin.ashx");
        }

        // ------------------------------------------------------------------
        // 1. adım: Google'a yönlendirme
        // ------------------------------------------------------------------

        /// <summary>1. adımda saklanan gizli değerler (çerezde şifreli durur).</summary>
        public class LoginRequest
        {
            public string State { get; set; }
            public string Nonce { get; set; }
            public string CodeVerifier { get; set; }
            public string Mode { get; set; }        // "login" veya "link" (Hesabım'dan bağlama)
            public int LinkUserId { get; set; }     // bağlamada isteği başlatan kullanıcı
            public string ReturnUrl { get; set; }   // girişten sonra dönülecek (aynı sitedeki) adres
            public long CreatedTicks { get; set; }
        }

        /// <summary>Yeni bir giriş isteği oluşturur, çerezine yazar ve Google'ın giriş adresini döndürür.</summary>
        public static string StartLogin(HttpContext context, string mode, int linkUserId, string returnUrl)
        {
            var login = new LoginRequest
            {
                State = RandomText(32),
                Nonce = RandomText(32),
                CodeVerifier = RandomText(32),   // 43 karakter (PKCE: 43-128 karakter olmalı)
                Mode = mode,
                LinkUserId = linkUserId,
                ReturnUrl = returnUrl,
                CreatedTicks = DateTime.UtcNow.Ticks
            };
            WriteCookie(context, StateCookie, login, StateLifetime);

            // PKCE: Google'a doğrulayıcının kendisi değil SHA-256 özeti gider. code ele geçirilse bile doğrulayıcıyı
            // bilmeyen biri onu token'a çeviremez.
            string challenge;
            using (var sha = SHA256.Create())
                challenge = Base64Url(sha.ComputeHash(Encoding.ASCII.GetBytes(login.CodeVerifier)));

            return AuthorizeUrl +
                   "?client_id=" + Uri.EscapeDataString(ClientId) +
                   "&redirect_uri=" + Uri.EscapeDataString(RedirectUri(context.Request)) +
                   "&response_type=code" +
                   "&scope=" + Uri.EscapeDataString("openid email profile") +
                   "&state=" + login.State +
                   "&nonce=" + login.Nonce +
                   "&code_challenge=" + challenge +
                   "&code_challenge_method=S256" +
                   "&prompt=select_account";
        }

        /// <summary>
        /// Geri dönüşte çerezdeki isteği okur ve çerezi siler (her istek yalnızca bir kez kullanılabilir).
        /// Çerez yoksa, bozuksa, süresi dolmuşsa veya state eşleşmiyorsa null döner.
        /// </summary>
        public static LoginRequest TakeLoginRequest(HttpContext context, string state)
        {
            var login = ReadCookie<LoginRequest>(context, StateCookie);
            DeleteCookie(context, StateCookie);
            if (login == null || login.State == null || state == null)
                return null;
            if (DateTime.UtcNow - new DateTime(login.CreatedTicks, DateTimeKind.Utc) > StateLifetime)
                return null;
            return FixedTimeEquals(login.State, state) ? login : null;
        }

        // ------------------------------------------------------------------
        // 3. adım: code → ID token → kullanıcı bilgisi
        // ------------------------------------------------------------------

        /// <summary>Google'dan doğrulanarak alınan kullanıcı bilgisi.</summary>
        public class GoogleUser
        {
            public string Sub { get; set; }          // Google hesabının değişmeyen kimliği
            public string Email { get; set; }
            public bool EmailVerified { get; set; }
            public string Name { get; set; }
            public long CreatedTicks { get; set; }   // "bekleyen kayıt" çerezinin süresi için
        }

        /// <summary>
        /// code'u token'a çevirir ve ID token'ı doğrular. Başarısızsa null döner (ayrıntı günlüğe yazılır, gizli değerler
        /// hariç).
        /// </summary>
        public static GoogleUser ExchangeCode(HttpRequest request, string code, LoginRequest login)
        {
            string body =
                "code=" + Uri.EscapeDataString(code) +
                "&client_id=" + Uri.EscapeDataString(ClientId) +
                "&client_secret=" + Uri.EscapeDataString(ClientSecret) +
                "&redirect_uri=" + Uri.EscapeDataString(RedirectUri(request)) +
                "&grant_type=authorization_code" +
                "&code_verifier=" + Uri.EscapeDataString(login.CodeVerifier);

            var http = (HttpWebRequest)WebRequest.Create(TokenUrl);
            http.Method = "POST";
            http.ContentType = "application/x-www-form-urlencoded";
            http.Timeout = TimeoutMs;
            http.ReadWriteTimeout = TimeoutMs;

            int status;
            string responseText;
            try
            {
                byte[] bytes = Encoding.ASCII.GetBytes(body);
                using (Stream stream = http.GetRequestStream())
                    stream.Write(bytes, 0, bytes.Length);
                using (var response = (HttpWebResponse)http.GetResponse())
                {
                    status = (int)response.StatusCode;
                    responseText = ReadAll(response);
                }
            }
            catch (WebException ex)
            {
                var response = ex.Response as HttpWebResponse;
                if (response == null)
                {
                    Log.Warn("Google girişi: token adresine bağlanılamadı (" + ex.Status + ").");
                    return null;
                }
                using (response)
                {
                    status = (int)response.StatusCode;
                    responseText = ReadAll(response);
                }
            }

            var serializer = new JavaScriptSerializer();
            Dictionary<string, object> tokenResponse;
            try
            {
                tokenResponse = serializer.Deserialize<Dictionary<string, object>>(responseText);
            }
            catch (ArgumentException)
            {
                tokenResponse = null;
            }
            if (status != 200 || tokenResponse == null || !(tokenResponse.ContainsKey("id_token")))
            {
                // Google'ın hata kodu (ör. invalid_grant) gizli değildir; cevabın geri kalanı yazılmaz.
                object error = null;
                if (tokenResponse != null)
                    tokenResponse.TryGetValue("error", out error);
                Log.Warn("Google girişi: token alınamadı (HTTP " + status + ", " + (error ?? "?") + ").");
                return null;
            }

            Dictionary<string, object> claims = ReadJwtPayload(tokenResponse["id_token"] as string, serializer);
            string problem = CheckClaims(claims, login.Nonce);
            if (problem != null)
            {
                Log.Warn("Google girişi: ID token reddedildi (" + problem + ").");
                return null;
            }

            return new GoogleUser
            {
                Sub = (string)claims["sub"],
                Email = claims.ContainsKey("email") ? claims["email"] as string : null,
                EmailVerified = claims.ContainsKey("email_verified") &&
                                string.Equals(Convert.ToString(claims["email_verified"]), "true", StringComparison.OrdinalIgnoreCase),
                Name = claims.ContainsKey("name") ? claims["name"] as string : null,
                CreatedTicks = DateTime.UtcNow.Ticks
            };
        }

        /// <summary>ID token alanlarını kontrol eder. Sorun yoksa null, varsa kısa açıklama (günlük için).</summary>
        private static string CheckClaims(Dictionary<string, object> claims, string expectedNonce)
        {
            if (claims == null)
                return "okunamadı";
            object iss, aud, exp, nonce, sub;
            claims.TryGetValue("iss", out iss);
            claims.TryGetValue("aud", out aud);
            claims.TryGetValue("exp", out exp);
            claims.TryGetValue("nonce", out nonce);
            claims.TryGetValue("sub", out sub);

            // Token'ı Google vermiş olmalı, BİZİM uygulamamız için verilmiş olmalı (başka bir sitenin token'ı değil),
            // süresi dolmamış olmalı ve bu giriş isteğine ait olmalı (nonce).
            if (!"https://accounts.google.com".Equals(iss) && !"accounts.google.com".Equals(iss))
                return "iss";
            if (!ClientId.Equals(aud as string, StringComparison.Ordinal))
                return "aud";
            long expSeconds;
            if (exp == null || !long.TryParse(Convert.ToString(exp), out expSeconds) ||
                DateTimeOffset.FromUnixTimeSeconds(expSeconds) < DateTimeOffset.UtcNow.AddMinutes(-2))
                return "exp";
            if (!(nonce is string) || !FixedTimeEquals((string)nonce, expectedNonce))
                return "nonce";
            string subText = sub as string;
            if (string.IsNullOrEmpty(subText) || subText.Length > 255)
                return "sub";
            return null;
        }

        /// <summary>JWT'nin orta kısmını (base64url JSON) okur.</summary>
        private static Dictionary<string, object> ReadJwtPayload(string jwt, JavaScriptSerializer serializer)
        {
            string[] parts = (jwt ?? "").Split('.');
            if (parts.Length != 3)
                return null;
            try
            {
                string json = Encoding.UTF8.GetString(FromBase64Url(parts[1]));
                return serializer.Deserialize<Dictionary<string, object>>(json);
            }
            catch (Exception ex) when (ex is FormatException || ex is ArgumentException)
            {
                return null;
            }
        }

        // ------------------------------------------------------------------
        // Henüz hesabı olmayan Google kullanıcısı (GoogleKayit.aspx)
        // ------------------------------------------------------------------

        /// <summary>Doğrulanmış Google kimliğini kısa süreliğine (kullanıcı adı ve şifre seçilene kadar) saklar.</summary>
        public static void SavePending(HttpContext context, GoogleUser user)
        {
            WriteCookie(context, PendingCookie, user, PendingLifetime);
        }

        /// <summary>Bekleyen Google kimliği; yoksa veya süresi dolduysa null.</summary>
        public static GoogleUser ReadPending(HttpContext context)
        {
            var user = ReadCookie<GoogleUser>(context, PendingCookie);
            if (user == null || string.IsNullOrEmpty(user.Sub))
                return null;
            if (DateTime.UtcNow - new DateTime(user.CreatedTicks, DateTimeKind.Utc) > PendingLifetime)
                return null;
            return user;
        }

        public static void ClearPending(HttpContext context)
        {
            DeleteCookie(context, PendingCookie);
        }

        /// <summary>GoogleLogin.ashx'in sayfalara ?google=kod ile bildirdiği durumların kullanıcıya gösterilecek metni.</summary>
        public static string MessageFor(string code)
        {
            switch (code)
            {
                case "iptal": return "Google ile giriş iptal edildi.";
                case "sure": return "Google ile giriş isteğinin süresi doldu veya geçersiz. Lütfen tekrar deneyin.";
                case "hata": return "Google ile giriş şu anda yapılamadı. Lütfen tekrar deneyin.";
                case "cok": return "Çok fazla giriş denemesi. Birkaç dakika sonra tekrar deneyin.";
                case "dogrulanmamis": return "Google hesabınızın e-posta adresi doğrulanmamış; bu hesapla kayıt olunamaz.";
                case "baskasi": return "Bu Google hesabı başka bir kullanıcıya bağlı.";
                case "zaten": return "Hesabınıza zaten bir Google hesabı bağlı.";
                case "baglandi": return "Google hesabınız bağlandı. Artık \"Google ile devam et\" ile giriş yapabilirsiniz.";
                default: return null;
            }
        }

        /// <summary>
        /// Giriş ve kayıt sayfalarındaki "Google ile devam et" düğmesi (Turnstile.WidgetHtml gibi). Google girişi
        /// kapalıysa boş. Sayfaya ReturnUrl ile gelindiyse Google dönüşünden sonra da oraya gidilir.
        /// </summary>
        public static string ButtonHtml(HttpRequest request)
        {
            if (!Enabled)
                return "";
            string href = VirtualPathUtility.ToAbsolute("~/GoogleLogin.ashx");
            string returnUrl = SafeReturnUrl(request.QueryString["ReturnUrl"]);
            if (returnUrl != null)
                href += "?ReturnUrl=" + Uri.EscapeDataString(returnUrl);
            // Google'ın standart "G" logosu (marka kurallarına uygun, değiştirilmeden)
            const string logo =
                "<svg width=\"18\" height=\"18\" viewBox=\"0 0 48 48\" aria-hidden=\"true\">" +
                "<path fill=\"#EA4335\" d=\"M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z\"/>" +
                "<path fill=\"#4285F4\" d=\"M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z\"/>" +
                "<path fill=\"#FBBC05\" d=\"M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z\"/>" +
                "<path fill=\"#34A853\" d=\"M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z\"/>" +
                "</svg>";
            return "<a class=\"btn btn-ghost w-100 btn-google\" href=\"" + HttpUtility.HtmlAttributeEncode(href) + "\">" +
                   logo + "<span>Google ile devam et</span></a>" +
                   "<div class=\"auth-divider\"><span>veya</span></div>";
        }

        // ------------------------------------------------------------------
        // Yardımcılar
        // ------------------------------------------------------------------

        /// <summary>Girişten sonra dönülecek adres yalnızca bu sitedeki bir yol olabilir (açık yönlendirmeye karşı).</summary>
        public static string SafeReturnUrl(string url)
        {
            if (string.IsNullOrEmpty(url) || url.Length > 500 || !url.StartsWith("/", StringComparison.Ordinal) ||
                url.StartsWith("//", StringComparison.Ordinal) || url.StartsWith("/\\", StringComparison.Ordinal))
                return null;
            return url;
        }

        private static void WriteCookie(HttpContext context, string name, object value, TimeSpan lifetime)
        {
            byte[] plain = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(value));
            // MachineKey.Protect: şifreler ve imzalar; kullanıcı içeriği okuyamaz da değiştiremez de
            byte[] protectedBytes = MachineKey.Protect(plain, "GoogleAuth", name);
            context.Response.Cookies.Add(new HttpCookie(name, Base64Url(protectedBytes))
            {
                HttpOnly = true,
                Secure = FormsAuthentication.RequireSSL || context.Request.IsSecureConnection,
                // Lax: Google'dan dönen (üst seviye GET) yönlendirmede çerez gönderilir, başka sitelerin POST'larında gönderilmez
                SameSite = SameSiteMode.Lax,
                Path = "/",
                Expires = DateTime.Now.Add(lifetime)
            });
        }

        private static T ReadCookie<T>(HttpContext context, string name) where T : class
        {
            HttpCookie cookie = context.Request.Cookies[name];
            if (cookie == null || string.IsNullOrEmpty(cookie.Value))
                return null;
            try
            {
                byte[] plain = MachineKey.Unprotect(FromBase64Url(cookie.Value), "GoogleAuth", name);
                return new JavaScriptSerializer().Deserialize<T>(Encoding.UTF8.GetString(plain));
            }
            catch (Exception ex) when (ex is CryptographicException || ex is FormatException || ex is ArgumentException ||
                                       ex is InvalidOperationException)
            {
                return null;   // değiştirilmiş veya eski bir çerez
            }
        }

        private static void DeleteCookie(HttpContext context, string name)
        {
            if (context.Request.Cookies[name] == null)
                return;
            context.Response.Cookies.Add(new HttpCookie(name, "")
            {
                HttpOnly = true,
                Secure = FormsAuthentication.RequireSSL || context.Request.IsSecureConnection,
                Path = "/",
                Expires = DateTime.Now.AddDays(-1)
            });
        }

        /// <summary>Kriptografik olarak rastgele, URL'de güvenle taşınabilen metin.</summary>
        private static string RandomText(int byteCount)
        {
            var bytes = new byte[byteCount];
            using (var rng = RandomNumberGenerator.Create())
                rng.GetBytes(bytes);
            return Base64Url(bytes);
        }

        /// <summary>Karşılaştırma süresi, eşleşen karakter sayısını ele vermesin.</summary>
        private static bool FixedTimeEquals(string a, string b)
        {
            if (a == null || b == null || a.Length != b.Length)
                return false;
            int diff = 0;
            for (int i = 0; i < a.Length; i++)
                diff |= a[i] ^ b[i];
            return diff == 0;
        }

        private static string Base64Url(byte[] bytes)
        {
            return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        }

        private static byte[] FromBase64Url(string text)
        {
            string base64 = text.Replace('-', '+').Replace('_', '/');
            switch (base64.Length % 4)
            {
                case 2: base64 += "=="; break;
                case 3: base64 += "="; break;
            }
            return Convert.FromBase64String(base64);
        }

        private static string ReadAll(HttpWebResponse response)
        {
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                return reader.ReadToEnd();
        }
    }
}
