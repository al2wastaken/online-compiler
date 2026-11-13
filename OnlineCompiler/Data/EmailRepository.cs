using System;
using System.Data;
using System.Data.SqlClient;

namespace OnlineCompiler.Data
{
    /// <summary>
    /// Kullanıcının e-posta adresi ve doğrulama kodları (Users.Eposta / EpostaDogrulandi, EpostaKodlari tablosu).
    /// Akışın kuralları Security/EmailVerification.cs'tedir; burada yalnızca veritabanı işlemleri var.
    /// Tüm sorgular parametrelidir.
    /// </summary>
    public static class EmailRepository
    {
        /// <summary>Kullanıcının adresi (yoksa null) ve doğrulanmış olup olmadığı.</summary>
        public class EmailStatus
        {
            public string Email { get; set; }
            public bool Verified { get; set; }
            public string GoogleEmail { get; set; }   // bağlı Google hesabının adresi (öneri olarak gösterilir)
        }

        /// <summary>Bekleyen doğrulama kodu (kodun kendisi değil, PBKDF2 özeti).</summary>
        public class PendingCode
        {
            public string Email { get; set; }
            public byte[] Hash { get; set; }
            public byte[] Salt { get; set; }
            public int Attempts { get; set; }
            public DateTime SentUtc { get; set; }
            public DateTime ExpiresUtc { get; set; }
        }

