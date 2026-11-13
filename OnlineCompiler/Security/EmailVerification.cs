using System;
using System.Data.SqlClient;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web;
using OnlineCompiler.Data;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// E-posta doğrulama kuralları.
    ///
    ///   - Adres kayıtta (Register.aspx) veya sonradan EpostaDogrula / Hesap sayfasında girilir; küçük harfe çevrilip saklanır.
    ///   - 6 haneli kod e-postayla gönderilir. Veritabanında kodun PBKDF2 özeti tutulur; kod 15 dakika geçerlidir ve
    ///     doğrulanınca silinir (tek kullanımlık). Bir kod için en fazla 5 deneme yapılabilir, sonra kod silinir.
    ///   - Yeni kod en erken 60 saniye sonra istenebilir; ayrıca kullanıcı başına saatte en fazla EmailSendLimitPerHour
    ///     (varsayılan 5) kod gönderilir.
    ///   - Google'ın "email_verified" dediği adres kodsuz doğrulanmış sayılır (GoogleKayit.aspx, GoogleLogin.ashx).
    ///   - Adresi doğrulanmamış kullanıcı sayfalara girince EpostaDogrula sayfasına yönlendirilir (RedirectIfNeeded).
    ///
    /// SMTP ayarlı değilse (Mailer.Configured = false): geliştirmede (web.config'te debug="true") kod uygulama günlüğüne
    /// yazılır; yayında kod oluşturulmaz ve kullanıcıya anlaşılır bir hata gösterilir.
    /// </summary>
    public static class EmailVerification
    {
        public const int CodeMinutes = 15;
        public const int MaxAttempts = 5;
        public const int ResendSeconds = 60;
        public const int MaxEmailLength = 254;

        // Kod kısa ömürlü ve deneme sayısı sınırlı olduğu için şifrelerdeki kadar yüksek tekrar sayısı gerekmez
        private const int CodeIterations = 100000;

        // Basit biçim kontrolü: boşluksuz, tek @, alan adında en az bir nokta. Asıl kanıt doğrulama kodudur.
        private static readonly Regex EmailPattern = new Regex(@"^[^@\s]+@[^@\s]+\.[^@\s]+$");

        /// <summary>web.config'te compilation debug="true" ise geliştirme ortamı sayılır (yayında Web.Release.config kaldırır).</summary>
        public static bool IsDevelopment
        {
            get { return HttpContext.Current != null && HttpContext.Current.IsDebuggingEnabled; }
        }

        /// <summary>Adresi boşluklardan arındırıp küçük harfe çevirir; geçersizse null döner.</summary>
        public static string Normalize(string input)
        {
            string email = (input ?? "").Trim().ToLowerInvariant();
            if (email.Length == 0 || email.Length > MaxEmailLength || !EmailPattern.IsMatch(email))
                return null;
            try
            {
                // .NET'in kendi ayrıştırıcısı da kabul etmeli (gönderirken aynı sınıf kullanılır)
                return new MailAddress(email).Address == email ? email : null;
            }
            catch (FormatException)
            {
                return null;
            }
        }

        /// <summary>
        /// Kullanıcının kayıtlı adresine yeni bir kod gönderir. Başarılıysa null, değilse kullanıcıya gösterilecek hata
        /// mesajını döndürür. loggedOnly: SMTP ayarlı olmadığı için kod yalnızca günlüğe yazıldı (geliştirme).
        /// </summary>
        public static string SendCode(int userId, string email, out bool loggedOnly)
        {
            loggedOnly = false;

            // "Tekrar gönder" bekleme süresi (veritabanındaki son gönderim zamanına göre)
            EmailRepository.PendingCode previous = EmailRepository.GetCode(userId);
            if (previous != null)
            {
                double wait = ResendSeconds - (DateTime.UtcNow - previous.SentUtc).TotalSeconds;
                if (wait > 0)
                    return "Yeni kod istemek için " + Math.Ceiling(wait) + " saniye bekleyin.";
            }

            if (!Mailer.Configured && !IsDevelopment)
            {
                Log.Error("E-posta doğrulama kodu gönderilemedi: SMTP ayarlı değil (Secrets.config: SmtpHost, SmtpFrom).");
                return "Doğrulama e-postası gönderilemiyor: sunucuda e-posta (SMTP) ayarları yapılmamış. " +
                       "Lütfen site yöneticisine bildirin.";
            }

            TimeSpan retryAfter;
            if (!RunnerService.EmailSendLimiter.TryAcquire("eposta:" + userId, out retryAfter))
                return "Çok fazla kod istendi. " + Math.Ceiling(retryAfter.TotalMinutes) + " dakika sonra tekrar deneyin.";

            string code = NewCode();
            byte[] salt = PasswordHasher.CreateSalt();
            DateTime now = DateTime.UtcNow;
            EmailRepository.SaveCode(userId, email, PasswordHasher.Hash(code, salt, CodeIterations), salt,
                now, now.AddMinutes(CodeMinutes));

            if (!Mailer.Configured)
            {
                // Yalnızca geliştirmede: kod günlükten okunarak denenebilsin
                Log.Info("[GELİŞTİRME] SMTP ayarlı değil. Kullanıcı " + userId + " için " + email + " doğrulama kodu: " + code);
                loggedOnly = true;
                return null;
            }

            try
            {
                // Sitenin adresi (Cloudflare arkasında da Host başlığı gerçek alan adıdır): imzada gösterilir, böylece
                // alıcı postanın nereden geldiğini görür ve bağlantı gönderen alan adıyla uyumlu olur
                string site = HttpContext.Current != null ? HttpContext.Current.Request.Url.GetLeftPart(UriPartial.Authority) : null;
                Mailer.Send(email, "Online Compiler doğrulama kodunuz: " + code,
                    "Merhaba,\r\n\r\n" +
                    "Online Compiler hesabınızın e-posta adresini doğrulamak için kodunuz:\r\n\r\n" +
                    "    " + code + "\r\n\r\n" +
                    "Kod " + CodeMinutes + " dakika geçerlidir ve yalnızca bir kez kullanılabilir. Kodu kimseyle paylaşmayın.\r\n\r\n" +
                    "Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; hesabınızda bir değişiklik yapılmaz.\r\n\r\n" +
                    "Online Compiler\r\n" +
                    (site != null ? site + "\r\n" : ""));
                Log.Info("Doğrulama kodu e-postayla gönderildi (kullanıcı " + userId + ").");
                return null;
            }
            catch (Exception ex) when (ex is SmtpException || ex is InvalidOperationException || ex is FormatException)
            {
                EmailRepository.DeleteCode(userId);   // gönderilemeyen kod beklemede kalmasın (tekrar istenebilsin)
                Log.Error("Doğrulama e-postası gönderilemedi (kullanıcı " + userId + ")", ex);
                return "Doğrulama e-postası gönderilemedi. Adresi kontrol edip biraz sonra tekrar deneyin.";
            }
        }

        /// <summary>
        /// Girilen kodu kontrol eder. Doğruysa adres doğrulanmış olur ve null döner; değilse hata mesajı döner.
        /// </summary>
        public static string CheckCode(int userId, string currentEmail, string input)
        {
            EmailRepository.PendingCode pending = EmailRepository.GetCode(userId);
            if (pending == null)
                return "Geçerli bir kod yok. \"Yeni kod gönder\" ile yeni kod isteyin.";
            if (pending.Email != currentEmail)
            {
                EmailRepository.DeleteCode(userId);   // eski adrese gönderilmiş kod
                return "Bu kod önceki adresiniz içindi. Yeni kod isteyin.";
            }
            if (pending.ExpiresUtc <= DateTime.UtcNow)
            {
                EmailRepository.DeleteCode(userId);
                return "Kodun süresi doldu (" + CodeMinutes + " dakika). \"Yeni kod gönder\" ile yeni kod isteyin.";
            }

            // Önce deneme hakkı ayrılır, sonra kod kontrol edilir
            int? attempt = EmailRepository.TakeAttempt(userId, MaxAttempts);
            if (attempt == null)
            {
                EmailRepository.DeleteCode(userId);
                return "Bu kod için çok fazla hatalı deneme yapıldı. Yeni kod isteyin.";
            }

            string digits = Regex.Replace(input ?? "", @"\s", "");
            bool correct = Regex.IsMatch(digits, @"^\d{6}$") &&
                           PasswordHasher.Verify(digits, pending.Salt, CodeIterations, pending.Hash);
            if (!correct)
            {
                int left = MaxAttempts - attempt.Value;
                if (left <= 0)
                {
                    EmailRepository.DeleteCode(userId);
                    return "Kod hatalı. Deneme hakkınız bitti; yeni kod isteyin.";
                }
                return "Kod hatalı. Kalan deneme: " + left + ".";
            }

            if (!EmailRepository.MarkVerified(userId, currentEmail))
                return "Bu adres bu sırada başka bir hesapta doğrulandı. Farklı bir adres girin.";
            Log.Info("E-posta adresi doğrulandı (kullanıcı " + userId + ").");
            return null;
        }

        /// <summary>
        /// Google ile giriş/bağlama sonrası: Google adresi doğrulanmış diyorsa ve kullanıcının adresi henüz doğrulanmamışsa
        /// (adresi yoksa veya aynı adresse) adres doğrulanmış sayılır. Hata olursa giriş engellenmez.
        /// </summary>
        public static void AcceptGoogleEmail(int userId, GoogleAuth.GoogleUser google)
        {
            string email = google == null || !google.EmailVerified ? null : Normalize(google.Email);
            if (email == null)
                return;
            try
            {
                EmailRepository.AcceptGoogleEmail(userId, email);
            }
            catch (SqlException ex)
            {
                Log.Warn("Google e-postası doğrulanmış olarak yazılamadı (kullanıcı " + userId + ")", ex);
            }
        }

        /// <summary>
        /// Global.asax her sayfa isteğinde çağırır: giriş yapmış kullanıcının adresi doğrulanmamışsa EpostaDogrula sayfasına
        /// yönlendirir. Muaf olanlar: .ashx uç noktaları (Workspace, Ai, Terminal ...; sayfa değiller), EpostaDogrula,
        /// Hesabım (veri indirme / hesap silme her zaman yapılabilsin), Gizlilik, Koşullar ve hata sayfaları.
        /// Çıkış, şablondaki "Çıkış yap" düğmesiyle bu muaf sayfalardan da yapılabilir.
        /// </summary>
        public static void RedirectIfNeeded(HttpContext context)
        {
            if (!context.Request.IsAuthenticated || !(context.Handler is System.Web.UI.Page))
                return;
            object page = context.Handler;
            if (page is EmailVerifyPage || page is AccountPage || page is PrivacyPage || page is TermsPage ||
                context.Request.AppRelativeCurrentExecutionFilePath.StartsWith("~/Errors/", StringComparison.OrdinalIgnoreCase))
                return;

            int? userId = CurrentUser.Id;
            if (!userId.HasValue)
                return;
            EmailRepository.EmailStatus status;
            try
            {
                status = EmailRepository.GetStatus(userId.Value);
            }
            catch (SqlException)
            {
                return;   // veritabanına ulaşılamıyorsa sayfa kendi hatasını gösterir
            }
            if (status == null || status.Verified)
                return;
            context.Response.Redirect("~/EpostaDogrula", false);
            context.ApplicationInstance.CompleteRequest();
        }

        /// <summary>Kriptografik rastgele, eşit dağılımlı 6 haneli kod (000000-999999).</summary>
        internal static string NewCode()
        {
            var bytes = new byte[4];
            using (var rng = RandomNumberGenerator.Create())
            {
                uint value;
                do
                {
                    rng.GetBytes(bytes);
                    value = BitConverter.ToUInt32(bytes, 0);
                } while (value >= 4294000000u);   // 1.000.000'un katına kırp (mod yanlılığı olmasın)
                return (value % 1000000).ToString("D6");
            }
        }
    }
}
