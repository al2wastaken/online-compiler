using System;
using System.Data;
using System.Data.SqlClient;
using OnlineCompiler.Ai;

namespace OnlineCompiler.Data
{
    /// <summary>Kullanıcının token bütçesi: ne kadar kullandı, ne kadar kaldı, ne zaman açılır.</summary>
    public class AiQuotaStatus
    {
        public int Budget { get; set; }
        public int Used { get; set; }
        public int Remaining
        {
            get { return Math.Max(0, Budget - Used); }
        }
        /// <summary>Kullanılan yüzde (0-100). Arayüz bütçeyi yüzde olarak gösterir.</summary>
        public int PercentUsed
        {
            get { return Budget <= 0 ? 100 : (int)Math.Min(100, Math.Round(Used * 100.0 / Budget)); }
        }
        /// <summary>Giriş yapmış kullanıcıda, en eski kullanımın pencereden çıkmasına kalan süre (saniye).</summary>
        public int ResetSeconds { get; set; }
    }

    /// <summary>
    /// Yapay zekâ kullanım kayıtları (dbo.AiUsage). Her satır bir Gemini çağrısıdır ve token sayılarını,
    /// bunlardan hesaplanan bütçe birimini (Birim) ve kullanılan modeli içerir.
    ///   - Giriş yapmış kullanıcı: son windowHours saatteki SUM(Birim) bütçeyi geçemez (kayan pencere).
    ///   - Giriş yapmamış kullanıcı: süre sınırı yok; IP, tarayıcı parmak izi veya cihaz anahtarından BİRİNE ait
    ///     tüm kullanımların toplamı sayılır (gizli sekme veya çerez silme bütçeyi sıfırlamaz).
    ///   - Model başına günlük istek sayısı (Gemini ücretsiz katmanının RPD sınırı): o modelin Pasifik saatine göre
    ///     bugünkü satır sayısı.
    /// Bir kullanıcı aynı anda tek tur çalıştırabildiği için (bkz. ChatJobs) bütçe en fazla bir model çağrısı kadar aşılabilir.
    /// </summary>
    public static class AiUsageRepository
    {
        private const byte Succeeded = 1;

        public static AiQuotaStatus GetStatus(int? userId, string ip, string fingerprint, string device)
        {
            var status = new AiQuotaStatus { Budget = userId.HasValue ? AiService.UserBudget : AiService.GuestBudget };
            string sql = userId.HasValue
                // Giriş yapmış: kayan pencere. Bütçe dolunca, en eski kullanım pencereden çıktıkça yer açılır.
                ? "SELECT ISNULL(SUM(Birim), 0), DATEDIFF(SECOND, SYSUTCDATETIME(), DATEADD(HOUR, @Window, MIN(Tarih))) " +
                  "FROM dbo.AiUsage WHERE UserId = @UserId AND Durum = 1 AND Tarih > DATEADD(HOUR, -@Window, SYSUTCDATETIME())"
                : "SELECT ISNULL(SUM(Birim), 0), 0 FROM dbo.AiUsage WHERE UserId IS NULL AND Durum = 1 " +
                  "AND (IpAdresi = @Ip OR ParmakIzi = @ParmakIzi OR CihazAnahtari = @Cihaz)";

            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                AddIdentity(command, userId, ip, fingerprint, device);
                command.Parameters.Add("@Window", SqlDbType.Int).Value = AiService.UserWindowHours;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    reader.Read();
                    status.Used = reader.GetInt32(0);
                    status.ResetSeconds = reader.IsDBNull(1) ? 0 : Math.Max(0, reader.GetInt32(1));
                }
            }
            return status;
        }

        /// <summary>Bir Gemini çağrısını kaydeder (yalnızca başarılı çağrılar; başarısız çağrı bütçe yemez).</summary>
        public static void Record(int? userId, string ip, string fingerprint, string device,
            string model, AiTokens tokens, int units)
        {
            const string sql =
                "INSERT INTO dbo.AiUsage (UserId, IpAdresi, ParmakIzi, CihazAnahtari, Durum, Model, Birim, " +
                "GirdiToken, OnbellekToken, CiktiToken, DusunceToken) " +
                "VALUES (@UserId, @Ip, @ParmakIzi, @Cihaz, @Durum, @Model, @Birim, @Girdi, @Onbellek, @Cikti, @Dusunce)";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                AddIdentity(command, userId, ip, fingerprint, device);
                command.Parameters.Add("@Durum", SqlDbType.TinyInt).Value = Succeeded;
                command.Parameters.Add("@Model", SqlDbType.NVarChar, 60).Value = model;
                command.Parameters.Add("@Birim", SqlDbType.Int).Value = units;
                command.Parameters.Add("@Girdi", SqlDbType.Int).Value = tokens.Input;
                command.Parameters.Add("@Onbellek", SqlDbType.Int).Value = tokens.Cached;
                command.Parameters.Add("@Cikti", SqlDbType.Int).Value = tokens.Output;
                command.Parameters.Add("@Dusunce", SqlDbType.Int).Value = tokens.Thoughts;
                command.ExecuteNonQuery();
            }
        }

        /// <summary>Modelin bugün (Pasifik saatiyle; Gemini'nin günlük sınırı o saatte sıfırlanır) kaç kez çağrıldığı.</summary>
        public static int RequestsToday(string model)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT COUNT(*) FROM dbo.AiUsage WHERE Model = @Model AND Durum = 1 AND Tarih >= @Start", connection))
            {
                command.Parameters.Add("@Model", SqlDbType.NVarChar, 60).Value = model;
                command.Parameters.Add("@Start", SqlDbType.DateTime2).Value = PacificMidnightUtc();
                return (int)command.ExecuteScalar();
            }
        }

        /// <summary>Pasifik saatine göre bugünün başlangıcı (UTC olarak).</summary>
        private static DateTime PacificMidnightUtc()
        {
            TimeZoneInfo pacific;
            try { pacific = TimeZoneInfo.FindSystemTimeZoneById("Pacific Standard Time"); }
            catch (TimeZoneNotFoundException) { return DateTime.UtcNow.Date; }
            DateTime localNow = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, pacific);
            return TimeZoneInfo.ConvertTimeToUtc(localNow.Date, pacific);
        }

        private static void AddIdentity(SqlCommand command, int? userId, string ip, string fingerprint, string device)
        {
            command.Parameters.Add("@UserId", SqlDbType.Int).Value = Db.ToDbValue(userId);
            command.Parameters.Add("@Ip", SqlDbType.NVarChar, 45).Value = ip ?? "";
            command.Parameters.Add("@ParmakIzi", SqlDbType.Char, 64).Value = Db.ToDbValue(fingerprint);
            command.Parameters.Add("@Cihaz", SqlDbType.Char, 32).Value = Db.ToDbValue(device);
        }
    }
}
