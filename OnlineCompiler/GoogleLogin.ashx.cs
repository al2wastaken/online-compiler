using System;
using System.Data.SqlClient;
using System.Web;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// "Google ile devam et" (ayrıntılar: Security/GoogleAuth.cs).
    ///
    ///   GET /GoogleLogin.ashx[?ReturnUrl=/...]     → Google'a yönlendirir (giriş veya kayıt)
    ///   GET /GoogleLogin.ashx?mode=link            → Hesabım'dan: giriş yapmış kullanıcıya Google hesabı bağlar
    ///   GET /GoogleLogin.ashx?code=...&amp;state=...   → Google'dan geri dönüş
    ///
    /// Geri dönüşte Google hesabı (sub) bir kullanıcıya bağlıysa o kullanıcıyla oturum açılır (CurrentUser.SignIn: normal
    /// girişle aynı oturum sistemi). Bağlı değilse otomatik bağlama YAPILMAZ: kullanıcı GoogleKayit sayfasında yeni bir
    /// hesap için kullanıcı adı ve şifre seçer. Var olan bir hesaba Google bağlamak yalnızca o hesapla (şifreyle) giriş
    /// yapmışken Hesabım sayfasından olur. Sonuçlar sayfalara ?google=kod ile bildirilir (GoogleAuth.MessageFor).
    /// </summary>
    public class GoogleLoginHandler : IHttpHandler
    {
        public bool IsReusable
        {
            get { return true; }
        }

        public void ProcessRequest(HttpContext context)
        {
            context.Response.Cache.SetCacheability(HttpCacheability.NoCache);
            if (!GoogleAuth.Enabled)
            {
                Go(context, "~/Login");
                return;
            }

            HttpRequest request = context.Request;
            if (request.QueryString["state"] != null || request.QueryString["code"] != null || request.QueryString["error"] != null)
                HandleCallback(context);
            else
                Start(context);
        }

        /// <summary>1. adım: Google'ın giriş sayfasına yönlendir.</summary>
        private static void Start(HttpContext context)
        {
            bool link = context.Request.QueryString["mode"] == "link";
            int? userId = CurrentUser.Id;
            if (link && !userId.HasValue)
            {
                Go(context, "~/Login");
                return;
            }

            string returnUrl = GoogleAuth.SafeReturnUrl(context.Request.QueryString["ReturnUrl"]);
            string googleUrl = GoogleAuth.StartLogin(context, link ? "link" : "login", link ? userId.Value : 0, returnUrl);
            context.Response.Redirect(googleUrl, false);
            context.ApplicationInstance.CompleteRequest();
        }

        /// <summary>2-3. adım: Google'dan dönüş.</summary>
        private static void HandleCallback(HttpContext context)
        {
            HttpRequest request = context.Request;

            // state çerezdekiyle aynı olmalı (başka bir sitenin başlattığı / tekrar kullanılan istekler reddedilir)
            GoogleAuth.LoginRequest login = GoogleAuth.TakeLoginRequest(context, request.QueryString["state"]);
            if (login == null)
            {
                Go(context, "~/Login?google=sure");
                return;
            }
            bool link = login.Mode == "link";
            string back = link ? "~/Hesap" : "~/Login";

            string error = request.QueryString["error"];
            if (error != null)
            {
                Go(context, back + "?google=" + (error == "access_denied" ? "iptal" : "hata"));
                return;
            }

            TimeSpan retryAfter;
            if (!RunnerService.LoginLimiter.TryAcquire(ClientIp.Get(request), out retryAfter))
            {
                Go(context, back + "?google=cok");
                return;
            }

            string code = request.QueryString["code"];
            GoogleAuth.GoogleUser google = string.IsNullOrEmpty(code) ? null : GoogleAuth.ExchangeCode(request, code, login);
            if (google == null)
            {
                Go(context, back + "?google=hata");
                return;
            }

            try
            {
                Tuple<int, string> owner = UserRepository.FindByGoogleSub(google.Sub);
                if (link)
                    LinkToCurrentUser(context, login, google, owner);
                else if (owner != null)
                {
                    CurrentUser.SignIn(owner.Item1, owner.Item2);
                    EmailVerification.AcceptGoogleEmail(owner.Item1, google);   // e-postası doğrulanmamışsa Google'ınki sayılır
                    Log.Info("Google ile giriş (kullanıcı " + owner.Item1 + ").");
                    Go(context, login.ReturnUrl ?? "~/");
                }
                else if (!google.EmailVerified)
                    Go(context, "~/Login?google=dogrulanmamis");
                else
                {
                    // Hesap yok: kullanıcı adı ve şifre seçtikten sonra açılır (GoogleKayit.aspx)
                    GoogleAuth.SavePending(context, google);
                    Go(context, "~/GoogleKayit");
                }
            }
            catch (SqlException ex)
            {
                Log.Error("Google girişi: veritabanı hatası", ex);
                Go(context, back + "?google=hata");
            }
        }

        private static void LinkToCurrentUser(HttpContext context, GoogleAuth.LoginRequest login, GoogleAuth.GoogleUser google,
                                              Tuple<int, string> owner)
        {
            // Bağlamayı başlatan kullanıcı hâlâ aynı oturumda olmalı
            int? userId = CurrentUser.Id;
            if (!userId.HasValue || userId.Value != login.LinkUserId)
            {
                Go(context, "~/Login?google=sure");
                return;
            }
            if (owner != null)
            {
                Go(context, "~/Hesap?google=" + (owner.Item1 == userId.Value ? "baglandi" : "baskasi"));
                return;
            }
            if (!UserRepository.LinkGoogle(userId.Value, google.Sub, google.Email))
            {
                Go(context, "~/Hesap?google=zaten");
                return;
            }
            EmailVerification.AcceptGoogleEmail(userId.Value, google);
            Log.Info("Google hesabı bağlandı (kullanıcı " + userId.Value + ").");
            Go(context, "~/Hesap?google=baglandi");
        }

        private static void Go(HttpContext context, string url)
        {
            context.Response.Redirect(url, false);
            context.ApplicationInstance.CompleteRequest();
        }
    }
}
