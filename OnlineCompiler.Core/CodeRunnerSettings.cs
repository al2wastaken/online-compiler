namespace OnlineCompiler.Core
{
    /// <summary>CodeRunner ayarları. Web uygulaması bunları web.config'ten doldurur.</summary>
    public class CodeRunnerSettings
    {
        /// <summary>docker.exe yolu. PATH'te ise sadece "docker" yeterli.</summary>
        public string DockerPath { get; set; } = "docker";

        /// <summary>Geçici klasörlerin kökü. Boşsa %LOCALAPPDATA%\OnlineCompiler\work kullanılır.</summary>
        public string WorkRoot { get; set; }

        /// <summary>
        /// Docker motorunun adresi (DOCKER_HOST). Boşsa docker.exe'nin varsayılanı kullanılır (Docker Desktop).
        /// Windows Server'da motor WSL2 içindeki Linux'ta çalışır: "tcp://127.0.0.1:2375".
        /// </summary>
        public string DockerHost { get; set; }

        /// <summary>
        /// Klasör yolu çevirisi: "WindowsKökü=LinuxKökü", örn. "C:\OcWork=/mnt/c/OcWork".
        /// Docker Desktop Windows yollarını kendisi çevirir; WSL2 içindeki Docker motoru ise yalnızca Linux yollarını
        /// tanır. Bu yüzden konteynere bağlanan klasörlerin yolu motora gönderilmeden önce çevrilir. Boşsa çeviri yok.
        /// </summary>
        public string HostPathMap { get; set; }

        public int RunTimeoutSeconds { get; set; } = 10;

        /// <summary>Terminalden etkileşimli çalıştırmada süre sınırı (kullanıcının girdi yazması için daha uzun).</summary>
        public int InteractiveTimeoutSeconds { get; set; } = 60;
        public int CompileTimeoutSeconds { get; set; } = 30;

        /// <summary>stdout ve stderr için ayrı ayrı okunacak en fazla bayt.</summary>
        public int MaxOutputBytes { get; set; } = 64 * 1024;

        /// <summary>Aynı anda çalışabilecek en fazla konteyner sayısı.</summary>
        public int MaxConcurrentRuns { get; set; } = 3;

        /// <summary>Boş yer beklerken en fazla kaç saniye beklenir.</summary>
        public int QueueWaitSeconds { get; set; } = 20;

        /// <summary>Konteyner kullanıcısı (root olmayan). İmajlardaki "runner" kullanıcısı 10001'dir.</summary>
        public string ContainerUser { get; set; } = "10001:10001";

        public string RunMemory { get; set; } = "256m";

        /// <summary>Derleyiciler (javac, csc) 256 MB'ta zorlanır; derleme adımına daha fazla bellek verilir.</summary>
        public string CompileMemory { get; set; } = "512m";

        public string Cpus { get; set; } = "0.5";
        public int PidsLimit { get; set; } = 64;

        /// <summary>Konteyner içinde tek bir dosyanın en fazla boyutu (ulimit fsize).</summary>
        public long MaxFileSizeBytes { get; set; } = 16 * 1024 * 1024;

        public int MaxImages { get; set; } = 10;
        public int MaxImageBytes { get; set; } = 2 * 1024 * 1024;
    }
}
