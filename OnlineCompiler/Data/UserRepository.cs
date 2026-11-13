using System;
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

        /// <summary>
        /// Yeni kullanıcı oluşturur ve Id'sini döndürür. Kullanıcı adı, Google hesabı veya doğrulanmış e-posta adresi
        /// alınmışsa null döner. email: Security/EmailVerification.Normalize'dan geçmiş adres; emailVerified yalnızca
        /// Google'ın doğruladığı adreste true. Google ile kayıtta (GoogleKayit.aspx) googleSub/googleEmail de verilir;
        /// hesap o Google hesabına bağlı açılır.
        /// </summary>
        public static int? Create(string username, string password, string email, bool emailVerified,
                                  string googleSub = null, string googleEmail = null)
        {
            byte[] salt = PasswordHasher.CreateSalt();
            int iterations = PasswordHasher.DefaultIterations;
            byte[] hash = PasswordHasher.Hash(password, salt, iterations);

            const string sql =
                "INSERT INTO dbo.Users (KullaniciAdi, SifreHash, SifreSalt, Iterasyon, Eposta, EpostaDogrulandi, GoogleSub, GoogleEposta) " +
                "OUTPUT INSERTED.Id VALUES (@KullaniciAdi, @SifreHash, @SifreSalt, @Iterasyon, @Eposta, @EpostaDogrulandi, @GoogleSub, @GoogleEposta)";

            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@KullaniciAdi", SqlDbType.NVarChar, 50).Value = username;
                command.Parameters.Add("@SifreHash", SqlDbType.VarBinary, 32).Value = hash;
                command.Parameters.Add("@SifreSalt", SqlDbType.VarBinary, 16).Value = salt;
                command.Parameters.Add("@Iterasyon", SqlDbType.Int).Value = iterations;
                command.Parameters.Add("@Eposta", SqlDbType.NVarChar, 254).Value = (object)email ?? DBNull.Value;
                command.Parameters.Add("@EpostaDogrulandi", SqlDbType.Bit).Value = emailVerified && email != null;
                command.Parameters.Add("@GoogleSub", SqlDbType.VarChar, 255).Value = (object)googleSub ?? DBNull.Value;
                command.Parameters.Add("@GoogleEposta", SqlDbType.NVarChar, 320).Value = (object)googleEmail ?? DBNull.Value;
                try
                {
                    return (int)command.ExecuteScalar();
                }
                catch (SqlException ex) when (ex.Number == 2627 || ex.Number == 2601)
                {
                    return null;   // UNIQUE kısıtı: aynı anda aynı adla (Google hesabıyla, doğrulanmış adresle) kayıt olunduysa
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
    
        // ------------------------------------------------------------------
        // Google ile giriş (GoogleLogin.ashx, GoogleKayit.aspx, Hesap.aspx)
        // ------------------------------------------------------------------

        /// <summary>Bu Google hesabına bağlı kullanıcının Id'si ve adı; bağlı kullanıcı yoksa null.</summary>
        public static Tuple<int, string> FindByGoogleSub(string googleSub)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("SELECT Id, KullaniciAdi FROM dbo.Users WHERE GoogleSub = @GoogleSub", connection))
            {
                command.Parameters.Add("@GoogleSub", SqlDbType.VarChar, 255).Value = googleSub;
                using (SqlDataReader reader = command.ExecuteReader())
                    return reader.Read() ? Tuple.Create(reader.GetInt32(0), reader.GetString(1)) : null;
            }
        }

        /// <summary>
        /// Google hesabını kullanıcıya bağlar. Kullanıcının zaten bağlı bir Google hesabı varsa veya bu Google hesabı
        /// başka bir kullanıcıya bağlıysa false döner (benzersiz indeks UX_Users_GoogleSub).
        /// </summary>
        public static bool LinkGoogle(int userId, string googleSub, string googleEmail)
        {
            const string sql =
                "UPDATE dbo.Users SET GoogleSub = @GoogleSub, GoogleEposta = @GoogleEposta WHERE Id = @Id AND GoogleSub IS NULL";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@GoogleSub", SqlDbType.VarChar, 255).Value = googleSub;
                command.Parameters.Add("@GoogleEposta", SqlDbType.NVarChar, 320).Value = (object)googleEmail ?? DBNull.Value;
                try
                {
                    return command.ExecuteNonQuery() == 1;
                }
                catch (SqlException ex) when (ex.Number == 2627 || ex.Number == 2601)
                {
                    return false;
                }
            }
        }

        /// <summary>Google bağlantısını kaldırır (Hesap.aspx, şifre sorulduktan sonra).</summary>
        public static void UnlinkGoogle(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("UPDATE dbo.Users SET GoogleSub = NULL, GoogleEposta = NULL WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.ExecuteNonQuery();
            }
        }
    }
}
