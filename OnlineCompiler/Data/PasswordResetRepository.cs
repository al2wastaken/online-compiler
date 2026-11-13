using System;
using System.Data;
using System.Data.SqlClient;

namespace OnlineCompiler.Data
{
    /// <summary>
    /// Şifre sıfırlama / değiştirme kodları (dbo.SifreKodlari). Akışın kuralları Security/PasswordReset.cs'tedir; burada
    /// yalnızca veritabanı işlemleri var. Şifrenin kendisini yazan işlem AccountRepository.ResetPassword'dür.
    /// Tüm sorgular parametrelidir.
    /// </summary>
    public static class PasswordResetRepository
    {
        /// <summary>Doğrulanmış e-posta adresine göre bulunan kullanıcı.</summary>
        public class UserRef
        {
            public int Id { get; set; }
            public string Username { get; set; }
        }

        /// <summary>Bekleyen kod veya (kod doğrulandıysa) jeton. Kodun ve jetonun kendisi değil, özetleri.</summary>
        public class Pending
        {
            public string Email { get; set; }
            public byte[] CodeHash { get; set; }      // kod doğrulandıysa null
            public byte[] CodeSalt { get; set; }
            public int Attempts { get; set; }
            public DateTime SentUtc { get; set; }
            public DateTime ExpiresUtc { get; set; }
        }

        /// <summary>Bu adres bir hesapta doğrulanmış adres olarak kayıtlıysa o hesap; değilse null.</summary>
        public static UserRef FindByVerifiedEmail(string email)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT Id, KullaniciAdi FROM dbo.Users WHERE Eposta = @Eposta AND EpostaDogrulandi = 1", connection))
            {
                command.Parameters.Add("@Eposta", SqlDbType.NVarChar, 254).Value = email;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (!reader.Read())
                        return null;
                    return new UserRef { Id = reader.GetInt32(0), Username = reader.GetString(1) };
                }
            }
        }

        public static Pending Get(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT Eposta, KodHash, KodSalt, Deneme, GonderimTarihi, SonGecerlilik FROM dbo.SifreKodlari WHERE UserId = @Id",
                connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (!reader.Read())
                        return null;
                    return new Pending
                    {
                        Email = reader.GetString(0),
                        CodeHash = reader.IsDBNull(1) ? null : (byte[])reader[1],
                        CodeSalt = reader.IsDBNull(2) ? null : (byte[])reader[2],
                        Attempts = reader.GetInt32(3),
                        SentUtc = DateTime.SpecifyKind(reader.GetDateTime(4), DateTimeKind.Utc),
                        ExpiresUtc = DateTime.SpecifyKind(reader.GetDateTime(5), DateTimeKind.Utc)
                    };
                }
            }
        }

        /// <summary>
        /// Yeni kodu yazar; önceki kod veya jeton (varsa) silinir. Deneme sayacı sıfırdan başlar. Bu arada herkesin süresi
        /// dolmuş kayıtları da temizlenir (ayrı bir bakım görevi gerekmesin).
        /// </summary>
        public static void SaveCode(int userId, string email, byte[] hash, byte[] salt, DateTime sentUtc, DateTime expiresUtc)
        {
            const string sql =
                "SET XACT_ABORT ON; BEGIN TRANSACTION; " +
                "DELETE FROM dbo.SifreKodlari WHERE UserId = @Id OR (SonGecerlilik < SYSUTCDATETIME() " +
                "AND (JetonSonGecerlilik IS NULL OR JetonSonGecerlilik < SYSUTCDATETIME())); " +
                "INSERT INTO dbo.SifreKodlari (UserId, Eposta, KodHash, KodSalt, Deneme, GonderimTarihi, SonGecerlilik) " +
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

        public static void Delete(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("DELETE FROM dbo.SifreKodlari WHERE UserId = @Id", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.ExecuteNonQuery();
            }
        }

        /// <summary>
        /// Deneme hakkı ayırır: bekleyen bir kod varsa ve sayaç sınırın altındaysa bir artırır, yeni değeri döndürür;
        /// yoksa null. Kod kontrol edilmeden ÖNCE çağrılır; aynı anda gönderilen istekler de sınırı aşamaz.
        /// </summary>
        public static int? TakeAttempt(int userId, int maxAttempts)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE dbo.SifreKodlari SET Deneme = Deneme + 1 OUTPUT inserted.Deneme " +
                "WHERE UserId = @Id AND KodHash IS NOT NULL AND Deneme < @Max", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Max", SqlDbType.Int).Value = maxAttempts;
                object result = command.ExecuteScalar();
                return result == null ? (int?)null : (int)result;
            }
        }

        /// <summary>
        /// Kod doğrulandı: kod silinir (tek kullanımlık) ve yerine yeni şifreyi yazmaya izin veren jetonun özeti konur.
        /// Kod bu sırada başka bir istekte zaten kullanıldıysa false döner.
        /// </summary>
        public static bool ExchangeCodeForToken(int userId, string tokenDigest, DateTime tokenExpiresUtc)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE dbo.SifreKodlari SET KodHash = NULL, KodSalt = NULL, JetonOzeti = @Jeton, JetonSonGecerlilik = @Son " +
                "WHERE UserId = @Id AND KodHash IS NOT NULL", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Jeton", SqlDbType.Char, 64).Value = tokenDigest;
                command.Parameters.Add("@Son", SqlDbType.DateTime2).Value = tokenExpiresUtc;
                return command.ExecuteNonQuery() == 1;
            }
        }
    }
}
