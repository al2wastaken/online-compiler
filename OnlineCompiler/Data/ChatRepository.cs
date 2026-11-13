using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;

namespace OnlineCompiler.Data
{
    /// <summary>Bir AI Chat sohbetinin özeti (sohbet listesi için).</summary>
    public class ChatConversation
    {
        public long Id { get; set; }
        public string Title { get; set; }
        public DateTime Updated { get; set; }
    }

    /// <summary>Sohbetteki bir mesaj (dbo.AiMesajlar satırı).</summary>
    public class ChatMessage
    {
        public long Id { get; set; }
        /// <summary>"user" veya "model"</summary>
        public string Role { get; set; }
        public string Text { get; set; }
        public string Thought { get; set; }
        /// <summary>Araç adımları (JSON metni)</summary>
        public string StepsJson { get; set; }
        /// <summary>Önerilen dosya değişiklikleri (JSON metni)</summary>
        public string ChangesJson { get; set; }
        public bool? Applied { get; set; }
        public string Model { get; set; }
        public int? InputTokens { get; set; }
        public int? OutputTokens { get; set; }
        public int? ThoughtTokens { get; set; }
        public int? Units { get; set; }
        public DateTime Date { get; set; }
    }

    /// <summary>
    /// AI Chat sohbetleri ve mesajları (dbo.AiSohbetler, dbo.AiMesajlar). Her sohbet bir workspace'e aittir;
    /// tüm sorgular sahipliği Workspaces.UserId üzerinden kontrol eder (başkasının sohbeti okunamaz/silinemez).
    /// </summary>
    public static class ChatRepository
    {
        public const int MaxTitleLength = 100;

        /// <summary>Workspace bu kullanıcıya mı ait?</summary>
        public static bool OwnsWorkspace(int userId, int workspaceId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT COUNT(*) FROM dbo.Workspaces WHERE Id = @WorkspaceId AND UserId = @UserId", connection))
            {
                command.Parameters.Add("@WorkspaceId", SqlDbType.Int).Value = workspaceId;
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                return (int)command.ExecuteScalar() > 0;
            }
        }

