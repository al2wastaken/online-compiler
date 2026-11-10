using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using OnlineCompiler.Core;

namespace OnlineCompiler.Data
{
    /// <summary>Bir workspace ve dosyaları (Workspaces + WorkspaceFiles tabloları).</summary>
    public class WorkspaceData
    {
        public int Id { get; set; }
        public string Name { get; set; }
        public int LanguageId { get; set; }
        public string ActiveFile { get; set; }
        public DateTime Updated { get; set; }
        public List<SourceFile> Files { get; set; }

        /// <summary>Yapay zekânın yazdığı anlatım (Markdown); yoksa null.</summary>
        public string Explanation { get; set; }
        public DateTime? ExplanationDate { get; set; }
        /// <summary>Anlatım yazıldığı andaki dosyaların özeti (tarayıcı hesaplar; "kod değişti mi?" için).</summary>
        public string ExplanationCodeHash { get; set; }
    }

    /// <summary>
    /// Workspace işlemleri. Her sorgu UserId ile sınırlandırılır: kullanıcı yalnızca kendi workspace'lerini
    /// görebilir, değiştirebilir ve silebilir. Tüm sorgular parametrelidir.
    /// </summary>
    public static class WorkspaceRepository
    {
        /// <summary>Bir kullanıcının en fazla sahip olabileceği workspace sayısı.</summary>
        public const int MaxWorkspacesPerUser = 50;

        /// <summary>Kullanıcının tüm workspace'lerini dosyalarıyla birlikte, oluşturulma sırasıyla döndürür.</summary>
        public static List<WorkspaceData> GetAll(int userId)
        {
            var list = new List<WorkspaceData>();
            var byId = new Dictionary<int, WorkspaceData>();
            using (SqlConnection connection = Db.OpenConnection())
            {
                using (var command = new SqlCommand(
                    "SELECT Id, Ad, LanguageId, AktifDosya, GuncellemeTarihi, Anlatim, AnlatimTarihi, AnlatimKodOzeti " +
                    "FROM dbo.Workspaces " +
                    "WHERE UserId = @UserId ORDER BY Id", connection))
                {
                    command.Parameters.AddWithValue("@UserId", userId);
                    using (SqlDataReader reader = command.ExecuteReader())
                    {
                        while (reader.Read())
                        {
                            var workspace = new WorkspaceData
                            {
                                Id = (int)reader["Id"],
                                Name = (string)reader["Ad"],
                                LanguageId = (int)reader["LanguageId"],
                                ActiveFile = Db.GetNullableString(reader, "AktifDosya"),
                                Updated = (DateTime)reader["GuncellemeTarihi"],
                                Files = new List<SourceFile>(),
                                Explanation = Db.GetNullableString(reader, "Anlatim"),
                                ExplanationDate = reader["AnlatimTarihi"] as DateTime?,
                                ExplanationCodeHash = Db.GetNullableString(reader, "AnlatimKodOzeti")
                            };
                            list.Add(workspace);
                            byId[workspace.Id] = workspace;
                        }
                    }
                }

                using (var command = new SqlCommand(
                    "SELECT f.WorkspaceId, f.DosyaAdi, f.Icerik FROM dbo.WorkspaceFiles f " +
                    "JOIN dbo.Workspaces w ON w.Id = f.WorkspaceId " +
                    "WHERE w.UserId = @UserId ORDER BY f.WorkspaceId, f.SiraNo", connection))
                {
                    command.Parameters.AddWithValue("@UserId", userId);
                    using (SqlDataReader reader = command.ExecuteReader())
                    {
                        while (reader.Read())
                        {
                            WorkspaceData workspace;
                            if (byId.TryGetValue((int)reader["WorkspaceId"], out workspace))
                                workspace.Files.Add(new SourceFile((string)reader["DosyaAdi"], (string)reader["Icerik"]));
                        }
                    }
                }
            }
            return list;
        }

        public static int Count(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("SELECT COUNT(*) FROM dbo.Workspaces WHERE UserId = @UserId", connection))
            {
                command.Parameters.AddWithValue("@UserId", userId);
                return (int)command.ExecuteScalar();
            }
        }

