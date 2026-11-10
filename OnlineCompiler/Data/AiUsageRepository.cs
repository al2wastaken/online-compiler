using System;
using System.Data;
using System.Data.SqlClient;

namespace OnlineCompiler.Data
{
    /// <summary>Yapay zekâ kotasının durumu: kaç hak kullanıldı, kaç kaldı, ne zaman açılır.</summary>
    public class AiQuotaStatus
    {
        public int Limit { get; set; }
        public int Used { get; set; }
        /// <summary>Site geneli günlük AI sınırı (AiDailyLimit) doldu mu? Dolduysa kimsenin hakkı kalmaz.</summary>
        public bool DailyLimitReached { get; set; }
        public int Remaining
        {
            get { return DailyLimitReached ? 0 : Math.Max(0, Limit - Used); }
        }
        /// <summary>Giriş yapmış kullanıcıda, bir hakkın yeniden açılmasına kalan süre (hak varsa 0).</summary>
        public int RetryAfterSeconds { get; set; }
        /// <summary>TryReserve başarılıysa ayrılan kaydın Id'si; değilse null.</summary>
        public long? ReservationId { get; set; }
    }

    /// <summary>
    /// Yapay zekâ kullanım kayıtları (dbo.AiUsage) ve kota kuralları:
    ///   - Giriş yapmamış: IP, tarayıcı parmak izi veya cihaz anahtarından BİRİ daha önce kullanıldıysa hak yoktur.
    ///   - Giriş yapmış  : son windowMinutes dakikadaki kullanım sayısı userLimit'i geçemez.
    /// Kontrol ve kayıt tek bir transaction içinde, uygulama kilidi (sp_getapplock) altında yapılır. Böylece aynı anda
    /// gönderilen istekler kontrolü birlikte geçip sınırı aşamaz (yarış durumu / race condition olmaz).
    /// Sınır veritabanında tutulduğu için uygulama yeniden başlayınca sıfırlanmaz.
    /// </summary>
    public static class AiUsageRepository
    {
        private const byte Pending = 0, Succeeded = 1, Failed = 2;

        // Yarıda kalmış (ör. sunucu kapandı) "sürüyor" kayıtları bu süreden sonra başarısız sayılır
        private const int StalePendingMinutes = 10;

        /// <summary>Durumu döndürür, hiçbir şey kaydetmez (pencerede kalan hakkı göstermek için).</summary>
        public static AiQuotaStatus GetStatus(int? userId, string ip, string fingerprint, string device,
            int guestLimit, int userLimit, int windowMinutes)
        {
            using (SqlConnection connection = Db.OpenConnection())
                return Count(connection, null, userId, ip, fingerprint, device, guestLimit, userLimit, windowMinutes);
        }

        /// <summary>
        /// Hak varsa bir kullanım kaydı açar (Durum = sürüyor) ve Id'sini ReservationId'de döndürür.
        /// Hak yoksa ReservationId null'dır. Gemini çağrısından sonra mutlaka <see cref="Complete"/> çağrılmalıdır.
        /// </summary>
        public static AiQuotaStatus TryReserve(int? userId, string ip, string fingerprint, string device,
            int guestLimit, int userLimit, int windowMinutes)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (SqlTransaction transaction = connection.BeginTransaction())
            {
                // Tüm kota kontrollerini sıraya sok: kilit transaction bitince kendiliğinden bırakılır
                using (var command = new SqlCommand("sp_getapplock", connection, transaction))
                {
                    command.CommandType = CommandType.StoredProcedure;
                    command.Parameters.Add("@Resource", SqlDbType.NVarChar, 255).Value = "AiUsage";
                    command.Parameters.Add("@LockMode", SqlDbType.VarChar, 32).Value = "Exclusive";
                    command.Parameters.Add("@LockOwner", SqlDbType.VarChar, 32).Value = "Transaction";
                    command.Parameters.Add("@LockTimeout", SqlDbType.Int).Value = 10000;
                    var result = command.Parameters.Add("@Result", SqlDbType.Int);
                    result.Direction = ParameterDirection.ReturnValue;
                    command.ExecuteNonQuery();
                    if ((int)result.Value < 0)
                        throw new TimeoutException("Yapay zekâ kotası kilidi alınamadı.");
                }

                using (var command = new SqlCommand(
                    "UPDATE dbo.AiUsage SET Durum = @Failed WHERE Durum = @Pending AND Tarih < DATEADD(MINUTE, -@Stale, SYSUTCDATETIME())",
                    connection, transaction))
                {
                    command.Parameters.Add("@Failed", SqlDbType.TinyInt).Value = Failed;
                    command.Parameters.Add("@Pending", SqlDbType.TinyInt).Value = Pending;
                    command.Parameters.Add("@Stale", SqlDbType.Int).Value = StalePendingMinutes;
                    command.ExecuteNonQuery();
                }

                AiQuotaStatus status = Count(connection, transaction, userId, ip, fingerprint, device, guestLimit, userLimit, windowMinutes);
                if (status.Remaining > 0)
                {
                    const string insert =
                        "INSERT INTO dbo.AiUsage (UserId, IpAdresi, ParmakIzi, CihazAnahtari, Durum) OUTPUT INSERTED.Id " +
                        "VALUES (@UserId, @Ip, @ParmakIzi, @Cihaz, @Pending)";
                    using (var command = new SqlCommand(insert, connection, transaction))
                    {
                        AddIdentity(command, userId, ip, fingerprint, device);
                        command.Parameters.Add("@Pending", SqlDbType.TinyInt).Value = Pending;
                        status.ReservationId = (long)command.ExecuteScalar();
                    }
                    status.Used++;
                }
                transaction.Commit();
                return status;
            }
        }