        public static EmailStatus GetStatus(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT Eposta, EpostaDogrulandi, GoogleEposta FROM dbo.Users WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (!reader.Read())
                        return null;
                    return new EmailStatus
                    {
                        Email = reader.IsDBNull(0) ? null : reader.GetString(0),
                        Verified = reader.GetBoolean(1),
                        GoogleEmail = reader.IsDBNull(2) ? null : reader.GetString(2)
                    };
                }
            }
        }

        /// <summary>Bu adres başka bir hesapta doğrulanmış mı? (Kayıtta exceptUserId = 0.)</summary>
        public static bool IsVerifiedByOther(string email, int exceptUserId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT COUNT(*) FROM dbo.Users WHERE Eposta = @Eposta AND EpostaDogrulandi = 1 AND Id <> @Id", connection))
            {
                command.Parameters.Add("@Eposta", SqlDbType.NVarChar, 254).Value = email;
                command.Parameters.Add("@Id", SqlDbType.Int).Value = exceptUserId;
                return (int)command.ExecuteScalar() > 0;
            }
        }

        /// <summary>Yeni (doğrulanmamış) adres yazar; bekleyen kod silinir (eski adrese giden kod geçersiz olur).</summary>
        public static void SetUnverifiedEmail(int userId, string email)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE dbo.Users SET Eposta = @Eposta, EpostaDogrulandi = 0 WHERE Id = @Id; " +
                "DELETE FROM dbo.EpostaKodlari WHERE UserId = @Id;", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Eposta", SqlDbType.NVarChar, 254).Value = email;
                command.ExecuteNonQuery();
            }
        }

        /// <summary>
        /// Google'ın doğruladığı adresi doğrulanmış olarak yazar. Yalnızca kullanıcının adresi henüz doğrulanmamışsa ve
        /// adresi yoksa ya da aynı adresse yapılır (kullanıcının kendi girdiği başka bir adres sessizce değiştirilmez).
        /// Adres başka bir hesapta doğrulanmışsa (benzersiz indeks) false döner.
        /// </summary>
        public static bool AcceptGoogleEmail(int userId, string email)
        {
            const string sql =
                "UPDATE dbo.Users SET Eposta = @Eposta, EpostaDogrulandi = 1 " +
                "WHERE Id = @Id AND EpostaDogrulandi = 0 AND (Eposta IS NULL OR Eposta = @Eposta); " +
                "IF @@ROWCOUNT = 1 DELETE FROM dbo.EpostaKodlari WHERE UserId = @Id;";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Eposta", SqlDbType.NVarChar, 254).Value = email;
                try
                {
                    command.ExecuteNonQuery();
                    return true;
                }
                catch (SqlException ex) when (ex.Number == 2627 || ex.Number == 2601)
                {
                    return false;
                }
            }
        }

        public static PendingCode GetCode(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT Eposta, KodHash, KodSalt, Deneme, GonderimTarihi, SonGecerlilik FROM dbo.EpostaKodlari WHERE UserId = @Id",
                connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (!reader.Read())
                        return null;
                    return new PendingCode
                    {
                        Email = reader.GetString(0),
                        Hash = (byte[])reader[1],
                        Salt = (byte[])reader[2],
                        Attempts = reader.GetInt32(3),
                        SentUtc = DateTime.SpecifyKind(reader.GetDateTime(4), DateTimeKind.Utc),
                        ExpiresUtc = DateTime.SpecifyKind(reader.GetDateTime(5), DateTimeKind.Utc)
                    };
                }
            }
        }

        /// <summary>Yeni kodu yazar; kullanıcının önceki kodu (varsa) silinir. Deneme sayacı sıfırdan başlar.</summary>
        public static void SaveCode(int userId, string email, byte[] hash, byte[] salt, DateTime sentUtc, DateTime expiresUtc)
        {
            const string sql =
                "SET XACT_ABORT ON; BEGIN TRANSACTION; " +
                "DELETE FROM dbo.EpostaKodlari WHERE UserId = @Id; " +
                "INSERT INTO dbo.EpostaKodlari (UserId, Eposta, KodHash, KodSalt, Deneme, GonderimTarihi, SonGecerlilik) " +
                "VALUES (@Id, @Eposta, @Hash, @Salt, 0, @Gonderim, @Son); " +
                "COMMIT TRANSACTION;";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Eposta", SqlDbType.NVarChar, 254).Value = email;
                command.Parameters.Add("@Hash", SqlDbType.VarBinary, 32).Value = hash;
                command.Parameters.Add("@Salt", SqlDbType.VarBinary, 16).Value = salt;
                command.Parameters.Add("@Gonderim", SqlDbType.DateTime2).Value = sentUtc;
                command.Parameters.Add("@Son", SqlDbType.DateTime2).Value = expiresUtc;
                command.ExecuteNonQuery();
            }
        }

        public static void DeleteCode(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("DELETE FROM dbo.EpostaKodlari WHERE UserId = @Id", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.ExecuteNonQuery();
            }
        }

        /// <summary>
        /// Deneme hakkı ayırır: sayaç sınırın altındaysa bir artırır ve yeni değeri döndürür; sınır dolmuşsa (veya kod
        /// yoksa) null. Kod kontrol edilmeden ÖNCE çağrılır; böylece aynı anda gönderilen istekler de sınırı aşamaz.
        /// </summary>
        public static int? TakeAttempt(int userId, int maxAttempts)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE dbo.EpostaKodlari SET Deneme = Deneme + 1 OUTPUT inserted.Deneme WHERE UserId = @Id AND Deneme < @Max",
                connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Max", SqlDbType.Int).Value = maxAttempts;
                object result = command.ExecuteScalar();
                return result == null ? (int?)null : (int)result;
            }
        }

        /// <summary>
        /// Kod doğrulandı: adres doğrulanmış sayılır ve kod silinir (tek kullanımlık). Kullanıcının adresi bu sırada
        /// değiştiyse veya adres başka bir hesapta doğrulanmışsa false döner.
        /// </summary>
        public static bool MarkVerified(int userId, string email)
        {
            const string sql =
                "SET XACT_ABORT ON; BEGIN TRANSACTION; " +
                "DELETE FROM dbo.EpostaKodlari WHERE UserId = @Id; " +
                "UPDATE dbo.Users SET EpostaDogrulandi = 1 WHERE Id = @Id AND Eposta = @Eposta; " +
                "SELECT @@ROWCOUNT; " +
                "COMMIT TRANSACTION;";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Eposta", SqlDbType.NVarChar, 254).Value = email;
                try
                {
                    return (int)command.ExecuteScalar() == 1;
                }
                catch (SqlException ex) when (ex.Number == 2627 || ex.Number == 2601)
                {
                    DeleteCode(userId);   // işlem geri alındı; kod yine de kullanılmış sayılsın
                    return false;
                }
            }
        }
    }
}
