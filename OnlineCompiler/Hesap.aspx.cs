using System;
using System.Data.SqlClient;
using System.Web.Script.Serialization;
using System.Web.Security;
using System.Web.UI;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    public partial class AccountPage : Page
    {
        private const int MinPasswordLength = 8;
        private const int MaxPasswordLength = 128;

        protected void Page_Load(object sender, EventArgs e)
        {
            if (!CurrentUser.Id.HasValue)
            {
                FormsAuthentication.RedirectToLoginPage();
                Context.ApplicationInstance.CompleteRequest();
                return;
            }
            if (!IsPostBack && Request.QueryString["yeni"] == "1")
                NewAccountHint.Visible = true;

            // GoogleLogin.ashx'ten dönüş (?google=baglandi / baskasi / zaten / iptal / hata ...)
            string googleCode = IsPostBack ? null : Request.QueryString["google"];
            string googleMessage = GoogleAuth.MessageFor(googleCode);
            if (googleMessage != null)
            {
                if (googleCode == "baglandi")
                    ShowSuccess(googleMessage);
                else
                    ShowError(googleMessage);
            }
        }

        protected override void OnPreRender(EventArgs e)
        {
            base.OnPreRender(e);
            if (CurrentUser.Id.HasValue)
                ShowInfo();
        }

        private void ShowInfo()
        {
            try
            {
                AccountRepository.AccountInfo info = AccountRepository.GetInfo(CurrentUser.Id.Value);
                if (info == null)
                    return;
                UsernameText.Text = info.Username;
                CreatedText.Text = info.CreatedAt.ToString("d MMMM yyyy");
                EmailText.Text = info.Email ?? "(yok)";
                EmailStatusText.Text = info.Email == null
                    ? "Kayıtlı bir e-posta adresiniz yok."
                    : info.Email + (info.EmailVerified ? " (doğrulandı)" : " (doğrulanmadı)");
                EmailVerifyLink.Visible = !info.EmailVerified;
                WorkspaceCountText.Text = info.WorkspaceCount.ToString();
                GoogleSection.Visible = GoogleAuth.Enabled || info.HasGoogle;
                GoogleLinkPanel.Visible = !info.HasGoogle;
                GoogleUnlinkPanel.Visible = info.HasGoogle;
                GoogleStatusText.Text = info.HasGoogle
                    ? "Bağlı Google hesabı: " + (info.GoogleEmail ?? "(e-posta bilinmiyor)")
                    : "Bağlı bir Google hesabı yok.";
                RecoveryStatusText.Text = info.HasRecoveryCode
                    ? "Bir kurtarma kodunuz var. Yeni kod oluşturursanız eskisi geçersiz olur."
                    : "Henüz kurtarma kodunuz yok.";
            }
            catch (SqlException)
            {
                ShowError("Veritabanına bağlanılamadı.");
            }
        }

        /// <summary>
        /// Şifreyi doğrular. Hatalı denemeler giriş sayfasıyla aynı "kullanıcı adı başına" sayaca yazılır; sınır doluysa
        /// doğru şifre de kabul edilmez (açık bırakılmış bir oturumda şifre tahmin edilemesin).
        /// </summary>
        private bool CheckPassword(string password)
        {
            string key = "login:" + (CurrentUser.Name ?? "").ToLowerInvariant();
            TimeSpan retryAfter;
            if (RunnerService.LoginFailLimiter.IsLimited(key, out retryAfter))
            {
                ShowError("Çok fazla hatalı şifre denemesi. " + Math.Ceiling(retryAfter.TotalMinutes) + " dakika sonra tekrar deneyin.");
                return false;
            }
            if (AccountRepository.VerifyPassword(CurrentUser.Id.Value, password))
                return true;
            RunnerService.LoginFailLimiter.Record(key);
            ShowError("Şifre hatalı.");
            return false;
        }

        protected void RecoveryButton_Click(object sender, EventArgs e)
        {
            if (!IsValid || !Run(() => CheckPassword(RecoveryPasswordBox.Text)))
                return;
            string code = null;
            if (!Run(() => { code = AccountRepository.CreateRecoveryCode(CurrentUser.Id.Value); return true; }))
                return;
            RecoveryCodeText.Text = code;
            RecoveryCodePanel.Visible = true;
            Log.Info("Kurtarma kodu oluşturuldu (kullanıcı " + CurrentUser.Id.Value + ").");
        }

        /// <summary>E-posta adresini değiştirir (şifre sorulur). Yeni adres doğrulanana kadar EpostaDogrula'ya yönlendirilir.</summary>
        protected void EmailButton_Click(object sender, EventArgs e)
        {
            if (!IsValid)
                return;
            string email = EmailVerification.Normalize(NewEmailBox.Text);
            if (email == null)
            {
                ShowError("Geçerli bir e-posta adresi girin (ör. ad@ornek.com).");
                return;
            }
            if (!Run(() => CheckPassword(EmailPasswordBox.Text)))
                return;
            int userId = CurrentUser.Id.Value;
            EmailRepository.EmailStatus status = null;
            bool taken = false;
            if (!Run(() =>
            {
                status = EmailRepository.GetStatus(userId);
                taken = EmailRepository.IsVerifiedByOther(email, userId);
                return status != null;
            }))
                return;
            if (status.Email == email && status.Verified)
            {
                ShowError("Bu adres zaten hesabınızın doğrulanmış adresi.");
                return;
            }
            if (taken)
            {
                ShowError("Bu e-posta adresi başka bir hesapta kayıtlı.");
                return;
            }
            if (!Run(() => { EmailRepository.SetUnverifiedEmail(userId, email); return true; }))
                return;
            Log.Info("E-posta adresi değiştirildi, doğrulama bekleniyor (kullanıcı " + userId + ").");
            Response.Redirect("~/EpostaDogrula", false);   // kod orada gönderilir
            Context.ApplicationInstance.CompleteRequest();
        }

        protected void GoogleUnlinkButton_Click(object sender, EventArgs e)
        {
            if (!IsValid || !Run(() => CheckPassword(GooglePasswordBox.Text)))
                return;
            int userId = CurrentUser.Id.Value;
            if (!Run(() => { UserRepository.UnlinkGoogle(userId); return true; }))
                return;
            Log.Info("Google bağlantısı kaldırıldı (kullanıcı " + userId + ").");
            ShowSuccess("Google hesabınızın bağlantısı kaldırıldı. Kullanıcı adı ve şifrenizle giriş yapabilirsiniz.");
        }

        protected void PasswordButton_Click(object sender, EventArgs e)
        {
            if (!IsValid)
                return;
            string newPassword = NewPasswordBox.Text;
            if (newPassword.Length < MinPasswordLength || newPassword.Length > MaxPasswordLength)
            {
                ShowError("Şifre " + MinPasswordLength + "-" + MaxPasswordLength + " karakter olmalı.");
                return;
            }
            if (newPassword != ConfirmPasswordBox.Text)
            {
                ShowError("Şifreler eşleşmiyor.");
                return;
            }
            if (!Run(() => CheckPassword(CurrentPasswordBox.Text)))
                return;
            int userId = CurrentUser.Id.Value;
            string keep = CurrentUser.CurrentSessionDigest;
            if (!Run(() =>
            {
                AccountRepository.ChangePassword(userId, newPassword);
                AccountRepository.SignOutOtherSessions(userId, keep);
                return true;
            }))
                return;
            Log.Info("Şifre değiştirildi (kullanıcı " + userId + ").");
            ShowSuccess("Şifreniz değiştirildi. Diğer cihazlardaki oturumlarınız kapatıldı.");
        }

        protected void ExportButton_Click(object sender, EventArgs e)
        {
            int userId = CurrentUser.Id.Value;
            string json = null;
            if (!Run(() =>
            {
                json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(AccountRepository.Export(userId));
                return true;
            }))
                return;

            Response.Clear();
            Response.ContentType = "application/json";
            Response.Charset = "utf-8";
            Response.AddHeader("Content-Disposition", "attachment; filename=\"online-compiler-verilerim.json\"");
            Response.Write(json);
            Response.Flush();
            Response.SuppressContent = true;
            Context.ApplicationInstance.CompleteRequest();
        }

        protected void DeleteButton_Click(object sender, EventArgs e)
        {
            if (!IsValid)
                return;
            if (!DeleteConfirmBox.Checked)
            {
                ShowError("Silmek için onay kutusunu işaretleyin.");
                return;
            }
            if (!Run(() => CheckPassword(DeletePasswordBox.Text)))
                return;
            int userId = CurrentUser.Id.Value;
            if (!Run(() => { AccountRepository.Delete(userId); return true; }))
                return;
            Log.Info("Hesap silindi (kullanıcı " + userId + ").");
            CurrentUser.SignOut();
            Response.Redirect("~/", false);
            Context.ApplicationInstance.CompleteRequest();
        }

        /// <summary>Veritabanı işlemini çalıştırır; bağlantı hatasında mesaj gösterip false döner.</summary>
        private bool Run(Func<bool> action)
        {
            try
            {
                return action();
            }
            catch (SqlException ex)
            {
                Log.Error("Hesap işlemi: veritabanı hatası", ex);
                ShowError("Veritabanına bağlanılamadı. Lütfen tekrar deneyin.");
                return false;
            }
        }

        private void ShowError(string message)
        {
            ErrorPanel.Visible = true;
            ErrorText.Text = message;
        }

        private void ShowSuccess(string message)
        {
            SuccessPanel.Visible = true;
            SuccessText.Text = message;
        }
    }
}
