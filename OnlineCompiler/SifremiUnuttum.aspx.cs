using System;
using System.Data.SqlClient;
using System.Web.UI;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// Kurtarma koduyla şifre sıfırlama. Kaba kuvvete karşı: Turnstile, IP başına giriş sınırı ve kullanıcı adı başına
    /// hatalı deneme sınırı (giriş sayfasıyla aynı sayaç). Kod 80 bit rastgeledir; tahmin edilemez.
    /// </summary>
    public partial class ForgotPasswordPage : Page
    {
        protected void ResetButton_Click(object sender, EventArgs e)
        {
            if (!IsValid)
                return;

            string username = UsernameBox.Text.Trim();
            string password = PasswordBox.Text;
            if (password.Length < 8 || password.Length > 128)
            {
                ShowMessage("Şifre 8-128 karakter olmalı.");
                return;
            }
            if (password != ConfirmBox.Text)
            {
                ShowMessage("Şifreler eşleşmiyor.");
                return;
            }

            string captchaError = Turnstile.Verify(Request);
            if (captchaError != null)
            {
                ShowMessage(captchaError);
                return;
            }

            TimeSpan retryAfter;
            if (!RunnerService.LoginLimiter.TryAcquire(ClientIp.Get(Request), out retryAfter))
            {
                ShowMessage("Çok fazla deneme. " + Math.Ceiling(retryAfter.TotalMinutes) + " dakika sonra tekrar deneyin.");
                return;
            }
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
                userId = AccountRepository.ResetWithRecoveryCode(username, CodeBox.Text, password);
            }
            catch (SqlException ex)
            {
                Log.Error("Şifre sıfırlama: veritabanı hatası", ex);
                ShowMessage("Veritabanına bağlanılamadı.");
                return;
            }

            if (userId == null)
            {
                RunnerService.LoginFailLimiter.Record(accountKey);
                ShowMessage("Kullanıcı adı veya kurtarma kodu hatalı.");
                return;
            }

            RunnerService.LoginFailLimiter.Reset(accountKey);
            Log.Info("Şifre kurtarma koduyla sıfırlandı (kullanıcı " + userId.Value + ").");
            Response.Redirect("~/Login?sifirlandi=1", false);
            Context.ApplicationInstance.CompleteRequest();
        }

        private void ShowMessage(string message)
        {
            MessagePanel.Visible = true;
            MessageText.Text = message;
        }
    }
}
