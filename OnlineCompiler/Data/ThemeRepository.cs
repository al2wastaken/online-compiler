using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;

namespace OnlineCompiler.Data
{
    /// <summary>
    /// Giriş yapmış kullanıcının seçtiği site teması (Users.Tema). Tema listesi ve menü Scripts/theme.js'tedir;
    /// buradaki liste yalnızca veritabanına ve sayfaya yazılan değerin geçerli olduğunu kontrol eder.
    /// </summary>
    public static class ThemeRepository
    {
        /// <summary>Geçerli tema kimlikleri ("system": işletim sisteminin açık / koyu ayarını izle).</summary>
        public static readonly HashSet<string> Allowed = new HashSet<string>(StringComparer.Ordinal)
        {
            "system", "site-light", "site-dark", "vs-light", "vs-dark", "github-light",
            "solarized-light", "solarized-dark", "monokai", "dracula", "nord", "hc-black"
        };

        /// <summary>Kullanıcının kayıtlı teması; seçmemişse veya değer artık geçerli değilse null.</summary>
        public static string Get(int userId)
        {
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("SELECT Tema FROM dbo.Users WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                string theme = command.ExecuteScalar() as string;
                return theme != null && Allowed.Contains(theme) ? theme : null;
            }
        }

        public static void Set(int userId, string theme)
        {
            if (!Allowed.Contains(theme))
                throw new ArgumentException("Geçersiz tema.", "theme");
            using (SqlConnection connection = Db.OpenConnection())
            using (var command = new SqlCommand("UPDATE dbo.Users SET Tema = @Tema WHERE Id = @Id", connection))
            {
                command.Parameters.Add("@Tema", SqlDbType.VarChar, 32).Value = theme;
                command.Parameters.Add("@Id", SqlDbType.Int).Value = userId;
                command.ExecuteNonQuery();
            }
        }
    }
}
