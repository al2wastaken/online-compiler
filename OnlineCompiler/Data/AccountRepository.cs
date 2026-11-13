using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Security.Cryptography;
using System.Text;
using OnlineCompiler.Security;

namespace OnlineCompiler.Data
{
    /// <summary>
    /// Hesap yönetimi (Hesap.aspx, SifremiUnuttum.aspx): şifre değiştirme, kurtarma kodu, hesap silme, veri indirme.
    /// Tüm sorgular parametrelidir; tüm işlemler kullanıcının kendi Id'siyle sınırlıdır.
    /// </summary>
    public static class AccountRepository
    {
        // Kurtarma kodu alfabesi: karışan karakterler (0/O, 1/I/L) yok. 16 karakter × 5 bit = 80 bit rastgelelik.
        private const string RecoveryAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

        public class AccountInfo
        {
            public string Username { get; set; }
            public DateTime CreatedAt { get; set; }
            public bool HasRecoveryCode { get; set; }
            public int WorkspaceCount { get; set; }
            public bool HasGoogle { get; set; }        // bağlı bir Google hesabı var mı
            public string GoogleEmail { get; set; }
            public string Email { get; set; }          // hesabın e-posta adresi (yoksa null)
            public bool EmailVerified { get; set; }
        }

        public static AccountInfo GetInfo(int userId)
        {
            const string sql =
                "SELECT KullaniciAdi, KayitTarihi, CASE WHEN KurtarmaHash IS NULL THEN 0 ELSE 1 END, " +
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
                        HasRecoveryCode = reader.GetInt32(2) == 1,
                        WorkspaceCount = reader.GetInt32(3),
                        HasGoogle = reader.GetInt32(4) == 1,
                        GoogleEmail = reader.IsDBNull(5) ? null : reader.GetString(5),
                        Email = reader.IsDBNull(6) ? null : reader.GetString(6),
                        EmailVerified = reader.GetBoolean(7)
                    };
                }
            }
        }

        /// <summary>Kullanıcının şifresi doğru mu? (Şifre değiştirme, kod oluşturma ve hesap silmeden önce sorulur.)</summary>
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

        public static void ChangePassword(int userId, string newPassword)
        {
            byte[] salt = PasswordHasher.CreateSalt();
            int iterations = PasswordHasher.DefaultIterations;
            byte[] hash = PasswordHasher.Hash(newPassword, salt, iterations);
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE dbo.Users SET SifreHash = @Hash, SifreSalt = @Salt, Iterasyon = @Iter WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Hash", SqlDbType.VarBinary, 32).Value = hash;
                command.Parameters.Add("@Salt", SqlDbType.VarBinary, 16).Value = salt;
                command.Parameters.Add("@Iter", SqlDbType.Int).Value = iterations;
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.ExecuteNonQuery();
            }
        }

        /// <summary>Yeni kurtarma kodu üretir (eskisi geçersiz olur) ve kullanıcıya bir kez gösterilecek kodu döndürür.</summary>
        public static string CreateRecoveryCode(int userId)
        {
            var bytes = new byte[16];
            using (var rng = RandomNumberGenerator.Create())
                rng.GetBytes(bytes);
            var code = new StringBuilder();
            for (int i = 0; i < 16; i++)
            {
                if (i > 0 && i % 4 == 0)
                    code.Append('-');
                code.Append(RecoveryAlphabet[bytes[i] % RecoveryAlphabet.Length]);
            }

            byte[] salt = PasswordHasher.CreateSalt();
            int iterations = PasswordHasher.DefaultIterations;
            byte[] hash = PasswordHasher.Hash(NormalizeCode(code.ToString()), salt, iterations);
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE dbo.Users SET KurtarmaHash = @Hash, KurtarmaSalt = @Salt, KurtarmaIterasyon = @Iter WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Hash", SqlDbType.VarBinary, 32).Value = hash;
                command.Parameters.Add("@Salt", SqlDbType.VarBinary, 16).Value = salt;
                command.Parameters.Add("@Iter", SqlDbType.Int).Value = iterations;
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.ExecuteNonQuery();
            }
            return code.ToString();
        }

        /// <summary>
        /// Kurtarma koduyla şifreyi sıfırlar. Kod doğruysa yeni şifre yazılır, kod silinir (tek kullanımlık) ve
        /// kullanıcının tüm oturumları kapatılır; kullanıcı Id'si döner. Kod yanlışsa null.
        /// Kullanıcı yoksa veya kodu yoksa da aynı sürede çalışır (hangi hesapların var olduğu anlaşılmasın).
        /// </summary>
        public static int? ResetWithRecoveryCode(string username, string code, string newPassword)
        {
            int userId = 0;
            byte[] hash = null, salt = null;
            int iterations = 0;
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT Id, KurtarmaHash, KurtarmaSalt, KurtarmaIterasyon FROM dbo.Users WHERE KullaniciAdi = @Ad", connection))
            {
                command.Parameters.Add("@Ad", SqlDbType.NVarChar, 50).Value = username;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    if (reader.Read() && !reader.IsDBNull(1))
                    {
                        userId = reader.GetInt32(0);
                        hash = (byte[])reader[1];
                        salt = (byte[])reader[2];
                        iterations = reader.GetInt32(3);
                    }
                }
            }

            if (hash == null)
            {
                PasswordHasher.SimulateVerify(code);
                return null;
            }
            if (!PasswordHasher.Verify(NormalizeCode(code), salt, iterations, hash))
                return null;

            ChangePassword(userId, newPassword);
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE dbo.Users SET KurtarmaHash = NULL, KurtarmaSalt = NULL, KurtarmaIterasyon = NULL WHERE Id = @Id; " +
                "DELETE FROM dbo.Oturumlar OUTPUT deleted.AnahtarOzeti WHERE UserId = @Id;", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                ExecuteAndForgetSessions(command);
            }
            return userId;
        }

        /// <summary>Kullanıcının diğer bütün oturumlarını kapatır (şifre değişince). keepToken açık kalır.</summary>
        public static void SignOutOtherSessions(int userId, string keepTokenDigest)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "DELETE FROM dbo.Oturumlar OUTPUT deleted.AnahtarOzeti WHERE UserId = @Id AND AnahtarOzeti <> @Keep", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.Parameters.Add("@Keep", SqlDbType.Char, 64).Value = keepTokenDigest ?? "";
                ExecuteAndForgetSessions(command);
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
                { "kurtarmaKoduVar", info != null && info.HasRecoveryCode },
                { "googleHesabiBagli", info != null && info.HasGoogle },
                { "googleEposta", info == null ? null : info.GoogleEmail },
                { "workspaceler", workspaces },
                { "yapayZekaKullanimi", aiUsage },
                { "disaAktarmaTarihiUtc", DateTime.UtcNow.ToString("o") }
            };
        }

        /// <summary>Kodu büyük harfe çevirir, tire ve boşlukları atar ("abcd-efgh..." = "ABCDEFGH...").</summary>
        private static string NormalizeCode(string code)
        {
            var builder = new StringBuilder();
            foreach (char c in (code ?? "").ToUpperInvariant())
                if (char.IsLetterOrDigit(c))
                    builder.Append(c);
            return builder.ToString();
        }
    }
}