        /// <summary>Sohbet bu kullanıcıya mı ait? Aitse workspace'inin Id'si, değilse null.</summary>
        public static int? ConversationWorkspace(int userId, long conversationId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT s.WorkspaceId FROM dbo.AiSohbetler s JOIN dbo.Workspaces w ON w.Id = s.WorkspaceId " +
                "WHERE s.Id = @Id AND w.UserId = @UserId", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.BigInt).Value = conversationId;
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                object value = command.ExecuteScalar();
                return value == null ? (int?)null : (int)value;
            }
        }

        /// <summary>Workspace'in sohbetleri, en son güncellenen önce.</summary>
        public static List<ChatConversation> List(int userId, int workspaceId)
        {
            var list = new List<ChatConversation>();
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT s.Id, s.Baslik, s.GuncellemeTarihi FROM dbo.AiSohbetler s " +
                "JOIN dbo.Workspaces w ON w.Id = s.WorkspaceId " +
                "WHERE s.WorkspaceId = @WorkspaceId AND w.UserId = @UserId ORDER BY s.GuncellemeTarihi DESC, s.Id DESC",
                connection))
            {
                command.Parameters.Add("@WorkspaceId", SqlDbType.Int).Value = workspaceId;
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    while (reader.Read())
                        list.Add(new ChatConversation
                        {
                            Id = reader.GetInt64(0),
                            Title = reader.GetString(1),
                            Updated = reader.GetDateTime(2)
                        });
                }
            }
            return list;
        }

        /// <summary>Yeni sohbet açar (sahiplik çağıran tarafından kontrol edilmiş olmalı).</summary>
        public static long Create(int workspaceId, string title)
        {
            if (title.Length > MaxTitleLength)
                title = title.Substring(0, MaxTitleLength - 1) + "…";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "INSERT INTO dbo.AiSohbetler (WorkspaceId, Baslik) OUTPUT INSERTED.Id VALUES (@WorkspaceId, @Baslik)", connection))
            {
                command.Parameters.Add("@WorkspaceId", SqlDbType.Int).Value = workspaceId;
                command.Parameters.Add("@Baslik", SqlDbType.NVarChar, MaxTitleLength).Value = title;
                return (long)command.ExecuteScalar();
            }
        }

        public static bool Delete(int userId, long conversationId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "DELETE s FROM dbo.AiSohbetler s JOIN dbo.Workspaces w ON w.Id = s.WorkspaceId " +
                "WHERE s.Id = @Id AND w.UserId = @UserId", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.BigInt).Value = conversationId;
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                return command.ExecuteNonQuery() > 0;
            }
        }

        /// <summary>Sohbetin mesajları, eskiden yeniye.</summary>
        public static List<ChatMessage> Messages(int userId, long conversationId)
        {
            var list = new List<ChatMessage>();
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "SELECT m.Id, m.Rol, m.Metin, m.Dusunce, m.Adimlar, m.Degisiklikler, m.Uygulandi, m.Model, " +
                "m.GirdiToken, m.CiktiToken, m.DusunceToken, m.Birim, m.Tarih FROM dbo.AiMesajlar m " +
                "JOIN dbo.AiSohbetler s ON s.Id = m.SohbetId JOIN dbo.Workspaces w ON w.Id = s.WorkspaceId " +
                "WHERE m.SohbetId = @Id AND w.UserId = @UserId ORDER BY m.Id", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.BigInt).Value = conversationId;
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    while (reader.Read())
                        list.Add(new ChatMessage
                        {
                            Id = reader.GetInt64(0),
                            Role = reader.GetString(1),
                            Text = reader.GetString(2),
                            Thought = Db.GetNullableString(reader, "Dusunce"),
                            StepsJson = Db.GetNullableString(reader, "Adimlar"),
                            ChangesJson = Db.GetNullableString(reader, "Degisiklikler"),
                            Applied = reader["Uygulandi"] as bool?,
                            Model = Db.GetNullableString(reader, "Model"),
                            InputTokens = reader["GirdiToken"] as int?,
                            OutputTokens = reader["CiktiToken"] as int?,
                            ThoughtTokens = reader["DusunceToken"] as int?,
                            Units = reader["Birim"] as int?,
                            Date = reader.GetDateTime(12)
                        });
                }
            }
            return list;
        }

        /// <summary>Mesaj ekler ve sohbetin güncellenme tarihini yeniler (sahiplik çağıran tarafından kontrol edilmiş olmalı).</summary>
        public static long AddMessage(long conversationId, ChatMessage message)
        {
            const string sql =
                "INSERT INTO dbo.AiMesajlar (SohbetId, Rol, Metin, Dusunce, Adimlar, Degisiklikler, Model, " +
                "GirdiToken, CiktiToken, DusunceToken, Birim) OUTPUT INSERTED.Id " +
                "VALUES (@SohbetId, @Rol, @Metin, @Dusunce, @Adimlar, @Degisiklikler, @Model, @Girdi, @Cikti, @DusunceToken, @Birim); " +
                "UPDATE dbo.AiSohbetler SET GuncellemeTarihi = SYSUTCDATETIME() WHERE Id = @SohbetId;";
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(sql, connection))
            {
                command.Parameters.Add("@SohbetId", SqlDbType.BigInt).Value = conversationId;
                command.Parameters.Add("@Rol", SqlDbType.VarChar, 10).Value = message.Role;
                command.Parameters.Add("@Metin", SqlDbType.NVarChar, -1).Value = message.Text ?? "";
                command.Parameters.Add("@Dusunce", SqlDbType.NVarChar, -1).Value = Db.ToDbValue(message.Thought);
                command.Parameters.Add("@Adimlar", SqlDbType.NVarChar, -1).Value = Db.ToDbValue(message.StepsJson);
                command.Parameters.Add("@Degisiklikler", SqlDbType.NVarChar, -1).Value = Db.ToDbValue(message.ChangesJson);
                command.Parameters.Add("@Model", SqlDbType.NVarChar, 60).Value = Db.ToDbValue(message.Model);
                command.Parameters.Add("@Girdi", SqlDbType.Int).Value = Db.ToDbValue(message.InputTokens);
                command.Parameters.Add("@Cikti", SqlDbType.Int).Value = Db.ToDbValue(message.OutputTokens);
                command.Parameters.Add("@DusunceToken", SqlDbType.Int).Value = Db.ToDbValue(message.ThoughtTokens);
                command.Parameters.Add("@Birim", SqlDbType.Int).Value = Db.ToDbValue(message.Units);
                return (long)command.ExecuteScalar();
            }
        }

        /// <summary>Kullanıcı önerilen değişiklikleri uyguladı mı / geri aldı mı (yalnızca kendi mesajında).</summary>
        public static bool SetApplied(int userId, long messageId, bool applied)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(
                "UPDATE m SET Uygulandi = @Uygulandi FROM dbo.AiMesajlar m " +
                "JOIN dbo.AiSohbetler s ON s.Id = m.SohbetId JOIN dbo.Workspaces w ON w.Id = s.WorkspaceId " +
                "WHERE m.Id = @Id AND w.UserId = @UserId AND m.Degisiklikler IS NOT NULL", connection))
            {
                command.Parameters.Add("@Uygulandi", SqlDbType.Bit).Value = applied;
                command.Parameters.Add("@Id", SqlDbType.BigInt).Value = messageId;
                command.Parameters.Add("@UserId", SqlDbType.Int).Value = userId;
                return command.ExecuteNonQuery() > 0;
            }
        }
    }
}
