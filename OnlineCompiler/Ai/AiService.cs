using System;
using System.Configuration;
using OnlineCompiler.Core;

namespace OnlineCompiler.Ai
{
    /// <summary>
    /// Uygulama genelinde paylaşılan Gemini istemcisi ve yapay zekâ hız sınırlayıcısı.
    /// Ayarlar web.config'ten (GeminiModels, GeminiTimeoutSeconds, AiRateLimitPerMinute),
    /// API anahtarı Secrets.config'ten (GeminiApiKey) okunur.
    /// </summary>
    public static class AiService
    {
        private static readonly string ApiKey = (ConfigurationManager.AppSettings["GeminiApiKey"] ?? "").Trim();

        /// <summary>Anahtar girilmemişse özellik kapalıdır; editördeki "AI ile yaz" düğmesi gösterilmez.</summary>
        public static bool Enabled
        {
            get { return ApiKey.Length > 0; }
        }

        public static readonly GeminiClient Client = new GeminiClient(
            ApiKey,
            (ConfigurationManager.AppSettings["GeminiModels"] ?? "gemini-flash-latest")
                .Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries),
            ReadInt("GeminiTimeoutSeconds", 60));

        /// <summary>Kısa süreli patlamalara karşı (bellekte): kullanıcı veya IP başına dakikada en fazla istek.</summary>
        public static readonly RateLimiter Limiter =
            new RateLimiter(ReadInt("AiRateLimitPerMinute", 5), TimeSpan.FromMinutes(1));

        // Kalıcı kota (veritabanında, bkz. AiQuota): giriş yapmamış kullanıcının toplam hakkı ve
        // giriş yapmış kullanıcının kayan penceredeki hakkı
        public static readonly int GuestLimit = ReadInt("AiGuestLimit", 1);
        public static readonly int UserLimit = ReadInt("AiUserLimit", 20);
        public static readonly int UserWindowMinutes = ReadInt("AiUserWindowMinutes", 30);

        /// <summary>Site geneli günlük AI isteği sınırı (maliyet sigortası). 0 = sınırsız.</summary>
        public static readonly int DailyLimit = ReadInt("AiDailyLimit", 500);

        private static int ReadInt(string key, int defaultValue)
        {
            int value;
            return int.TryParse(ConfigurationManager.AppSettings[key], out value) && value > 0 ? value : defaultValue;
        }
    }
}
