using System;
using System.Collections.Generic;
using System.Linq;
using System.Web;
using System.Web.Optimization;
using System.Web.Routing;
using System.Web.Security;
using System.Web.SessionState;

namespace OnlineCompiler
{
    public class Global : HttpApplication
    {
        private const int MinPoolThreads = 50;

        void Application_Start(object sender, EventArgs e)
        {
            // Uygulama başlangıcında çalışan kod
            RouteConfig.RegisterRoutes(RouteTable.Routes);
            BundleConfig.RegisterBundles(BundleTable.Bundles);

            // .NET başlangıçta CPU sayısı kadar hazır iş parçacığı tutar, fazlasını saniyede 1-2 tane ekler.
            // Bazı istekler uzun süre bekler (ör. yapay zekâ cevabı 5-20 sn); aynı anda çok kullanıcı gelince
            // yeni istekler sırada beklemesin diye alt sınırı yükseltiyoruz (yalnızca alt sınır; boşta kalanlar
            // zamanla kapanır). Kod çalıştırmadaki bloklayan işler zaten kendi iş parçacıklarında çalışır.
            int workers, io;
            System.Threading.ThreadPool.GetMinThreads(out workers, out io);
            System.Threading.ThreadPool.SetMinThreads(Math.Max(workers, MinPoolThreads), Math.Max(io, MinPoolThreads));

            Log.Info("Uygulama başladı.");
            Maintenance.Start();   // eski günlük / AI kaydı / oturum temizliği (6 saatte bir)
        }

        void Application_End(object sender, EventArgs e)
        {
            Log.Info("Uygulama durduruluyor (" + System.Web.Hosting.HostingEnvironment.ShutdownReason + ").");
        }

        /// <summary>
        /// Yakalanmamış her hata günlüğe yazılır (App_Data\Logs). Kullanıcı genel hata sayfasını görür
        /// (Errors/Error.aspx); ayrıntılar yalnızca günlükte kalır. 404'ler hata sayılmaz.
        /// </summary>
        void Application_Error(object sender, EventArgs e)
        {
            Exception ex = Server.GetLastError();
            var http = ex as HttpException;
            if (http != null && http.GetHttpCode() == 404)
                return;
            string where = "";
            try
            {
                where = Request.HttpMethod + " " + Request.Url.AbsolutePath + " (IP " + Security.ClientIp.Get(Request) + ")";
            }
            catch (HttpException)
            {
                // istek bilgisi okunamıyorsa (ör. uygulama başlarken) yalnızca hatayı yaz
            }
            Log.Error("Yakalanmamış hata: " + where, ex);
        }

        /// <summary>
        /// Her istekte, giriş çerezi çözüldükten hemen sonra: çerezdeki oturum veritabanında hâlâ açık mı?
        /// Çıkış yapılmış bir oturumun çerezi (çalınmış olsa bile) burada reddedilir.
        /// </summary>
        void Application_PostAuthenticateRequest(object sender, EventArgs e)
        {
            Security.CurrentUser.ValidateSession(Context);
        }

        /// <summary>
        /// İsteğin hangi sayfaya gideceği belli olunca: giriş yapmış kullanıcının e-posta adresi doğrulanmamışsa
        /// EpostaDogrula sayfasına yönlendirilir (muaf sayfalar: Security/EmailVerification.RedirectIfNeeded).
        /// </summary>
        void Application_PostMapRequestHandler(object sender, EventArgs e)
        {
            Security.EmailVerification.RedirectIfNeeded(Context);
        }
    }
}