using System;
using System.Configuration;
using System.Data.SqlClient;

namespace OnlineCompiler.Data
{
    /// <summary>
    /// Veritabanı bağlantısı. Bağlantı dizesi web.config'teki "OnlineCompilerDb" kaydından okunur.
    /// Tüm sorgular parametrelidir (SQL injection'a karşı); kullanıcı girdisi asla SQL metnine eklenmez.
    /// </summary>
    public static class Db
    {
        // LocalDB boşta kalınca kendini kapatır; ilk istek onu uyandırırken bağlantı bir kez başarısız
        // olabilir. Ayrıca LocalDB yeniden başladıysa havuzdaki eski bağlantılar artık çalışmaz.
        // Bu yüzden bağlantıyı açarken birkaç kez, kısa aralıklarla deneriz.
        private const int MaxOpenAttempts = 3;

        public static SqlConnection OpenConnection()
        {
            var setting = ConfigurationManager.ConnectionStrings["OnlineCompilerDb"];
            if (setting == null)
                throw new InvalidOperationException("web.config içinde 'OnlineCompilerDb' bağlantı dizesi bulunamadı.");

            for (int attempt = 1; ; attempt++)
            {
                var connection = new SqlConnection(setting.ConnectionString);
                try
                {
                    connection.Open();
                    return connection;
                }
                catch (SqlException ex) when (attempt < MaxOpenAttempts)
                {
                    connection.Dispose();
                    System.Diagnostics.Trace.TraceWarning("Veritabanı bağlantısı açılamadı (deneme " + attempt + "): " + ex.Message);
                    SqlConnection.ClearAllPools();             // bozuk havuz bağlantılarını at
                    System.Threading.Thread.Sleep(1000 * attempt);   // LocalDB'ye uyanması için zaman tanı
                }
            }
        }

        /// <summary>NULL olabilen bir string sütunu okur.</summary>
        public static string GetNullableString(SqlDataReader reader, string column)
        {
            int index = reader.GetOrdinal(column);
            return reader.IsDBNull(index) ? null : reader.GetString(index);
        }

        /// <summary>C# null değerini SQL NULL'a çevirir (parametrelerde kullanılır).</summary>
        public static object ToDbValue(object value)
        {
            return value ?? DBNull.Value;
        }
    }
}
