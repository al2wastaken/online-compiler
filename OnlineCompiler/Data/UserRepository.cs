using System.Data;
using System.Data.SqlClient;
using OnlineCompiler.Security;

namespace OnlineCompiler.Data
{
    /// <summary>Users tablosu işlemleri: kayıt ve giriş kontrolü.</summary>
    public static class UserRepository
    {
        public static bool UsernameExists(string username)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("SELECT COUNT(*) FROM dbo.Users WHERE KullaniciAdi = @KullaniciAdi", connection))
            {
                command.Parameters.Add("@KullaniciAdi", SqlDbType.NVarChar, 50).Value = username;
                return (int)command.ExecuteScalar() > 0;
            }
        }

        /// <summary>Yeni kullanıcı oluşturur ve Id'sini döndürür. Kullanıcı adı alınmışsa null döner.</summary>
        public static int? Create(string username, string password)
        {
            byte[] salt = PasswordHasher.CreateSalt();
            int iterations = PasswordHasher.DefaultIterations;
            byte[] hash = PasswordHasher.Hash(password, salt, iterations);

            const string sql =
                "INSERT INTO dbo.Users (KullaniciAdi, SifreHash, SifreSalt, Iterasyon) " +
                "OUTPUT INSERTED.Id VALUES (@KullaniciAdi, @SifreHash, @SifreSalt, @Iterasyon)";

            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@KullaniciAdi", SqlDbType.NVarChar, 50).Value = username;
                command.Parameters.Add("@SifreHash", SqlDbType.VarBinary, 32).Value = hash;
                command.Parameters.Add("@SifreSalt", SqlDbType.VarBinary, 16).Value = salt;
                command.Parameters.Add("@Iterasyon", SqlDbType.Int).Value = iterations;
                try
                {
                    return (int)command.ExecuteScalar();
                }
                catch (SqlException ex) when (ex.Number == 2627 || ex.Number == 2601)
                {
                    return null;   // UNIQUE kısıtı: aynı anda aynı adla kayıt olunduysa
                }
            }
        }

        /// <summary>Kullanıcı adı ve şifre doğruysa kullanıcının Id'sini, değilse null döndürür.</summary>
        public static int? CheckCredentials(string username, string password)
        {
            const string sql = "SELECT Id, SifreHash, SifreSalt, Iterasyon FROM dbo.Users WHERE KullaniciAdi = @KullaniciAdi";

            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@KullaniciAdi", SqlDbType.NVarChar, 50).Value = username;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (!reader.Read())
                    {
                        PasswordHasher.SimulateVerify(password);
                        return null;
                    }

                    int id = (int)reader["Id"];
                    var hash = (byte[])reader["SifreHash"];
                    var salt = (byte[])reader["SifreSalt"];
                    int iterations = (int)reader["Iterasyon"];
                    return PasswordHasher.Verify(password, salt, iterations, hash) ? id : (int?)null;
                }
            }
        }
    }
}
