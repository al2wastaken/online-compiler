using System.Collections.Generic;
using System.Data.SqlClient;

namespace OnlineCompiler.Data
{
    /// <summary>Hazır örnek program (Ornekler tablosunun bir satırı).</summary>
    public class Example
    {
        public int Id { get; set; }
        public int LanguageId { get; set; }
        public string Title { get; set; }
        public string Code { get; set; }
        public string Stdin { get; set; }
    }

    /// <summary>Ornekler tablosu işlemleri.</summary>
    public static class ExampleRepository
    {
        private const string SelectColumns = "SELECT Id, LanguageId, Baslik, Kod, Stdin FROM dbo.Ornekler";

        public static List<Example> GetByLanguage(int languageId)
        {
            var list = new List<Example>();
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(SelectColumns + " WHERE LanguageId = @LanguageId ORDER BY SiraNo, Baslik", connection))
            {
                command.Parameters.AddWithValue("@LanguageId", languageId);
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    while (reader.Read())
                        list.Add(Map(reader));
                }
            }
            return list;
        }

        /// <summary>Dil seçilince editöre yüklenecek ilk örnek (genellikle "Merhaba Dünya"); yoksa null.</summary>
        public static Example GetFirstForLanguage(int languageId)
        {
            List<Example> examples = GetByLanguage(languageId);
            return examples.Count > 0 ? examples[0] : null;
        }

        public static Example GetById(int id)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand(SelectColumns + " WHERE Id = @Id", connection))
            {
                command.Parameters.AddWithValue("@Id", id);
                using (SqlDataReader reader = command.ExecuteReader())
                    return reader.Read() ? Map(reader) : null;
            }
        }

        private static Example Map(SqlDataReader reader)
        {
            return new Example
            {
                Id = (int)reader["Id"],
                LanguageId = (int)reader["LanguageId"],
                Title = (string)reader["Baslik"],
                Code = (string)reader["Kod"],
                Stdin = Db.GetNullableString(reader, "Stdin")
            };
        }
    }
}