        /// <summary>Yeni workspace oluşturur ve Id'sini döndürür. Dosyalar önceden doğrulanmış olmalıdır.</summary>
        public static int Create(int userId, WorkspaceData workspace)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (SqlTransaction transaction = connection.BeginTransaction())
            {
                int id;
                using (var command = new SqlCommand(
                    "INSERT INTO dbo.Workspaces (UserId, LanguageId, Ad, AktifDosya, Anlatim, AnlatimTarihi, AnlatimKodOzeti) " +
                    "OUTPUT INSERTED.Id VALUES (@UserId, @LanguageId, @Ad, @AktifDosya, @Anlatim, @AnlatimTarihi, @AnlatimKodOzeti)",
                    connection, transaction))
                {
                    command.Parameters.AddWithValue("@UserId", userId);
                    command.Parameters.AddWithValue("@LanguageId", workspace.LanguageId);
                    command.Parameters.Add("@Ad", SqlDbType.NVarChar, 60).Value = workspace.Name;
                    command.Parameters.Add("@AktifDosya", SqlDbType.NVarChar, 80).Value = Db.ToDbValue(workspace.ActiveFile);
                    AddExplanationParameters(command, workspace);
                    id = (int)command.ExecuteScalar();
                }
                InsertFiles(connection, transaction, id, workspace.Files);
                transaction.Commit();
                return id;
            }
        }

        /// <summary>
        /// Workspace'in adını, aktif dosyasını ve tüm dosyalarını günceller (dosyalar baştan yazılır).
        /// Dil değiştirilemez. Workspace bu kullanıcıya ait değilse veya yoksa false döner.
        /// </summary>
        public static bool Update(int userId, WorkspaceData workspace)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (SqlTransaction transaction = connection.BeginTransaction())
            {
                using (var command = new SqlCommand(
                    "UPDATE dbo.Workspaces SET Ad = @Ad, AktifDosya = @AktifDosya, GuncellemeTarihi = SYSDATETIME(), " +
                    "Anlatim = @Anlatim, AnlatimTarihi = @AnlatimTarihi, AnlatimKodOzeti = @AnlatimKodOzeti " +
                    "WHERE Id = @Id AND UserId = @UserId AND LanguageId = @LanguageId", connection, transaction))
                {
                    command.Parameters.AddWithValue("@Id", workspace.Id);
                    command.Parameters.AddWithValue("@UserId", userId);
                    command.Parameters.AddWithValue("@LanguageId", workspace.LanguageId);
                    command.Parameters.Add("@Ad", SqlDbType.NVarChar, 60).Value = workspace.Name;
                    command.Parameters.Add("@AktifDosya", SqlDbType.NVarChar, 80).Value = Db.ToDbValue(workspace.ActiveFile);
                    AddExplanationParameters(command, workspace);
                    if (command.ExecuteNonQuery() == 0)
                        return false;   // başkasının workspace'i, silinmiş veya dili farklı
                }
                using (var command = new SqlCommand(
                    "DELETE FROM dbo.WorkspaceFiles WHERE WorkspaceId = @Id", connection, transaction))
                {
                    command.Parameters.AddWithValue("@Id", workspace.Id);
                    command.ExecuteNonQuery();
                }
                InsertFiles(connection, transaction, workspace.Id, workspace.Files);
                transaction.Commit();
                return true;
            }
        }

        /// <summary>Workspace'i (ve ON DELETE CASCADE ile dosyalarını) siler.</summary>
        public static bool Delete(int userId, int id)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("DELETE FROM dbo.Workspaces WHERE Id = @Id AND UserId = @UserId", connection))
            {
                command.Parameters.AddWithValue("@Id", id);
                command.Parameters.AddWithValue("@UserId", userId);
                return command.ExecuteNonQuery() > 0;
            }
        }

        private static void AddExplanationParameters(SqlCommand command, WorkspaceData workspace)
        {
            command.Parameters.Add("@Anlatim", SqlDbType.NVarChar, -1).Value = Db.ToDbValue(workspace.Explanation);
            command.Parameters.Add("@AnlatimTarihi", SqlDbType.DateTime2).Value = Db.ToDbValue(workspace.ExplanationDate);
            command.Parameters.Add("@AnlatimKodOzeti", SqlDbType.VarChar, 16).Value = Db.ToDbValue(workspace.ExplanationCodeHash);
        }

        private static void InsertFiles(SqlConnection connection, SqlTransaction transaction, int workspaceId, List<SourceFile> files)
        {
            for (int i = 0; i < files.Count; i++)
            {
                using (var command = new SqlCommand(
                    "INSERT INTO dbo.WorkspaceFiles (WorkspaceId, DosyaAdi, Icerik, SiraNo) " +
                    "VALUES (@WorkspaceId, @DosyaAdi, @Icerik, @SiraNo)", connection, transaction))
                {
                    command.Parameters.AddWithValue("@WorkspaceId", workspaceId);
                    command.Parameters.Add("@DosyaAdi", SqlDbType.NVarChar, 80).Value = files[i].Name;
                    command.Parameters.Add("@Icerik", SqlDbType.NVarChar, -1).Value = files[i].Content ?? "";
                    command.Parameters.AddWithValue("@SiraNo", i);
                    command.ExecuteNonQuery();
                }
            }
        }
    }
}
