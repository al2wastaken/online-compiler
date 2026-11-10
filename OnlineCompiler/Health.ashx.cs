using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.IO;
using System.Web;
using System.Web.Script.Serialization;
using OnlineCompiler.Data;

namespace OnlineCompiler
{
    /// <summary>
    /// Sağlık kontrolü: GET /Health.ashx → 200 {"status":"ok",...} veya 503 {"status":"hata",...}.
    /// Dışarıdan bir izleme servisi (ör. UptimeRobot) bu adresi birkaç dakikada bir yoklayıp sorun olunca haber verir.
    ///
    /// Kontroller: veritabanı (SELECT 1), Docker motoru (docker version), çalışma klasörünün diskindeki boş alan.
    /// Sonuç 30 sn bellekte tutulur: sık yoklama sunucuyu yormaz. Hata ayrıntıları dışarıya verilmez, günlüğe yazılır.
    /// </summary>
    public class HealthHandler : IHttpHandler
    {
        private const int CacheSeconds = 30;
        private const long MinFreeBytes = 2L * 1024 * 1024 * 1024;   // 2 GB'tan az boş alan = uyarı

        private static readonly object Sync = new object();
        private static DateTime _checkedAt = DateTime.MinValue;
        private static Dictionary<string, object> _last;
        private static bool _lastOk;

        public bool IsReusable
        {
            get { return true; }
        }

        public void ProcessRequest(HttpContext context)
        {
            Dictionary<string, object> result;
            bool ok;
            lock (Sync)
            {
                if (_last == null || (DateTime.UtcNow - _checkedAt).TotalSeconds > CacheSeconds)
                {
                    _last = Check(out _lastOk);
                    _checkedAt = DateTime.UtcNow;
                }
                result = _last;
                ok = _lastOk;
            }

            context.Response.ContentType = "application/json";
            context.Response.Cache.SetCacheability(HttpCacheability.NoCache);
            context.Response.StatusCode = ok ? 200 : 503;
            context.Response.TrySkipIisCustomErrors = true;
            context.Response.Write(new JavaScriptSerializer().Serialize(result));
        }

        private static Dictionary<string, object> Check(out bool ok)
        {
            string database = "ok", docker = "ok", disk = "ok";
            double freeGb = -1;

            try
            {
                using (SqlConnection connection = Db.OpenConnection())
                using (var command = new SqlCommand("SELECT 1", connection))
                    command.ExecuteScalar();
            }
            catch (Exception ex)
            {
                database = "hata";
                Log.Error("Sağlık kontrolü: veritabanına ulaşılamadı", ex);
            }

            string dockerError = RunnerService.Runner.CheckDocker();
            if (dockerError != null)
            {
                docker = "hata";
                Log.Error("Sağlık kontrolü: Docker kullanılamıyor: " + dockerError);
            }

            try
            {
                string root = Path.GetPathRoot(RunnerService.Runner.WorkRoot);
                var drive = new DriveInfo(root);
                freeGb = Math.Round(drive.AvailableFreeSpace / 1024.0 / 1024 / 1024, 1);
                if (drive.AvailableFreeSpace < MinFreeBytes)
                {
                    disk = "az";
                    Log.Warn("Sağlık kontrolü: diskte " + freeGb + " GB boş alan kaldı.");
                }
            }
            catch (Exception ex)
            {
                disk = "bilinmiyor";
                Log.Warn("Sağlık kontrolü: disk bilgisi okunamadı", ex);
            }

            ok = database == "ok" && docker == "ok" && disk != "az";
            return new Dictionary<string, object>
            {
                { "status", ok ? "ok" : "hata" },
                { "database", database },
                { "docker", docker },
                { "disk", disk },
                { "diskFreeGb", freeGb },
                { "checkedAtUtc", DateTime.UtcNow.ToString("o") }
            };
        }
    }
}
