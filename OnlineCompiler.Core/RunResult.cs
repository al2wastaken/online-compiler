using System.Collections.Generic;

namespace OnlineCompiler.Core
{
    /// <summary>Bir kod çalıştırma isteğinin sonucu.</summary>
    public class RunResult
    {
        /// <summary>
        /// Kod hiç çalıştırılamadıysa nedeni (Docker yok, imaj yok, sunucu meşgul...).
        /// null ise çalıştırma gerçekleşmiştir.
        /// </summary>
        public string SystemError { get; set; }

        /// <summary>Derleme adımı başarısız olduysa true; ayrıntı CompileOutput içindedir.</summary>
        public bool CompileFailed { get; set; }

        /// <summary>Derleyicinin çıktısı: başarısızsa hatalar, başarılıysa varsa uyarılar. Derleme yoksa null.</summary>
        public string CompileOutput { get; set; }

        /// <summary>Derleme adımının süresi (derlenmeyen dillerde 0).</summary>
        public long CompileDurationMs { get; set; }

        public string Stdout { get; set; } = "";
        public string Stderr { get; set; } = "";
        public int? ExitCode { get; set; }

        /// <summary>Çalıştırma adımının süresi (konteynerin açılıp kapanması dahil).</summary>
        public long DurationMs { get; set; }

        public bool TimedOut { get; set; }

        /// <summary>Etkileşimli çalıştırmada kullanıcı programı "Durdur" ile sonlandırdı.</summary>
        public bool Stopped { get; set; }

        public bool OutputTruncated { get; set; }

        /// <summary>Konteyner 137 koduyla (SIGKILL) bitti ama zaman aşımı yoktu: büyük ihtimalle bellek sınırı.</summary>
        public bool MemoryLimitExceeded { get; set; }

        /// <summary>Program tarafından üretilen PNG grafikler (base64).</summary>
        public List<string> ImagesBase64 { get; } = new List<string>();

        /// <summary>Kullanıcıya gösterilecek bilgilendirme mesajları (zaman aşımı, çıktı kesildi...).</summary>
        public List<string> Warnings { get; } = new List<string>();

        public bool IsSuccess
        {
            get { return SystemError == null && !CompileFailed && !TimedOut && ExitCode == 0; }
        }

        public static RunResult FromSystemError(string message)
        {
            return new RunResult { SystemError = message };
        }
    }
}
