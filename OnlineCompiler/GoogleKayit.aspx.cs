using System;
using System.Data.SqlClient;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.UI;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// Google ile ilk girişte hesap oluşturma. Google kimliği GoogleLogin.ashx'te doğrulanıp şifreli, kısa ömürlü bir
    /// çerezde bekler (GoogleAuth.SavePending); bu sayfa onu okur, kullanıcı adı ve şifre seçtirir ve hesabı o Google
    /// hesabına bağlı olarak açar. Kurallar Register.aspx ile aynıdır.
    /// </summary>
    public partial class GoogleRegisterPage : Page
    {
        private static readonly Regex UsernamePattern = new Regex(@"^[A-Za-z0-9_.\-]{3,30}$");
        private const int MinPasswordLength = 8;
        private const int MaxPasswordLength = 128;

        private GoogleAuth.GoogleUser _google;

        protected void Page_Load(object sender, EventArgs e)
        {
            _google = GoogleAuth.ReadPending(Context);
            if (_google == null)
            {
                // Doğrudan gelindi ya da 15 dakika geçti
                Response.Redirect("~/Login?google=sure", false);
                Context.ApplicationInstance.CompleteRequest();
                return;
            }
            GoogleEmailText.Text = _google.Email ?? "";
            if (!IsPostBack)
                UsernameBox.Text = SuggestUsername(_google.Email);
        }

        protected void CreateButton_Click(object sender, EventArgs e)
        {
            if (_google == null || !IsValid)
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
                // Bu sırada aynı Google hesabıyla başka bir sekmede hesap açılmış olabilir
                if (UserRepository.FindByGoogleSub(_google.Sub) != null)
                {
                    GoogleAuth.ClearPending(Context);
                    ShowMessage("Bu Google hesabı zaten bir kullanıcıya bağlı. Giriş sayfasından \"Google ile devam et\" ile giriş yapın.");
                    return;
                }
                // Google'ın doğruladığı adres hesabın doğrulanmış e-postası olur (GoogleLogin.ashx yalnızca
                // email_verified=true ise buraya gönderir). Adres başka bir hesapta doğrulanmışsa hesap açılmaz.
                string email = _google.EmailVerified ? EmailVerification.Normalize(_google.Email) : null;
                if (email != null && EmailRepository.IsVerifiedByOther(email, 0))
                {
                    ShowMessage("Bu Google hesabının e-posta adresi başka bir hesapta kayıtlı. O hesapla kullanıcı adı ve " +
                                "şifrenizle giriş yapıp Google hesabınızı Hesabım sayfasından bağlayın.");
                    return;
                }
                userId = UserRepository.UsernameExists(username)
                    ? null
                    : UserRepository.Create(username, password, email, email != null, _google.Sub, _google.Email);
            }
            catch (SqlException ex)
            {
                Log.Error("Google ile kayıt: veritabanı hatası", ex);
                ShowMessage("Veritabanına bağlanılamadı.");
                return;
            }

            if (userId == null)
            {
                ShowMessage("Bu kullanıcı adı alınmış.");
                return;
            }

            GoogleAuth.ClearPending(Context);
            Log.Info("Google ile hesap oluşturuldu (kullanıcı " + userId.Value + ").");
            CurrentUser.SignIn(userId.Value, username);
            Response.Redirect("~/Hesap?yeni=1#kurtarma", false);   // Register.aspx ile aynı: kurtarma kodu önerilir
        }

        /// <summary>E-postanın @ öncesinden kurallara uyan bir kullanıcı adı önerir (kullanıcı değiştirebilir).</summary>
        private static string SuggestUsername(string email)
        {
            string local = (email ?? "").Split('@')[0];
            var builder = new StringBuilder();
            foreach (char c in local)
                if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '.' || c == '_' || c == '-')
                    builder.Append(c);
            string name = builder.Length > 26 ? builder.ToString(0, 26) : builder.ToString();
            if (name.Length < 3)
                return "";
            try
            {
                if (!UserRepository.UsernameExists(name))
                    return name;
                var random = new Random();
                for (int i = 0; i < 5; i++)
                {
                    string candidate = name + random.Next(10, 10000);
                    if (!UserRepository.UsernameExists(candidate))
                        return candidate;
                }
            }
            catch (SqlException)
            {
                // Öneri yapılamazsa kutu boş kalır
            }
            return "";
        }

        private void ShowMessage(string message)
        {
            MessagePanel.Visible = true;
            MessageText.Text = message;
        }
    }
}
