using System;
using System.Data.SqlClient;
using System.Web.Security;
using System.Web.UI;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// E-posta adresi belirleme ve doğrulama. Kurallar Security/EmailVerification.cs'te; bu sayfa yalnızca formları yönetir.
    ///
    ///   - Adres yoksa: adres istenir, kaydedilince kod gönderilir.
    ///   - Adres var ama doğrulanmamışsa: bekleyen geçerli kod yoksa sayfa açılınca kod gönderilir; kod girilir.
    ///     "Farklı bir adres" formu da gösterilir (yalnızca adres henüz doğrulanmamışken; doğrulanmış adres Hesabım'dan,
    ///     şifreyle değiştirilir).
    ///   - Adres doğrulandıysa: bilgi verilir. Kayıttan gelindiyse (?yeni=1) kurtarma kodu önerisi için Hesabım'a gidilir.
    /// </summary>
    public partial class EmailVerifyPage : Page
    {
        private int _userId;
        private EmailRepository.EmailStatus _status;

        protected void Page_Load(object sender, EventArgs e)
        {
            if (!CurrentUser.Id.HasValue)
            {
                FormsAuthentication.RedirectToLoginPage();
                Context.ApplicationInstance.CompleteRequest();
                return;
            }
            _userId = CurrentUser.Id.Value;
            if (!Run(() => { _status = EmailRepository.GetStatus(_userId); return _status != null; }))
                return;

            // İlk açılışta: adres var, doğrulanmamış ve geçerli bekleyen kod yoksa kodu kendiliğinden gönder
            if (!IsPostBack && _status.Email != null && !_status.Verified)
            {
                EmailRepository.PendingCode pending = null;
                if (!Run(() => { pending = EmailRepository.GetCode(_userId); return true; }))
                    return;
                bool usable = pending != null && pending.Email == _status.Email && pending.ExpiresUtc > DateTime.UtcNow &&
                              pending.Attempts < EmailVerification.MaxAttempts;
                if (!usable)
                    Send();
            }
            if (!IsPostBack && _status.Email == null && _status.GoogleEmail != null)
                EmailBox.Text = _status.GoogleEmail;   // bağlı Google hesabının adresini öner
        }

        protected void VerifyButton_Click(object sender, EventArgs e)
        {
            if (_status == null || _status.Verified || _status.Email == null || !IsValid)
                return;
            string error = null;
            if (!Run(() => { error = EmailVerification.CheckCode(_userId, _status.Email, CodeBox.Text); return true; }))
                return;
            CodeBox.Text = "";
            if (error != null)
            {
                ShowError(error);
                return;
            }
            _status.Verified = true;
            if (Request.QueryString["yeni"] == "1")
            {
                // Yeni hesap: Register.aspx'teki gibi kurtarma kodu oluşturmayı öner
                Response.Redirect("~/Hesap?yeni=1#kurtarma", false);
                Context.ApplicationInstance.CompleteRequest();
                return;
            }
            ShowSuccess("E-posta adresiniz doğrulandı.");
        }

        protected void ResendButton_Click(object sender, EventArgs e)
        {
            if (_status == null || _status.Verified || _status.Email == null)
                return;
            Send();
        }

        protected void SaveEmailButton_Click(object sender, EventArgs e)
        {
            if (_status == null || _status.Verified || !IsValid)
                return;   // doğrulanmış adres yalnızca Hesabım'dan (şifreyle) değiştirilir
            string email = EmailVerification.Normalize(EmailBox.Text);
            if (email == null)
            {
                ShowError("Geçerli bir e-posta adresi girin (ör. ad@ornek.com).");
                return;
            }
            if (email == _status.Email)
            {
                ShowError("Bu adres zaten kayıtlı. Kodu girin veya \"Yeni kod gönder\"e basın.");
                return;
            }
            bool taken = false;
            if (!Run(() => { taken = EmailRepository.IsVerifiedByOther(email, _userId); return true; }))
                return;
            if (taken)
            {
                ShowError("Bu e-posta adresi başka bir hesapta kayıtlı.");
                return;
            }
            if (!Run(() => { EmailRepository.SetUnverifiedEmail(_userId, email); return true; }))
                return;
            Log.Info("E-posta adresi belirlendi (kullanıcı " + _userId + ").");
            _status.Email = email;
            EmailBox.Text = "";
            Send();
        }

        /// <summary>Kayıtlı adrese kod gönderir ve sonucu gösterir.</summary>
        private void Send()
        {
            string error = null;
            bool loggedOnly = false;
            if (!Run(() => { error = EmailVerification.SendCode(_userId, _status.Email, out loggedOnly); return true; }))
                return;
            if (error != null)
                ShowError(error);
            else if (loggedOnly)
                DevPanel.Visible = true;
            else
                ShowSuccess("Doğrulama kodu " + _status.Email + " adresine gönderildi.");
        }

        protected override void OnPreRender(EventArgs e)
        {
            base.OnPreRender(e);
            if (_status == null)
                return;

            VerifiedView.Visible = _status.Verified;
            CodeView.Visible = !_status.Verified && _status.Email != null;
            EmailView.Visible = !_status.Verified;
            if (_status.Verified)
                VerifiedEmailText.Text = _status.Email;
            else if (_status.Email == null)
                EmailIntroText.Text = "Hesabınızda kayıtlı bir e-posta adresi yok. Devam etmek için adresinizi girin; " +
                                      "adrese 6 haneli bir doğrulama kodu göndereceğiz.";
            else
                EmailIntroText.Text = "Farklı bir adres kullanmak için:";

            if (CodeView.Visible)
            {
                EmailRepository.PendingCode pending = null;
                Run(() => { pending = EmailRepository.GetCode(_userId); return true; });
                bool active = pending != null && pending.Email == _status.Email && pending.ExpiresUtc > DateTime.UtcNow;
                CodeStatusText.Text = active
                    ? _status.Email + " adresine gönderilen 6 haneli kodu girin (kod " + EmailVerification.CodeMinutes +
                      " dakika geçerlidir; saat " + pending.ExpiresUtc.ToLocalTime().ToString("HH:mm") + "'e kadar)."
                    : "Adresiniz: " + _status.Email + ". Geçerli bir kod yok; \"Yeni kod gönder\" ile kod isteyin.";
            }
            // Geliştirmede SMTP yoksa uyarı her zaman görünsün (kodun nereye gittiği anlaşılsın)
            if (!_status.Verified && !Mailer.Configured && EmailVerification.IsDevelopment)
                DevPanel.Visible = true;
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
                Log.Error("E-posta doğrulama: veritabanı hatası", ex);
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
