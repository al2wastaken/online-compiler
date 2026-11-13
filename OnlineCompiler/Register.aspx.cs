using System;
using System.Data.SqlClient;
using System.Text.RegularExpressions;
using System.Web.UI;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    public partial class RegisterPage : Page
    {
        // İstemci tarafı doğrulayıcılar atlanabileceği için kurallar sunucuda da kontrol edilir
        private static readonly Regex UsernamePattern = new Regex(@"^[A-Za-z0-9_.\-]{3,30}$");
        private const int MinPasswordLength = 8;
        private const int MaxPasswordLength = 128;

        protected void Page_Load(object sender, EventArgs e)
        {
            if (!IsPostBack && Request.IsAuthenticated)
                Response.Redirect("~/", false);
        }

        protected void RegisterButton_Click(object sender, EventArgs e)
        {
            if (!IsValid)
                return;

            string username = UsernameBox.Text.Trim();
            string password = PasswordBox.Text;
            string email = EmailVerification.Normalize(EmailBox.Text);

            if (!UsernamePattern.IsMatch(username))
            {
                ShowMessage("Kullanıcı adı 3-30 karakter olmalı; yalnızca harf, rakam, . _ - kullanılabilir.");
                return;
            }
            if (email == null)
            {
                ShowMessage("Geçerli bir e-posta adresi girin (ör. ad@ornek.com).");
                return;
            }
            if (password.Length < MinPasswordLength || password.Length > MaxPasswordLength)
            {
                ShowMessage("Şifre " + MinPasswordLength + "-" + MaxPasswordLength + " karakter olmalı.");
                return;
            }
            if (password != ConfirmBox.Text)
            {
                ShowMessage("Şifreler eşleşmiyor.");
                return;
            }

            // "Robot değilim" doğrulaması (toplu sahte hesap açıp AI kotasını katlamaya karşı)
            string captchaError = Turnstile.Verify(Request);
            if (captchaError != null)
            {
                ShowMessage(captchaError);
                return;
            }

            TimeSpan retryAfter;
            if (!RunnerService.RegisterLimiter.TryAcquire(ClientIp.Get(Request), out retryAfter))
            {
                ShowMessage("Bu adresten çok fazla kayıt denemesi yapıldı. Daha sonra tekrar deneyin.");
                return;
            }

            int? userId;
            try
            {
                // Adres başka bir hesapta doğrulanmışsa kabul edilmez (doğrulanmamış adresler kaydı engellemez)
                if (EmailRepository.IsVerifiedByOther(email, 0))
                {
                    ShowMessage("Bu e-posta adresi başka bir hesapta kayıtlı. Şifrenizi unuttuysanız \"Şifremi unuttum\" sayfasını kullanın.");
                    return;
                }
                userId = UserRepository.UsernameExists(username) ? null : UserRepository.Create(username, password, email, false);
            }
            catch (SqlException)
            {
                ShowMessage("Veritabanına bağlanılamadı.");
                return;
            }

            if (userId == null)
            {
                ShowMessage("Bu kullanıcı adı alınmış.");
                return;
            }

            // Kayıttan sonra doğrudan giriş yapmış say. Doğrulama kodu EpostaDogrula sayfası açılınca gönderilir;
            // doğrulanınca (?yeni=1) Hesabım'a gidilip kurtarma kodu oluşturmak önerilir.
            CurrentUser.SignIn(userId.Value, username);
            Response.Redirect("~/EpostaDogrula?yeni=1", false);
        }

        private void ShowMessage(string message)
        {
            MessagePanel.Visible = true;
            MessageText.Text = message;
        }
    }
}
