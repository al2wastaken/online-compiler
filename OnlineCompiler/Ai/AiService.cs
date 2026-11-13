using System;
using System.Collections.Generic;
using System.Configuration;
using System.Globalization;

namespace OnlineCompiler.Ai
{
    /// <summary>
    /// AI Chat'in uygulama genelindeki ayarları. Ayarlar web.config'ten, API anahtarı Secrets.config'ten (GeminiApiKey) okunur.
    /// </summary>
    public static class AiService
    {
        private static readonly string ApiKey = (ConfigurationManager.AppSettings["GeminiApiKey"] ?? "").Trim();

        /// <summary>Anahtar girilmemişse özellik kapalıdır; AI Chat sekmesi gösterilmez.</summary>
        public static bool Enabled
        {
            get { return ApiKey.Length > 0 && Models.Count > 0; }
        }

        public static readonly GeminiClient Client = new GeminiClient(ApiKey, ReadInt("GeminiTimeoutSeconds", 60));

        /// <summary>Kullanıcının seçebildiği modeller (AiModels ayarı); ilki varsayılandır.</summary>
        public static readonly List<AiModel> Models = AiModel.Parse(ConfigurationManager.AppSettings["AiModels"]);

        /// <summary>Kısa süreli patlamalara karşı (bellekte): kullanıcı veya IP başına dakikada en fazla mesaj.</summary>
        public static readonly Core.RateLimiter Limiter =
            new Core.RateLimiter(ReadInt("AiRateLimitPerMinute", 6), TimeSpan.FromMinutes(1));

        // Token bütçesi (birim, bkz. AiCost): son AiWindowHours saatte giriş yapmış kullanıcı AiUserBudget birim,
        // giriş yapmamış kullanıcı AiGuestBudget birim kullanabilir (kayan pencere).
        public static readonly int WindowHours = Math.Max(1, ReadInt("AiWindowHours", 1));
        public static readonly int UserBudget = ReadInt("AiUserBudget", 150000);
        public static readonly int GuestBudget = ReadInt("AiGuestBudget", 20000);

        /// <summary>Bir turda (kullanıcının bir mesajı) en fazla model çağrısı ve en fazla program çalıştırma.</summary>
        public static readonly int MaxStepsPerTurn = ReadInt("AiMaxStepsPerTurn", 8);
        public static readonly int MaxRunsPerTurn = ReadInt("AiMaxRunsPerTurn", 3);

        /// <summary>Geçmiş mesajlardan bağlama en fazla bu kadar token (tahmini) konur; eskileri dışarıda kalır.</summary>
        public static readonly int HistoryTokens = ReadInt("AiHistoryTokens", 12000);

        /// <summary>Gemini 3 düşünme düzeyi: low | medium | high. Yüksek düzey daha çok düşünme tokeni harcar.</summary>
        public static readonly string ThinkingLevel = ReadString("AiThinkingLevel", "medium");

        public static AiModel FindModel(string id)
        {
            foreach (AiModel model in Models)
                if (model.Id == id) return model;
            return null;
        }

        private static string ReadString(string key, string defaultValue)
        {
            string value = ConfigurationManager.AppSettings[key];
            return string.IsNullOrWhiteSpace(value) ? defaultValue : value.Trim();
        }

        internal static int ReadInt(string key, int defaultValue)
        {
            int value;
            return int.TryParse(ConfigurationManager.AppSettings[key], NumberStyles.Integer, CultureInfo.InvariantCulture, out value)
                   && value > 0 ? value : defaultValue;
        }
    }
}
