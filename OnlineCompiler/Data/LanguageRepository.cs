using System.Collections.Generic;
using System.Data.SqlClient;
using OnlineCompiler.Core;

namespace OnlineCompiler.Data
{
    /// <summary>Languages tablosu işlemleri.</summary>
    public static class LanguageRepository
    {
        private const string SelectColumns =
            "SELECT Id, Ad, DockerImage, DosyaAdi, DerleKomutu, CalistirKomutu, IzinliUzantilar FROM dbo.Languages";

        /// <summary>Aktif dilleri listede görünme sırasına göre döndürür.</summary>
        public static List<LanguageInfo> GetActive()
        {
            var list = new List<LanguageInfo>();
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(SelectColumns + " WHERE Aktif = 1 ORDER BY SiraNo, Ad", connection))
            using (SqlDataReader reader = command.ExecuteReader())
            {
                while (reader.Read())
                    list.Add(Map(reader));
            }
            return list;
        }

        /// <summary>Aktif bir dili Id ile bulur; yoksa veya pasifse null döner.</summary>
        public static LanguageInfo GetActiveById(int id)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(SelectColumns + " WHERE Id = @Id AND Aktif = 1", connection))
            {
                command.Parameters.AddWithValue("@Id", id);
                using (SqlDataReader reader = command.ExecuteReader())
                    return reader.Read() ? Map(reader) : null;
            }
        }

        private static LanguageInfo Map(SqlDataReader reader)
        {
            return new LanguageInfo
            {
                Id = (int)reader["Id"],
                Name = (string)reader["Ad"],
                DockerImage = (string)reader["DockerImage"],
                FileName = (string)reader["DosyaAdi"],
                CompileCommand = Db.GetNullableString(reader, "DerleKomutu"),
                RunCommand = (string)reader["CalistirKomutu"],
                AllowedExtensions = Db.GetNullableString(reader, "IzinliUzantilar")
            };
        }
    }
}
