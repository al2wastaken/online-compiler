using System;
using System.IO;
using System.Text;
using System.Web.Hosting;

namespace OnlineCompiler
{
    /// <summary>
    /// Basit dosya günlüğü: App_Data\Logs\yyyy-MM-dd.log (IIS App_Data klasörünü tarayıcıya asla sunmaz).
    /// Beklenmeyen hatalar (Global.asax), Docker / veritabanı / Gemini / Turnstile sorunları buraya yazılır.
    /// Şifre, API anahtarı, kullanıcı kodu gibi hassas bilgiler YAZILMAZ. 30 günden eski dosyalar silinir (Maintenance).
    /// </summary>
    public static class Log
    {
        private static readonly object Sync = new object();

        public static string Directory
        {
            get
            {
                string root = HostingEnvironment.MapPath("~/App_Data/Logs")
                              ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "App_Data", "Logs");
                return root;
            }
        }

        public static void Info(string message)
        {
            Write("BILGI", message, null);
        }

        public static void Warn(string message, Exception ex = null)
        {
            Write("UYARI", message, ex);
        }

        public static void Error(string message, Exception ex = null)
        {
            Write("HATA", message, ex);
        }

        private static void Write(string level, string message, Exception ex)
        {
            try
            {
                var line = new StringBuilder();
                line.Append(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff")).Append(" [").Append(level).Append("] ").Append(message);
                if (ex != null)
                    line.AppendLine().Append(ex);
                line.AppendLine();

                lock (Sync)
                {
                    System.IO.Directory.CreateDirectory(Directory);
                    File.AppendAllText(Path.Combine(Directory, DateTime.Now.ToString("yyyy-MM-dd") + ".log"),
                        line.ToString(), Encoding.UTF8);
                }
            }
            catch (Exception)
            {
                // Günlüğe yazılamaması uygulamayı durdurmamalı
            }
        }

        /// <summary>Belirtilen günden eski günlük dosyalarını siler.</summary>
        public static void DeleteOlderThan(int days)
        {
            try
            {
                if (!System.IO.Directory.Exists(Directory))
                    return;
                foreach (string file in System.IO.Directory.GetFiles(Directory, "*.log"))
                {
                    if (File.GetLastWriteTimeUtc(file) < DateTime.UtcNow.AddDays(-days))
                        File.Delete(file);
                }
            }
            catch (Exception ex)
            {
                Warn("Eski günlükler silinemedi", ex);
            }
        }
    }
}
