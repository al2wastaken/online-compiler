using System.Collections.Generic;
using System.Data.SqlClient;
using System.IO;
using System.Web;
using System.Web.Script.Serialization;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// Giriş yapmış kullanıcının site temasını hesabına kaydeder (Scripts/theme.js kullanır).
    ///   POST Tema.ashx   gövde: {"theme":"monokai"} → {"ok":true}
    /// Misafirde tema yalnızca tarayıcıda saklanır, bu uç nokta çağrılmaz (401 döner).
    /// CSRF: Workspace.ashx ile aynı kontrol (X-OC-Request başlığı + JSON + aynı Origin).
    /// </summary>
    public class ThemeHandler : IHttpHandler
    {
        public bool IsReusable
        {
            get { return true; }
        }

        public void ProcessRequest(HttpContext context)
        {
            context.Response.ContentType = "application/json";
            context.Response.Charset = "utf-8";
            context.Response.Cache.SetNoStore();
            context.Response.SuppressFormsAuthenticationRedirect = true;

            int? userId = CurrentUser.Id;
            if (!userId.HasValue) { Write(context, 401, "{\"error\":\"Giriş gerekli.\"}"); return; }
            if (context.Request.HttpMethod != "POST" || !WorkspaceHandler.IsTrustedPost(context))
            {
                Write(context, 403, "{\"error\":\"İstek reddedildi.\"}");
                return;
            }

            string theme = null;
            try
            {
                if (context.Request.ContentLength > 1024) { Write(context, 413, "{\"error\":\"İstek çok büyük.\"}"); return; }
                string body;
                using (var reader = new StreamReader(context.Request.InputStream))
                    body = reader.ReadToEnd();
                var json = new JavaScriptSerializer().DeserializeObject(body) as Dictionary<string, object>;
                object value;
                if (json != null && json.TryGetValue("theme", out value)) theme = value as string;
            }
            catch (System.ArgumentException) { }

            if (theme == null || !ThemeRepository.Allowed.Contains(theme))
            {
                Write(context, 400, "{\"error\":\"Geçersiz tema.\"}");
                return;
            }
            try
            {
                ThemeRepository.Set(userId.Value, theme);
                Write(context, 200, "{\"ok\":true}");
            }
            catch (SqlException)
            {
                Write(context, 503, "{\"error\":\"Veritabanına bağlanılamadı.\"}");
            }
        }

        private static void Write(HttpContext context, int status, string json)
        {
            context.Response.StatusCode = status;
            context.Response.Write(json);
        }
    }
}
