using System;
using System.Configuration;
using OnlineCompiler.Core;

namespace OnlineCompiler
{
    /// <summary>
    /// Uygulama genelinde paylaşılan CodeRunner ve RateLimiter örnekleri.
    /// Ayarlar web.config'teki appSettings bölümünden okunur.
    /// </summary>
    public static class RunnerService
    {
        public static readonly CodeRunner Runner = new CodeRunner(LoadSettings());

        /// <summary>Kullanıcı başına kod çalıştırma sınırı.</summary>
        public static readonly RateLimiter RateLimiter =
            new RateLimiter(ReadInt("RateLimitPerMinute", 10), TimeSpan.FromMinutes(1));

        /// <summary>
        /// IP başına giriş denemesi sınırı (çok sayıda hesabı deneyen saldırılara karşı). Okul/ev ağında herkes aynı
        /// IP'yi paylaştığı için çok düşük tutulmaz; tek bir hesabı korumak LoginFailLimiter'ın işidir.
        /// </summary>
        public static readonly RateLimiter LoginLimiter =
            new RateLimiter(ReadInt("LoginLimitPerIp", 30), TimeSpan.FromMinutes(5));

        /// <summary>
        /// Kullanıcı adı başına HATALI giriş sınırı (tek bir hesabın şifresini denemeye karşı). Sınır dolunca doğru şifre
        /// de kabul edilmez. Var olmayan kullanıcı adları da aynı şekilde sayılır: hangi adların var olduğu anlaşılmaz.
        /// </summary>
        public static readonly RateLimiter LoginFailLimiter =
            new RateLimiter(ReadInt("LoginFailLimitPerUser", 5), TimeSpan.FromMinutes(ReadInt("LoginLockMinutes", 15)));

        /// <summary>IP başına kayıt sınırı (toplu sahte hesap açmaya karşı).</summary>
        public static readonly RateLimiter RegisterLimiter =
            new RateLimiter(ReadInt("RegisterLimitPerIp", 20), TimeSpan.FromHours(1));

        /// <summary>Kullanıcı başına e-posta doğrulama kodu gönderme sınırı (Security/EmailVerification.cs).</summary>
        public static readonly RateLimiter EmailSendLimiter =
            new RateLimiter(ReadInt("EmailSendLimitPerHour", 5), TimeSpan.FromHours(1));

        // Not: Diller burada değil, veritabanındaki Languages tablosunda tanımlıdır (bkz. Data\LanguageRepository).

        private static CodeRunnerSettings LoadSettings()
        {
            return new CodeRunnerSettings
            {
                DockerPath = ReadString("DockerPath", "docker"),
                WorkRoot = ReadString("WorkRoot", null),
                DockerHost = ReadString("DockerHost", null),
                HostPathMap = ReadString("DockerHostPathMap", null),
                RunTimeoutSeconds = ReadInt("RunTimeoutSeconds", 10),
                CompileTimeoutSeconds = ReadInt("CompileTimeoutSeconds", 30),
                InteractiveTimeoutSeconds = ReadInt("InteractiveTimeoutSeconds", 60),
                MaxOutputBytes = ReadInt("MaxOutputKB", 64) * 1024,
                MaxConcurrentRuns = ReadInt("MaxConcurrentRuns", 3)
            };
        }

        private static string ReadString(string key, string defaultValue)
        {
            string value = ConfigurationManager.AppSettings[key];
            return string.IsNullOrWhiteSpace(value) ? defaultValue : value.Trim();
        }

        private static int ReadInt(string key, int defaultValue)
        {
            int value;
            return int.TryParse(ConfigurationManager.AppSettings[key], out value) && value > 0 ? value : defaultValue;
        }
    }
}
