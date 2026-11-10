using System;
using System.Data;
using System.Data.SqlClient;
using System.Security.Cryptography;
using System.Text;

namespace OnlineCompiler.Data
{
    /// <summary>
    /// Açık oturumlar (dbo.Oturumlar). Giriş çerezindeki rastgele oturum anahtarı burada aranır; çıkışta silinir.
    /// Veritabanında anahtarın kendisi değil SHA-256 özeti tutulur: tablo sızsa bile oturum çalınamaz.
    /// </summary>
    public static class SessionRepository
    {
        /// <summary>Bir oturum bu kadar gün sonra, kullanılıyor olsa bile sona erer (yeniden giriş gerekir).</summary>
        public const int MaxSessionDays = 7;

        /// <summary>Yeni oturum açar ve tarayıcıya verilecek anahtarı döndürür (32 bayt rastgele, hex).</summary>
        public static string Create(int userId)
        {
            var bytes = new byte[32];
            using (var rng = RandomNumberGenerator.Create())
                rng.GetBytes(bytes);
            string token = ToHex(bytes);

            const string sql =
                "DELETE FROM dbo.Oturumlar WHERE OlusturmaTarihi < DATEADD(DAY, -@MaxDays, SYSUTCDATETIME()); " +
                "INSERT INTO dbo.Oturumlar (AnahtarOzeti, UserId) VALUES (@Ozet, @UserId);";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@MaxDays", SqlDbType.Int).Value = MaxSessionDays;
                command.Parameters.Add("@Ozet", SqlDbType.Char, 64).Value = Digest(token);
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                command.ExecuteNonQuery();
            }
            return token;
        }

        /// <summary>Anahtar bu kullanıcıya ait, açık ve süresi dolmamış bir oturum mu?</summary>
        public static bool IsValid(int userId, string token)
        {
            const string sql =
                "SELECT COUNT(*) FROM dbo.Oturumlar WHERE AnahtarOzeti = @Ozet AND UserId = @UserId " +
                "AND OlusturmaTarihi >= DATEADD(DAY, -@MaxDays, SYSUTCDATETIME())";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@Ozet", SqlDbType.Char, 64).Value = Digest(token);
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@MaxDays", SqlDbType.Int).Value = MaxSessionDays;
                return (int)command.ExecuteScalar() > 0;
            }
        }

        /// <summary>Oturumu kapatır (çıkış).</summary>
        public static void Delete(string token)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("DELETE FROM dbo.Oturumlar WHERE AnahtarOzeti = @Ozet", connection))
            {
                command.Parameters.Add("@Ozet", SqlDbType.Char, 64).Value = Digest(token);
                command.ExecuteNonQuery();
            }
        }

        public static string Digest(string token)
        {
            using (var sha = SHA256.Create())
                return ToHex(sha.ComputeHash(Encoding.ASCII.GetBytes(token ?? "")));
        }

        private static string ToHex(byte[] bytes)
        {
            var builder = new StringBuilder(bytes.Length * 2);
            foreach (byte b in bytes)
                builder.Append(b.ToString("x2"));
            return builder.ToString();
        }
    }
}
