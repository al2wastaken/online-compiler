using System;
using System.Data.SqlClient;
using System.Web.UI;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// E-posta koduyla şifre sıfırlama ("Şifremi unuttum") ve şifre değiştirme (Hesabım → "Şifre değiştir").
    /// Kurallar Security/PasswordReset.cs'tedir; bu sayfa yalnızca adımları yönetir.
    ///
    ///   - Giriş yapılmamışsa adres kullanıcıdan alınır (Turnstile + IP sınırı); giriş yapılmışsa hesabın doğrulanmış
    ///     adresi kullanılır (mevcut şifre yeterli sayılmaz, kod yine istenir).
    ///   - Hangi adımda olunduğu ve adres/jeton ViewState'te tutulur (ViewState imzalıdır; jeton ayrıca veritabanında
    ///     özetiyle kontrol edilir).
    ///   - Şifre kaydedilince bütün oturumlar kapanır, bu tarayıcıda yeni oturum açılır ve Hesabım'a gidilir.
    /// </summary>
    public partial class ForgotPasswordPage : Page
    {
        private const string StepCode = "kod";
        private const string StepPassword = "sifre";

        private string _userEmail;   // giriş yapılmışsa hesabın doğrulanmış adresi

        private bool LoggedIn
        {
            get { return CurrentUser.Id.HasValue; }
        }

        private string Step
        {
            get { return ViewState["Adim"] as string; }
            set { ViewState["Adim"] = value; }
        }

        /// <summary>Kodun gönderildiği adres. Giriş yapılmışsa her istekte veritabanından okunur.</summary>
        private string Email
        {
            get { return LoggedIn ? _userEmail : ViewState["Eposta"] as string; }
            set { ViewState["Eposta"] = value; }
        }

        private string Token
        {
            get { return ViewState["Jeton"] as string; }
            set { ViewState["Jeton"] = value; }
        }

        protected void Page_Load(object sender, EventArgs e)
        {
            if (!LoggedIn)
                return;

            Title = "Şifre değiştir";
            HeadingText.Text = "Şifre değiştir";
            GuestRequest.Visible = false;
            GuestFooter.Visible = false;
            UserRequest.Visible = true;
            UserFooter.Visible = true;

            EmailRepository.EmailStatus status = null;
            if (!Run(() => { status = EmailRepository.GetStatus(CurrentUser.Id.Value); return true; }))
                return;
            if (status != null && status.Verified && status.Email != null)
            {
                _userEmail = status.Email;
                UserEmailText.Text = status.Email;
            }
            else
            {
                // Normalde Global.asax doğrulanmamış kullanıcıyı EpostaDogrula'ya yönlendirir; yine de korumalı olsun
                ShowMessage("Şifre değiştirmek için önce e-posta adresinizi doğrulayın (Hesabım → E-posta adresi).");
                UserSendButton.Enabled = false;
            }
        }

        protected override void OnPreRender(EventArgs e)
        {
            base.OnPreRender(e);
            RequestView.Visible = Step == null;
            CodeView.Visible = Step == StepCode;
            PasswordView.Visible = Step == StepPassword;
            if (Step == StepCode)
                CodeIntroText.Text = LoggedIn
                    ? Email + " adresine gönderdiğimiz 6 haneli kodu girin."
                    : Email + " adresi doğrulanmış bir hesaba aitse 6 haneli bir kod gönderdik. Kodu girin.";
        }

        /// <summary>1. adım: kod gönder (giriş yapılmamışsa adres formdan, yapılmışsa hesaptan).</summary>
        protected void SendButton_Click(object sender, EventArgs e)
        {
            string error = null;
            bool loggedOnly = false;

            if (LoggedIn)
            {
                if (Email == null)
                    return;
                if (!Run(() => { error = PasswordReset.RequestCodeForUser(CurrentUser.Id.Value, Email, out loggedOnly); return true; }))
                    return;
            }
            else
            {
                if (!IsValid)
                    return;
                string email = EmailVerification.Normalize(EmailBox.Text);
                if (email == null)
                {
                    ShowMessage("Geçerli bir e-posta adresi girin (ör. ad@ornek.com).");
                    return;
                }
                string captchaError = Turnstile.Verify(Request);
                if (captchaError != null)
                {
                    ShowMessage(captchaError);
                    return;
                }
                if (!CheckIpLimit())
                    return;
                if (!Run(() => { error = PasswordReset.RequestCode(email, out loggedOnly); return true; }))
                    return;
                if (error == null)
                    Email = email;
            }

            if (error != null)
            {
                ShowMessage(error);
                return;
            }
            Step = StepCode;
            Token = null;
            InfoPanel.Visible = LoggedIn;   // misafirde adresin kayıtlı olup olmadığı belli olmasın diye ara metin yeterli
            InfoText.Text = "Kod gönderildi.";
            DevPanel.Visible = loggedOnly;
        }

        /// <summary>
        /// "Yeni kod iste": giriş yapılmışsa doğrudan yeni kod gönderilir. Yapılmamışsa ilk adıma dönülür; adres hazır
        /// gelir ama robot doğrulaması (Turnstile) yeniden istenir.
        /// </summary>
        protected void ResendButton_Click(object sender, EventArgs e)
        {
            if (LoggedIn)
            {
                SendButton_Click(sender, e);
                return;
            }
            EmailBox.Text = Email ?? "";
            Step = null;
        }

        /// <summary>2. adım: kodu doğrula; doğruysa yeni şifre adımına geç.</summary>
        protected void VerifyButton_Click(object sender, EventArgs e)
        {
            if (!IsValid || Email == null || !CheckIpLimit())
                return;
            string error = null;
            string token = null;
            if (!Run(() => { token = PasswordReset.CheckCode(Email, CodeBox.Text, LoggedIn, out error); return true; }))
                return;
            CodeBox.Text = "";
            if (token == null)
            {
                ShowMessage(error);
                return;
            }
            Token = token;
            Step = StepPassword;
        }

        /// <summary>3. adım: yeni şifreyi kaydet; tüm oturumlar kapanır, bu tarayıcıda yeni oturum açılır.</summary>
        protected void SaveButton_Click(object sender, EventArgs e)
        {
            if (!IsValid || Email == null)
                return;
            int length = PasswordBox.Text.Length;
            if (length < PasswordReset.MinPasswordLength || length > PasswordReset.MaxPasswordLength)
            {
                ShowMessage("Şifre " + PasswordReset.MinPasswordLength + "-" + PasswordReset.MaxPasswordLength + " karakter olmalı.");
                return;
            }
            if (PasswordBox.Text != ConfirmBox.Text)
            {
                ShowMessage("Şifreler eşleşmiyor.");
                return;
            }
            string error = null;
            if (!Run(() => { error = PasswordReset.Reset(Email, Token, PasswordBox.Text); return true; }))
                return;
            if (error != null)
            {
                ShowMessage(error);   // jeton geçersiz veya süresi dolmuş: baştan başla
                Token = null;
                Step = null;
                return;
            }
            Response.Redirect("~/Hesap?sifre=1", false);
            Context.ApplicationInstance.CompleteRequest();
        }

        /// <summary>IP başına deneme sınırı (giriş sayfasıyla aynı sayaç): çok sayıda adres/kod denemeye karşı.</summary>
        private bool CheckIpLimit()
        {
            TimeSpan retryAfter;
            if (RunnerService.LoginLimiter.TryAcquire(ClientIp.Get(Request), out retryAfter))
                return true;
            ShowMessage("Çok fazla deneme. " + Math.Ceiling(retryAfter.TotalMinutes) + " dakika sonra tekrar deneyin.");
            return false;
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
                Log.Error("Şifre sıfırlama: veritabanı hatası", ex);
                ShowMessage("Veritabanına bağlanılamadı. Lütfen tekrar deneyin.");
                return false;
            }
        }

        private void ShowMessage(string message)
        {
            MessagePanel.Visible = true;
            MessageText.Text = message;
        }
    }
}
