using System;
using System.Web;
using System.Web.Security;
using System.Web.UI;

namespace OnlineCompiler
{
    /// <summary>
    /// Ana sayfa şablonu. CSRF (siteler arası istek sahteciliği) koruması burada yapılır:
    /// her tarayıcıya rastgele bir jeton çerezi verilir ve sayfanın ViewState'i bu jetona bağlanır.
    /// Başka bir siteden gönderilen sahte bir form, jetonu bilemediği için reddedilir.
    /// (Visual Studio Web Forms şablonundaki standart yöntem.)
    /// </summary>
    public partial class SiteMaster : MasterPage
    {
        private const string AntiXsrfTokenKey = "__AntiXsrfToken";
        private const string AntiXsrfUserNameKey = "__AntiXsrfUserName";
        private string _antiXsrfTokenValue;

        protected void Page_Init(object sender, EventArgs e)
        {
            HttpCookie requestCookie = Request.Cookies[AntiXsrfTokenKey];
            Guid requestCookieGuid;
            if (requestCookie != null && Guid.TryParse(requestCookie.Value, out requestCookieGuid))
            {
                // Çerezdeki jetonu kullan
                _antiXsrfTokenValue = requestCookie.Value;
                Page.ViewStateUserKey = _antiXsrfTokenValue;
            }
            else
            {
                // Yeni jeton üret ve çereze yaz
                _antiXsrfTokenValue = Guid.NewGuid().ToString("N");
                Page.ViewStateUserKey = _antiXsrfTokenValue;

                var responseCookie = new HttpCookie(AntiXsrfTokenKey)
                {
                    HttpOnly = true,
                    Value = _antiXsrfTokenValue
                };
                if (FormsAuthentication.RequireSSL && Request.IsSecureConnection)
                    responseCookie.Secure = true;
                Response.Cookies.Set(responseCookie);
            }

            Page.PreLoad += Master_Page_PreLoad;
        }

        /// <summary>"Çıkış yap": oturum veritabanından silinir, böylece eski çerez de geçersiz olur.</summary>
        protected void LoginStatus_LoggingOut(object sender, System.Web.UI.WebControls.LoginCancelEventArgs e)
        {
            Security.CurrentUser.SignOut();
        }

        /// <summary>
        /// Sayfanın başındaki tema betiğine verilen bilgi (Site.Master): giriş yapılmışsa hesapta kayıtlı tema ve temanın
        /// kaydedileceği adres. Tema değeri ThemeRepository.Allowed listesinden geldiği için betiğe güvenle yazılır.
        /// </summary>
        protected string ThemeBootJson
        {
            get
            {
                string saved = null, saveUrl = null;
                int? userId = Security.CurrentUser.Id;
                if (userId.HasValue)
                {
                    saveUrl = ResolveUrl("~/Tema.ashx");
                    try { saved = Data.ThemeRepository.Get(userId.Value); }
                    catch (System.Data.SqlClient.SqlException) { }   // veritabanına ulaşılamazsa tarayıcıdaki seçim kullanılır
                }
                var json = new System.Web.Script.Serialization.JavaScriptSerializer()
                    .Serialize(new System.Collections.Generic.Dictionary<string, object> { { "saved", saved }, { "saveUrl", saveUrl } });
                return json.Replace("<", "\\u003c");
            }
        }

        protected void Master_Page_PreLoad(object sender, EventArgs e)
        {
            if (!IsPostBack)
            {
                // Jetonu ve kullanıcı adını ViewState'e koy
                ViewState[AntiXsrfTokenKey] = Page.ViewStateUserKey;
                ViewState[AntiXsrfUserNameKey] = Context.User.Identity.Name ?? string.Empty;
            }
            else
            {
                // Geri gönderilen formdaki jeton, çerezdekiyle aynı olmalı
                if ((string)ViewState[AntiXsrfTokenKey] != _antiXsrfTokenValue
                    || (string)ViewState[AntiXsrfUserNameKey] != (Context.User.Identity.Name ?? string.Empty))
                {
                    throw new InvalidOperationException("Anti-XSRF jeton doğrulaması başarısız oldu.");
                }
            }
        }
    }
}
