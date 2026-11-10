using System;
using System.Web;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// Terminal için WebSocket uç noktası (ws://site/Terminal.ashx).
    /// Bağlantı kabul edildikten sonra tüm iş <see cref="TerminalSession"/> sınıfında yapılır.
    /// </summary>
    public class TerminalHandler : IHttpHandler
    {
        public bool IsReusable
        {
            get { return false; }
        }

        public void ProcessRequest(HttpContext context)
        {
            if (!context.IsWebSocketRequest)
            {
                context.Response.StatusCode = 400;
                context.Response.Write("Bu adres yalnızca WebSocket bağlantısı kabul eder.");
                return;
            }

            // Başka bir sitenin, kullanıcının tarayıcısı üzerinden bu uç noktaya bağlanmasını engelle
            // (Cross-Site WebSocket Hijacking). Tarayıcılar Origin başlığını her zaman gönderir.
            string origin = context.Request.Headers["Origin"];
            string expectedOrigin = context.Request.Url.GetLeftPart(UriPartial.Authority);
            if (!string.Equals(origin, expectedOrigin, StringComparison.OrdinalIgnoreCase))
            {
                context.Response.StatusCode = 403;
                return;
            }

            // WebSocket içinde HttpContext.Current kullanılamaz: kullanıcı ve IP bilgisini şimdi al
            int? userId = CurrentUser.Id;
            string clientIp = Security.ClientIp.Get(context.Request);   // Cloudflare arkasında gerçek kullanıcı IP'si

            context.AcceptWebSocketRequest(socketContext =>
                new TerminalSession(socketContext.WebSocket, userId, clientIp).RunAsync());
        }
    }
}