        /// <summary>Ayrılan kaydı sonuçlandırır. Başarısız kullanım hakkı yemez.</summary>
        public static void Complete(long reservationId, bool success, string model)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("UPDATE dbo.AiUsage SET Durum = @Durum, Model = @Model WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Durum", SqlDbType.TinyInt).Value = success ? Succeeded : Failed;
                command.Parameters.Add("@Model", SqlDbType.NVarChar, 60).Value = Db.ToDbValue(model);
                command.Parameters.Add("@Id", SqlDbType.BigInt).Value = reservationId;
                command.ExecuteNonQuery();
            }
        }

        /// <summary>Hakkı yiyen (sürüyor veya başarılı) kullanımları sayar.</summary>
        private static AiQuotaStatus Count(SqlConnection connection, SqlTransaction transaction, int? userId,
            string ip, string fingerprint, string device, int guestLimit, int userLimit, int windowMinutes)
        {
            var status = new AiQuotaStatus { Limit = userId.HasValue ? userLimit : guestLimit };

            string sql = userId.HasValue
                // Giriş yapmış: kayan pencere. En eski kullanımın süresi dolunca bir hak açılır.
                ? "SELECT COUNT(*), DATEDIFF(SECOND, SYSUTCDATETIME(), DATEADD(MINUTE, @Window, MIN(Tarih))) " +
                  "FROM dbo.AiUsage WHERE UserId = @UserId AND Durum IN (0, 1) " +
                  "AND Tarih > DATEADD(MINUTE, -@Window, SYSUTCDATETIME())"
                // Giriş yapmamış: süre sınırı yok. IP, parmak izi veya cihaz anahtarından biri eşleşirse sayılır.
                : "SELECT COUNT(*), 0 FROM dbo.AiUsage WHERE UserId IS NULL AND Durum IN (0, 1) " +
                  "AND (IpAdresi = @Ip OR ParmakIzi = @ParmakIzi OR CihazAnahtari = @Cihaz)";

            using (var command = new SqlCommand(sql, connection, transaction))
            {
                AddIdentity(command, userId, ip, fingerprint, device);
                command.Parameters.Add("@Window", SqlDbType.Int).Value = windowMinutes;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    reader.Read();
                    status.Used = reader.GetInt32(0);
                    int retry = reader.IsDBNull(1) ? 0 : reader.GetInt32(1);
                    // Hak bittiyse en eski kullanımın penceresi dolunca açılır
                    status.RetryAfterSeconds = status.Used >= status.Limit && userId.HasValue ? Math.Max(1, retry) : 0;
                }
            }

            // Site geneli günlük bütçe (UTC gün): toplu hesap açılsa bile Gemini maliyeti bu sayıyı geçemez
            int dailyLimit = Ai.AiService.DailyLimit;
            if (dailyLimit > 0)
            {
                using (var command = new SqlCommand(
                    "SELECT COUNT(*) FROM dbo.AiUsage WHERE Durum IN (0, 1) AND Tarih >= CAST(CAST(SYSUTCDATETIME() AS DATE) AS DATETIME2(0))",
                    connection, transaction))
                {
                    status.DailyLimitReached = (int)command.ExecuteScalar() >= dailyLimit;
                }
            }
            return status;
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
