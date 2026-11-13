using System;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web;
using System.Web.Caching;
using OnlineCompiler.Data;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// E-posta koduyla şifre sıfırlama ("Şifremi unuttum") ve şifre değiştirme (giriş yapmış kullanıcı da aynı yoldan
    /// geçer; mevcut şifre yeterli sayılmaz). Sayfası SifremiUnuttum.aspx'tir. Adımlar:
    ///
    ///   1. Kod isteme: 6 haneli kod hesabın DOĞRULANMIŞ e-posta adresine gönderilir (15 dk, en fazla 5 deneme).
    ///      Giriş yapılmamışsa adres kullanıcıdan alınır; adres kayıtlı olsun olmasın aynı cevap verilir, bekleme ve
    ///      saatlik sınır da adres başına tutulur. Böylece bu sayfadan bir adresin kayıtlı olup olmadığı anlaşılamaz.
    ///   2. Kod doğrulama: kod doğruysa silinir ve yerine 32 baytlık rastgele bir jeton verilir (15 dk). Veritabanında
    ///      jetonun yalnızca SHA-256 özeti tutulur; jeton sayfada (ViewState) taşınır.
    ///   3. Yeni şifre: jetonla yazılır (AccountRepository.ResetPassword). Kullanıcının bütün oturumları kapatılır ve
    ///      bu tarayıcıda yeni bir oturum (yeni oturum anahtarı) açılır; diğer cihazlar yeniden giriş yapmak zorunda kalır.
    ///
    /// E-posta doğrulama kodlarından (EmailVerification, EpostaKodlari) ayrı bir tablo kullanılır: biri diğerinin yerine
    /// geçemez. SMTP ayarlı değilse geliştirmede kod uygulama günlüğüne yazılır, yayında hata gösterilir.
    /// </summary>
    public static class PasswordReset
    {
        public const int CodeMinutes = 15;
        public const int TokenMinutes = 15;
        public const int MaxAttempts = 5;
        public const int ResendSeconds = 60;
        public const int MinPasswordLength = 8;
        public const int MaxPasswordLength = 128;

        private const int CodeIterations = 100000;   // EmailVerification ile aynı gerekçe: kısa ömürlü, deneme sınırlı kod
        private static readonly byte[] DummySalt = new byte[16];

        /// <summary>
        /// Giriş yapmamış kullanıcı için kod ister. Adres kayıtlı ve doğrulanmışsa kod gönderilir; değilse hiçbir şey
        /// gönderilmez ama aynı cevap (null) döner. Hata varsa kullanıcıya gösterilecek mesaj döner.
        /// </summary>
        public static string RequestCode(string email, out bool loggedOnly)
        {
            loggedOnly = false;
            string error = CheckSendLimits(email);
            if (error != null)
                return error;

            PasswordResetRepository.UserRef user = PasswordResetRepository.FindByVerifiedEmail(email);
            if (user == null)
            {
                Log.Info("Şifre sıfırlama kodu istendi ama adres kayıtlı/doğrulanmış değil; kod gönderilmedi.");
                loggedOnly = !Mailer.Configured;
                return null;
            }
            return Send(user.Id, email, out loggedOnly);
        }

        /// <summary>Giriş yapmış kullanıcının kendi doğrulanmış adresine kod gönderir.</summary>
        public static string RequestCodeForUser(int userId, string email, out bool loggedOnly)
        {
            loggedOnly = false;
            string error = CheckSendLimits(email);
            return error ?? Send(userId, email, out loggedOnly);
        }

        /// <summary>
        /// Kodu kontrol eder. Doğruysa jeton döner (sonraki adımda yeni şifreyle birlikte verilir) ve error null olur.
        /// detailed = false (giriş yapılmamış) iken hatalar tek bir mesajla verilir; kalan deneme sayısı gibi bilgiler
        /// adresin kayıtlı olup olmadığını ele vermesin.
        /// </summary>
        public static string CheckCode(string email, string input, bool detailed, out string error)
        {
            error = null;
            const string generic = "Kod hatalı veya süresi dolmuş. Gerekirse \"Yeni kod iste\" ile yeni kod isteyin.";
            string digits = Regex.Replace(input ?? "", @"\s", "");

            PasswordResetRepository.UserRef user = PasswordResetRepository.FindByVerifiedEmail(email);
            PasswordResetRepository.Pending pending = user == null ? null : PasswordResetRepository.Get(user.Id);
            if (pending == null || pending.CodeHash == null || pending.Email != email)
            {
                PasswordHasher.Hash(digits, DummySalt, CodeIterations);   // kayıtlı adresle aynı sürede cevap ver
                error = detailed ? "Geçerli bir kod yok. \"Yeni kod iste\" ile yeni kod isteyin." : generic;
                return null;
            }
            if (pending.ExpiresUtc <= DateTime.UtcNow)
            {
                PasswordResetRepository.Delete(user.Id);
                error = detailed ? "Kodun süresi doldu (" + CodeMinutes + " dakika). Yeni kod isteyin." : generic;
                return null;
            }

            // Önce deneme hakkı ayrılır, sonra kod kontrol edilir
            int? attempt = PasswordResetRepository.TakeAttempt(user.Id, MaxAttempts);
            if (attempt == null)
            {
                PasswordResetRepository.Delete(user.Id);
                error = detailed ? "Bu kod için çok fazla hatalı deneme yapıldı. Yeni kod isteyin." : generic;
                return null;
            }

            bool correct = Regex.IsMatch(digits, @"^\d{6}$") &&
                           PasswordHasher.Verify(digits, pending.CodeSalt, CodeIterations, pending.CodeHash);
            if (!correct)
            {
                int left = MaxAttempts - attempt.Value;
                if (left <= 0)
                    PasswordResetRepository.Delete(user.Id);
                error = !detailed ? generic
                    : left <= 0 ? "Kod hatalı. Deneme hakkınız bitti; yeni kod isteyin."
                    : "Kod hatalı. Kalan deneme: " + left + ".";
                return null;
            }

            string token = NewToken();
            if (!PasswordResetRepository.ExchangeCodeForToken(user.Id, SessionRepository.Digest(token),
                    DateTime.UtcNow.AddMinutes(TokenMinutes)))
            {
                error = detailed ? "Bu kod zaten kullanıldı. Yeni kod isteyin." : generic;
                return null;
            }
            Log.Info("Şifre sıfırlama kodu doğrulandı (kullanıcı " + user.Id + ").");
            return token;
        }

        /// <summary>
        /// Yeni şifreyi yazar, kullanıcının tüm oturumlarını kapatır ve bu tarayıcıda yeni bir oturum açar.
        /// Başarılıysa null, değilse hata mesajı döner.
        /// </summary>
        public static string Reset(string email, string token, string newPassword)
        {
            if (newPassword.Length < MinPasswordLength || newPassword.Length > MaxPasswordLength)
                return "Şifre " + MinPasswordLength + "-" + MaxPasswordLength + " karakter olmalı.";

            PasswordResetRepository.UserRef user = PasswordResetRepository.FindByVerifiedEmail(email ?? "");
            if (user == null || string.IsNullOrEmpty(token) ||
                !AccountRepository.ResetPassword(user.Id, SessionRepository.Digest(token), newPassword))
                return "Doğrulamanın süresi doldu (" + TokenMinutes + " dakika) veya geçersiz. Baştan yeni kod isteyin.";

            Log.Info("Şifre e-posta koduyla değiştirildi; tüm oturumlar kapatıldı (kullanıcı " + user.Id + ").");
            RunnerService.LoginFailLimiter.Reset("login:" + user.Username.ToLowerInvariant());

            // Bu tarayıcının eski çerezi artık geçersiz (oturumu silindi); yeni anahtarla yeni oturum açılır
            CurrentUser.SignIn(user.Id, user.Username);
            return null;
        }

        /// <summary>
        /// Adres başına bekleme (60 sn) ve saatlik gönderim sınırı. Adres kayıtlı olsun olmasın aynı şekilde uygulanır.
        /// </summary>
        private static string CheckSendLimits(string email)
        {
            if (!Mailer.Configured && !EmailVerification.IsDevelopment)
            {
                Log.Error("Şifre sıfırlama kodu gönderilemedi: SMTP ayarlı değil (Secrets.config: SmtpHost, SmtpFrom).");
                return "E-posta gönderilemiyor: sunucuda e-posta (SMTP) ayarları yapılmamış. Lütfen site yöneticisine bildirin.";
            }

            string waitKey = "sifre-bekle:" + email;
            object last = HttpRuntime.Cache[waitKey];
            if (last is DateTime)
            {
                double wait = ResendSeconds - (DateTime.UtcNow - (DateTime)last).TotalSeconds;
                if (wait > 0)
                    return "Yeni kod istemek için " + Math.Ceiling(wait) + " saniye bekleyin.";
            }

            TimeSpan retryAfter;
            if (!RunnerService.EmailSendLimiter.TryAcquire("sifre:" + email, out retryAfter))
                return "Çok fazla kod istendi. " + Math.Ceiling(retryAfter.TotalMinutes) + " dakika sonra tekrar deneyin.";

            HttpRuntime.Cache.Insert(waitKey, DateTime.UtcNow, null, DateTime.UtcNow.AddSeconds(ResendSeconds),
                Cache.NoSlidingExpiration);
            return null;
        }

        private static string Send(int userId, string email, out bool loggedOnly)
        {
            loggedOnly = false;
            string code = EmailVerification.NewCode();
            byte[] salt = PasswordHasher.CreateSalt();
            DateTime now = DateTime.UtcNow;
            PasswordResetRepository.SaveCode(userId, email, PasswordHasher.Hash(code, salt, CodeIterations), salt,
                now, now.AddMinutes(CodeMinutes));

            if (!Mailer.Configured)
            {
                Log.Info("[GELİŞTİRME] SMTP ayarlı değil. Kullanıcı " + userId + " için " + email + " şifre sıfırlama kodu: " + code);
                loggedOnly = true;
                return null;
            }

            try
            {
                string site = HttpContext.Current != null ? HttpContext.Current.Request.Url.GetLeftPart(UriPartial.Authority) : null;
                Mailer.Send(email, "Online Compiler şifre sıfırlama kodunuz: " + code,
                    "Merhaba,\r\n\r\n" +
                    "Online Compiler hesabınızın şifresini değiştirmek için kodunuz:\r\n\r\n" +
                    "    " + code + "\r\n\r\n" +
                    "Kod " + CodeMinutes + " dakika geçerlidir ve yalnızca bir kez kullanılabilir. Kodu kimseyle paylaşmayın.\r\n" +
                    "Şifreniz değişince hesabınızdaki bütün oturumlar kapatılır.\r\n\r\n" +
                    "Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.\r\n\r\n" +
                    "Online Compiler\r\n" +
                    (site != null ? site + "\r\n" : ""));
                Log.Info("Şifre sıfırlama kodu e-postayla gönderildi (kullanıcı " + userId + ").");
                return null;
            }
            catch (Exception ex) when (ex is SmtpException || ex is InvalidOperationException || ex is FormatException)
            {
                PasswordResetRepository.Delete(userId);
                HttpRuntime.Cache.Remove("sifre-bekle:" + email);   // gönderilemedi: hemen tekrar denenebilsin
                Log.Error("Şifre sıfırlama e-postası gönderilemedi (kullanıcı " + userId + ")", ex);
                return "E-posta gönderilemedi. Biraz sonra tekrar deneyin.";
            }
        }

        /// <summary>32 bayt kriptografik rastgele jeton (hex, 64 karakter).</summary>
        private static string NewToken()
        {
            var bytes = new byte[32];
            using (var rng = RandomNumberGenerator.Create())
                rng.GetBytes(bytes);
            return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        }
    }
}
