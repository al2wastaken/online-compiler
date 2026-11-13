using System;
using System.Configuration;
using System.Data;
using System.Data.SqlClient;
using System.Threading;
using OnlineCompiler.Data;

namespace OnlineCompiler
{
    /// <summary>
    /// Düzenli bakım (uygulama açılınca ve sonra 6 saatte bir): saklama süresi dolan kayıtları siler.
    ///   - Günlük dosyaları        : LogRetentionDays (varsayılan 30 gün)
    ///   - AI kullanım kayıtları   : AiUsageRetentionDays (varsayılan 90 gün; IP ve parmak izi özeti içerir, KVKK)
    ///   - Süresi dolmuş oturumlar : 7 gün (SessionRepository.MaxSessionDays)
    /// Not: Misafirin AI hakkı süresiz olduğu için kayıt silinince aynı IP/tarayıcı tekrar 1 hak kazanır (90 günde bir).
    /// </summary>
    public static class Maintenance
    {
        private static Timer _timer;

        public static void Start()
        {
            // İlk çalıştırma 1 dakika sonra (uygulama açılışını yavaşlatmasın), sonra 6 saatte bir
            _timer = new Timer(_ => Run(), null, TimeSpan.FromMinutes(1), TimeSpan.FromHours(6));
        }

        public static void Run()
        {
            try
            {
                Log.DeleteOlderThan(ReadInt("LogRetentionDays", 30));

                const string sql =
                    "DELETE FROM dbo.AiUsage WHERE Tarih < DATEADD(DAY, -@AiDays, SYSUTCDATETIME()); " +
                    "DELETE FROM dbo.Oturumlar WHERE OlusturmaTarihi < DATEADD(DAY, -@SessionDays, SYSUTCDATETIME()); " +
                    "DELETE FROM dbo.EpostaKodlari WHERE SonGecerlilik < SYSUTCDATETIME();";   // süresi dolmuş doğrulama kodları
                using (SqlConnection connection = Db.OpenConnection())
                using (var command = new SqlCommand(sql, connection))
                {
                    command.Parameters.Add("@AiDays", SqlDbType.Int).Value = ReadInt("AiUsageRetentionDays", 90);
                    command.Parameters.Add("@SessionDays", SqlDbType.Int).Value = SessionRepository.MaxSessionDays;
                    command.ExecuteNonQuery();
                }
            }
            catch (Exception ex)
            {
                Log.Warn("Bakım işi tamamlanamadı", ex);
            }
        }

        private static int ReadInt(string key, int defaultValue)
        {
            int value;
            return int.TryParse(ConfigurationManager.AppSettings[key], out value) && value > 0 ? value : defaultValue;
        }
    }
}
