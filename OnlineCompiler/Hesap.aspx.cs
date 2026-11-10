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
                WorkspaceCountText.Text = info.WorkspaceCount.ToString();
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
