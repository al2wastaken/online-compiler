using System;
using System.Collections.Generic;
using System.Configuration;
using System.IO;
using System.Net;
using System.Text;
using System.Web;
using System.Web.Script.Serialization;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// Cloudflare Turnstile ("ben robot değilim" doğrulaması). Kayıt ve şifre sıfırlama formlarında, toplu sahte hesap
    /// açmaya (ve bu hesaplarla AI kotasını katlamaya) karşı kullanılır.
    ///
    /// Tarayıcıdaki pencere bir jeton üretir ("cf-turnstile-response" form alanı); sunucu bu jetonu gizli anahtarla
    /// Cloudflare'a doğrulatır. Jeton tek kullanımlıktır ve birkaç dakika geçerlidir.
    ///
    /// Ayarlar: TurnstileSiteKey (web.config, herkese açık), TurnstileSecret (Secrets.config, gizli).
    /// Geliştirmede Cloudflare'ın her zaman geçen test anahtarları kullanılır.
    /// </summary>
    public static class Turnstile
    {
        private const string VerifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
        public const string FormField = "cf-turnstile-response";

        public static string SiteKey
        {
            get { return (ConfigurationManager.AppSettings["TurnstileSiteKey"] ?? "").Trim(); }
        }

        private static string Secret
        {
            get { return (ConfigurationManager.AppSettings["TurnstileSecret"] ?? "").Trim(); }
        }

        /// <summary>Site anahtarı yoksa doğrulama kapalıdır (form da pencereyi göstermez).</summary>
        public static bool Enabled
        {
            get { return SiteKey.Length > 0; }
        }

        /// <summary>Forma konacak doğrulama penceresi (doğrulama kapalıysa boş).</summary>
        public static string WidgetHtml
        {
            get
            {
                if (!Enabled)
                    return "";
                return "<div class=\"cf-turnstile mb-3\" data-sitekey=\"" + HttpUtility.HtmlAttributeEncode(SiteKey) +
                       "\" data-language=\"tr\" data-theme=\"auto\"></div>" +
                       "<script src=\"https://challenges.cloudflare.com/turnstile/v0/api.js\" async defer></script>";
            }
        }

        /// <summary>Formdaki jetonu doğrular. Sorun yoksa null, varsa kullanıcıya gösterilecek mesaj.</summary>
        public static string Verify(HttpRequest request)
        {
            if (!Enabled)
                return null;
            if (Secret.Length == 0)
            {
                Log.Error("Turnstile site anahtarı var ama TurnstileSecret (Secrets.config) yok.");
                return "Doğrulama şu an yapılamıyor. Lütfen daha sonra tekrar deneyin.";
            }

            string token = request.Form[FormField];
            if (string.IsNullOrEmpty(token) || token.Length > 2048)
                return "Lütfen \"robot değilim\" doğrulamasını tamamlayın.";

            try
            {
                string body = "secret=" + Uri.EscapeDataString(Secret) +
                              "&response=" + Uri.EscapeDataString(token) +
                              "&remoteip=" + Uri.EscapeDataString(ClientIp.Get(request));
                var http = (HttpWebRequest)WebRequest.Create(VerifyUrl);
                http.Method = "POST";
                http.ContentType = "application/x-www-form-urlencoded";
                http.Timeout = 10000;
                byte[] bytes = Encoding.UTF8.GetBytes(body);
                using (Stream stream = http.GetRequestStream())
                    stream.Write(bytes, 0, bytes.Length);

                string json;
                using (var response = (HttpWebResponse)http.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                    json = reader.ReadToEnd();

                var result = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
                object success;
                if (result != null && result.TryGetValue("success", out success) && success is bool && (bool)success)
                    return null;
                return "Doğrulama başarısız oldu veya süresi doldu. Lütfen tekrar deneyin.";
            }
            catch (WebException ex)
            {
                Log.Error("Turnstile doğrulamasına ulaşılamadı", ex);
                return "Doğrulama şu an yapılamıyor. Lütfen birkaç saniye sonra tekrar deneyin.";
            }
        }
    }
}
