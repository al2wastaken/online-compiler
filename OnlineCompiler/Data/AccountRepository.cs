using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using OnlineCompiler.Security;

namespace OnlineCompiler.Data
{
    /// <summary>
    /// Hesap yönetimi (Hesap.aspx, SifremiUnuttum.aspx): şifre sıfırlama, hesap silme, veri indirme.
    /// Tüm sorgular parametrelidir; tüm işlemler kullanıcının kendi Id'siyle sınırlıdır.
    /// </summary>
    public static class AccountRepository
    {
        public class AccountInfo
        {
            public string Username { get; set; }
            public DateTime CreatedAt { get; set; }
            public int WorkspaceCount { get; set; }
            public bool HasGoogle { get; set; }        // bağlı bir Google hesabı var mı
            public string GoogleEmail { get; set; }
            public string Email { get; set; }          // hesabın e-posta adresi (yoksa null)
            public bool EmailVerified { get; set; }
        }

        public static AccountInfo GetInfo(int userId)
        {
            const string sql =
                "SELECT KullaniciAdi, KayitTarihi, " +
                "(SELECT COUNT(*) FROM dbo.Workspaces WHERE UserId = @Id), " +
                "CASE WHEN GoogleSub IS NULL THEN 0 ELSE 1 END, GoogleEposta, Eposta, EpostaDogrulandi FROM dbo.Users WHERE Id = @Id";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (!reader.Read())
                        return null;
                    return new AccountInfo
                    {
                        Username = reader.GetString(0),
                        CreatedAt = reader.GetDateTime(1),
                        WorkspaceCount = reader.GetInt32(2),
                        HasGoogle = reader.GetInt32(3) == 1,
                        GoogleEmail = reader.IsDBNull(4) ? null : reader.GetString(4),
                        Email = reader.IsDBNull(5) ? null : reader.GetString(5),
                        EmailVerified = reader.GetBoolean(6)
                    };
                }
            }
        }

        /// <summary>Kullanıcının şifresi doğru mu? (E-posta değiştirme, Google bağlantısını kaldırma ve hesap silmeden önce sorulur.)</summary>
        public static bool VerifyPassword(int userId, string password)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("SELECT SifreHash, SifreSalt, Iterasyon FROM dbo.Users WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (!reader.Read())
                        return false;
                    return PasswordHasher.Verify(password, (byte[])reader[1], reader.GetInt32(2), (byte[])reader[0]);
                }
            }
        }

        /// <summary>
        /// E-posta koduyla şifre sıfırlama / değiştirmenin son adımı (Security/PasswordReset.cs). Tek bir işlemde:
        ///   - jeton (SifreKodlari.JetonOzeti) bu kullanıcıya ait, süresi dolmamış ve kodun gönderildiği adres hâlâ
        ///     kullanıcının doğrulanmış adresi mi diye bakılır; jeton silinir (tek kullanımlık),
        ///   - yeni şifre yazılır,
        ///   - kullanıcının BÜTÜN oturumları (bu tarayıcınınki dahil) kapatılır ve doğrulama önbelleğinden çıkarılır.
        /// Jeton geçersizse hiçbir şey değişmez ve false döner.
        /// </summary>
        public static bool ResetPassword(int userId, string tokenDigest, string newPassword)
        {
            byte[] salt = PasswordHasher.CreateSalt();
            int iterations = PasswordHasher.DefaultIterations;
            byte[] hash = PasswordHasher.Hash(newPassword, salt, iterations);
            const string sql =
                "SET XACT_ABORT ON; BEGIN TRANSACTION; " +
                "DELETE k FROM dbo.SifreKodlari k JOIN dbo.Users u ON u.Id = k.UserId " +
                "WHERE k.UserId = @Id AND k.JetonOzeti = @Jeton AND k.JetonSonGecerlilik > SYSUTCDATETIME() " +
                "AND u.Eposta = k.Eposta AND u.EpostaDogrulandi = 1; " +
                "IF @@ROWCOUNT = 1 " +
                "BEGIN " +
                "  UPDATE dbo.Users SET SifreHash = @Hash, SifreSalt = @Salt, Iterasyon = @Iter WHERE Id = @Id; " +
                "  DELETE FROM dbo.Oturumlar OUTPUT deleted.AnahtarOzeti WHERE UserId = @Id; " +
                "  SELECT 1; " +
                "END " +
                "ELSE SELECT 0; " +
                "COMMIT TRANSACTION;";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Jeton", SqlDbType.Char, 64).Value = tokenDigest;
                command.Parameters.Add("@Hash", SqlDbType.VarBinary, 32).Value = hash;
                command.Parameters.Add("@Salt", SqlDbType.VarBinary, 16).Value = salt;
                command.Parameters.Add("@Iter", SqlDbType.Int).Value = iterations;

                // Dönen sonuçlar: (başarılıysa) kapatılan oturumların özetleri, sonra 1 veya 0
                bool done = false;
                var digests = new List<string>();
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    do
                    {
                        while (reader.Read())
                        {
                            object value = reader.GetValue(0);
                            if (value is string)
                                digests.Add((string)value);
                            else
                                done = Convert.ToInt32(value) == 1;
                        }
                    } while (reader.NextResult());
                }
                foreach (string digest in digests)
                    CurrentUser.ForgetSession(digest);
                return done;
            }
        }

        /// <summary>
        /// Hesabı ve ona bağlı her şeyi siler (KVKK: silme hakkı). Workspace'ler, dosyalar, oturumlar ve AI kullanım
        /// kayıtları veritabanındaki ON DELETE CASCADE ile birlikte silinir. Oturumlar önce ayrıca silinir ki
        /// özetleri doğrulama önbelleğinden de çıkarılabilsin (diğer cihazlardaki oturumlar hemen kapansın).
        /// </summary>
        public static void Delete(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SET XACT_ABORT ON; BEGIN TRANSACTION; " +
                "DELETE FROM dbo.Oturumlar OUTPUT deleted.AnahtarOzeti WHERE UserId = @Id; " +
                "DELETE FROM dbo.Users WHERE Id = @Id; " +
                "COMMIT TRANSACTION;", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                ExecuteAndForgetSessions(command);
            }
        }

        /// <summary>
        /// Oturum silen komutu çalıştırır; OUTPUT ile dönen anahtar özetlerini doğrulama önbelleğinden de siler.
        /// Önbellekten silinmezse kapatılan oturumlar önbellek süresi (60 sn) boyunca açık kalırdı.
        /// </summary>
        private static void ExecuteAndForgetSessions(SqlCommand command)
        {
            var digests = new List<string>();
            using (SqlDataReader reader = command.ExecuteReader())
            {
                do
                {
                    while (reader.Read())
                        digests.Add(reader.GetString(0));
                } while (reader.NextResult());
            }
            foreach (string digest in digests)
                CurrentUser.ForgetSession(digest);
        }

        /// <summary>KVKK: kullanıcının saklanan verilerinin bir kopyası (JSON olarak indirilir). Şifre özeti verilmez.</summary>
        public static Dictionary<string, object> Export(int userId)
        {
            AccountInfo info = GetInfo(userId);
            var workspaces = new List<object>();
            foreach (WorkspaceData workspace in WorkspaceRepository.GetAll(userId))
            {
                var files = new List<object>();
                foreach (Core.SourceFile file in workspace.Files)
                    files.Add(new Dictionary<string, object> { { "ad", file.Name }, { "icerik", file.Content } });

                // AI Chat sohbetleri (mesaj metni, düşünme özeti, önerilen değişiklikler)
                var chats = new List<object>();
                foreach (ChatConversation conversation in ChatRepository.List(userId, workspace.Id))
                {
                    var messages = new List<object>();
                    foreach (ChatMessage message in ChatRepository.Messages(userId, conversation.Id))
                        messages.Add(new Dictionary<string, object>
                        {
                            { "rol", message.Role }, { "metin", message.Text }, { "dusunce", message.Thought },
                            { "degisiklikler", message.ChangesJson }, { "uygulandi", message.Applied },
                            { "model", message.Model }, { "tarihUtc", message.Date.ToString("o") }
                        });
                    chats.Add(new Dictionary<string, object> { { "baslik", conversation.Title }, { "mesajlar", messages } });
                }

                workspaces.Add(new Dictionary<string, object>
                {
                    { "ad", workspace.Name }, { "dilId", workspace.LanguageId }, { "dosyalar", files }, { "aiSohbetleri", chats }
                });
            }

            var aiUsage = new List<object>();
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT Tarih, Durum, Model, GirdiToken, CiktiToken, DusunceToken, Birim FROM dbo.AiUsage WHERE UserId = @Id ORDER BY Tarih", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    while (reader.Read())
                        aiUsage.Add(new Dictionary<string, object>
                        {
                            { "tarihUtc", reader.GetDateTime(0).ToString("o") },
                            { "durum", reader.GetByte(1) == 1 ? "başarılı" : reader.GetByte(1) == 2 ? "başarısız" : "sürüyor" },
                            { "model", reader.IsDBNull(2) ? null : reader.GetString(2) },
                            { "girdiToken", reader["GirdiToken"] as int? },
                            { "ciktiToken", reader["CiktiToken"] as int? },
                            { "dusunceToken", reader["DusunceToken"] as int? },
                            { "birim", reader.GetInt32(6) }
                        });
                }
            }

            return new Dictionary<string, object>
            {
                { "kullaniciAdi", info == null ? null : info.Username },
                { "kayitTarihi", info == null ? null : info.CreatedAt.ToString("o") },
                { "eposta", info == null ? null : info.Email },
                { "epostaDogrulandi", info != null && info.EmailVerified },
                { "googleHesabiBagli", info != null && info.HasGoogle },
                { "googleEposta", info == null ? null : info.GoogleEmail },
                { "tema", ThemeRepository.Get(userId) },
                { "workspaceler", workspaces },
                { "yapayZekaKullanimi", aiUsage },
                { "disaAktarmaTarihiUtc", DateTime.UtcNow.ToString("o") }
            };
        }
    }
}
