using System;
using System.Data.SqlClient;
using System.Security.Principal;
using System.Web;
using System.Web.Caching;
using System.Web.Security;
using OnlineCompiler.Data;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// Giriş yapmış kullanıcının bilgileri ve oturum yönetimi.
    ///
    /// Giriş çerezi (Forms Authentication) ASP.NET tarafından şifrelenir ve imzalanır. UserData alanında
    /// "kullanıcıId|oturumAnahtarı" taşınır. Oturum anahtarı veritabanındaki Oturumlar tablosunda da tutulur ve
    /// her istekte kontrol edilir (ValidateSession). Çıkışta satır silinir: böylece eski veya çalınmış bir çerez,
    /// süresi dolmadan da hemen geçersiz olur. (Forms Authentication tek başına bunu yapmaz; çerez süresi dolana
    /// kadar geçerli kalır.)
    /// </summary>
    public static class CurrentUser
    {
        // Her istekte veritabanına gitmemek için geçerli oturumlar kısa süre bellekte tutulur.
        // Çıkışta önbellekten de silindiği için çıkış hemen etkili olur.
        private static readonly TimeSpan ValidationCacheTime = TimeSpan.FromSeconds(60);

        /// <summary>Yeni oturum açar ve giriş çerezini oluşturur.</summary>
        public static void SignIn(int userId, string username)
        {
            HttpContext context = HttpContext.Current;
            string token = SessionRepository.Create(userId);

            DateTime now = DateTime.Now;
            var ticket = new FormsAuthenticationTicket(1, username, now, now.Add(FormsAuthentication.Timeout),
                false, userId + "|" + token, FormsAuthentication.FormsCookiePath);

            var cookie = new HttpCookie(FormsAuthentication.FormsCookieName, FormsAuthentication.Encrypt(ticket))
            {
                HttpOnly = true,                                   // JavaScript okuyamaz (XSS ile çalınamaz)
                Secure = FormsAuthentication.RequireSSL || context.Request.IsSecureConnection,   // HTTPS'te yalnızca şifreli bağlantıda gönderilir
                SameSite = SameSiteMode.Lax,                       // başka sitelerden gelen POST isteklerine eklenmez
                Path = FormsAuthentication.FormsCookiePath
            };
            context.Response.Cookies.Add(cookie);
        }

        /// <summary>Oturumu veritabanından siler ve çerezi temizler (çıkış).</summary>
        public static void SignOut()
        {
            string token = SessionToken;
            if (token != null)
            {
                try
                {
                    SessionRepository.Delete(token);
                }
                catch (SqlException)
                {
                    // Veritabanına ulaşılamasa da çerez silinir
                }
                HttpRuntime.Cache.Remove(CacheKey(token));
            }
            FormsAuthentication.SignOut();
        }

        /// <summary>
        /// Global.asax her istekte çağırır: çerezdeki oturum veritabanında yoksa (çıkış yapılmış, süresi dolmuş
        /// veya eski biçimde bir çerez) kullanıcı giriş yapmamış sayılır ve çerez silinir.
        /// </summary>
        public static void ValidateSession(HttpContext context)
        {
            var identity = context.User == null ? null : context.User.Identity as FormsIdentity;
            if (identity == null || !identity.IsAuthenticated)
                return;

            int userId;
            string token;
            bool? valid = TryParse(identity.Ticket.UserData, out userId, out token) ? IsValidCached(userId, token) : false;
            if (valid == true)
                return;

            // Bu istek için giriş yapılmamış say
            context.User = new GenericPrincipal(new GenericIdentity(""), new string[0]);
            // Oturum kesin olarak geçersizse çerezi de sil. Veritabanına o an ulaşılamadıysa (null) silme:
            // kısa bir kesinti herkesin oturumunu kapatmasın.
            if (valid == false)
                FormsAuthentication.SignOut();
        }

        /// <summary>Giriş yapılmışsa kullanıcı Id'si, yapılmamışsa null.</summary>
        public static int? Id
        {
            get
            {
                int id;
                string token;
                return TryParse(UserData, out id, out token) ? id : (int?)null;
            }
        }

        public static string Name
        {
            get
            {
                HttpContext context = HttpContext.Current;
                return context != null && context.Request.IsAuthenticated ? context.User.Identity.Name : null;
            }
        }

        /// <summary>Bu oturumun anahtar özeti (şifre değişince diğer oturumları kapatırken bu oturum korunur).</summary>
        public static string CurrentSessionDigest
        {
            get
            {
                string token = SessionToken;
                return token == null ? null : SessionRepository.Digest(token);
            }
        }

        private static string SessionToken
        {
            get
            {
                int id;
                string token;
                return TryParse(UserData, out id, out token) ? token : null;
            }
        }

        private static string UserData
        {
            get
            {
                HttpContext context = HttpContext.Current;
                if (context == null || !context.Request.IsAuthenticated)
                    return null;
                var identity = context.User.Identity as FormsIdentity;
                return identity == null ? null : identity.Ticket.UserData;
            }
        }

        private static bool TryParse(string userData, out int userId, out string token)
        {
            userId = 0;
            token = null;
            string[] parts = (userData ?? "").Split('|');
            if (parts.Length != 2 || parts[1].Length != 64 || !int.TryParse(parts[0], out userId))
                return false;
            token = parts[1];
            return true;
        }

        /// <summary>true: geçerli, false: geçersiz, null: veritabanına ulaşılamadığı için bilinmiyor.</summary>
        private static bool? IsValidCached(int userId, string token)
        {
            string key = CacheKey(token);
            if (HttpRuntime.Cache[key] is int && (int)HttpRuntime.Cache[key] == userId)
                return true;
            bool valid;
            try
            {
                valid = SessionRepository.IsValid(userId, token);
            }
            catch (SqlException)
            {
                return null;    // doğrulanamadı: bu istek girişsiz sayılır ama çerez silinmez
            }
            if (valid)
                HttpRuntime.Cache.Insert(key, userId, null, DateTime.UtcNow.Add(ValidationCacheTime), Cache.NoSlidingExpiration);
            return valid;
        }

        /// <summary>
        /// Veritabanından silinen bir oturumu (anahtar özetiyle) doğrulama önbelleğinden de çıkarır. Bunu yapmazsak
        /// şifre değiştirme / sıfırlama / hesap silme sonrasında kapatılan oturumlar önbellek süresi (60 sn) boyunca
        /// geçerli sayılmaya devam ederdi.
        /// </summary>
        public static void ForgetSession(string tokenDigest)
        {
            HttpRuntime.Cache.Remove("oturum:" + tokenDigest);
        }

        private static string CacheKey(string token)
        {
            return "oturum:" + SessionRepository.Digest(token);
        }
    }
}
