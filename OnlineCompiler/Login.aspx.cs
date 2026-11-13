using System;
using System.Data.SqlClient;
using System.Web.Security;
using System.Web.UI;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    public partial class LoginPage : Page
    {
        protected void Page_Load(object sender, EventArgs e)
        {
            if (!IsPostBack && Request.IsAuthenticated)
                Response.Redirect("~/", false);   // zaten giriş yapılmış
            if (!IsPostBack && Request.QueryString["sifirlandi"] == "1")
                InfoPanel.Visible = true;         // SifremiUnuttum sayfasından geldi
            if (!IsPostBack && GoogleAuth.MessageFor(Request.QueryString["google"]) != null)
                ShowMessage(GoogleAuth.MessageFor(Request.QueryString["google"]));   // GoogleLogin.ashx'ten dönüş
        }

        protected void LoginButton_Click(object sender, EventArgs e)
        {
            if (!IsValid)
                return;

            // Kaba kuvvet (şifre deneme) saldırılarına karşı IP başına deneme sınırı
            TimeSpan retryAfter;
            if (!RunnerService.LoginLimiter.TryAcquire(ClientIp.Get(Request), out retryAfter))
            {
                ShowMessage("Çok fazla giriş denemesi. " + Math.Ceiling(retryAfter.TotalMinutes) + " dakika sonra tekrar deneyin.");
                return;
            }

            string username = UsernameBox.Text.Trim();

            // Tek bir hesabın şifresini denemeye karşı: kullanıcı adı başına hatalı deneme sınırı.
            // Şifre kontrolünden ÖNCE bakılır: sınır doluyken doğru şifre de kabul edilmez. Var olmayan adlar da
            // aynı şekilde sayıldığı için bu mesajdan bir kullanıcı adının var olup olmadığı anlaşılamaz.
            string accountKey = "login:" + username.ToLowerInvariant();
            if (RunnerService.LoginFailLimiter.IsLimited(accountKey, out retryAfter))
            {
                ShowMessage("Bu kullanıcı adı için çok fazla hatalı deneme yapıldı. " +
                            Math.Ceiling(retryAfter.TotalMinutes) + " dakika sonra tekrar deneyin.");
                return;
            }

            int? userId;
            try
            {
                userId = UserRepository.CheckCredentials(username, PasswordBox.Text);
            }
            catch (SqlException)
            {
                ShowMessage("Veritabanına bağlanılamadı.");
                return;
            }

            if (userId == null)
            {
                RunnerService.LoginFailLimiter.Record(accountKey);
                // Hangisinin yanlış olduğunu söylemiyoruz (kullanıcı adı tahminini zorlaştırır)
                ShowMessage("Kullanıcı adı veya şifre hatalı.");
                return;
            }

            RunnerService.LoginFailLimiter.Reset(accountKey);   // başarılı giriş: hatalı deneme sayacı sıfırlanır
            CurrentUser.SignIn(userId.Value, username);
            // ReturnUrl yalnızca aynı sitedeki bir adres ise kullanılır (açık yönlendirmeye karşı)
            Response.Redirect(FormsAuthentication.GetRedirectUrl(username, false), false);
        }

        private void ShowMessage(string message)
        {
            MessagePanel.Visible = true;
            MessageText.Text = message;
        }
    }
}
