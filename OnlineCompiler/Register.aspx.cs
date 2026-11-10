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

            if (!UsernamePattern.IsMatch(username))
            {
                ShowMessage("Kullanıcı adı 3-30 karakter olmalı; yalnızca harf, rakam, . _ - kullanılabilir.");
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
                userId = UserRepository.UsernameExists(username) ? null : UserRepository.Create(username, password);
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

            // Kayıttan sonra doğrudan giriş yapmış say
            CurrentUser.SignIn(userId.Value, username);
            Response.Redirect("~/Hesap?yeni=1#kurtarma", false);   // kurtarma kodu oluşturmayı öner
        }

        private void ShowMessage(string message)
        {
            MessagePanel.Visible = true;
            MessageText.Text = message;
        }
    }
}
