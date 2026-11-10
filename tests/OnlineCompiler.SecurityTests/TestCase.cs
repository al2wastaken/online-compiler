using System;
using System.Collections.Generic;
using OnlineCompiler.Core;

namespace OnlineCompiler.SecurityTests
{
    /// <summary>Tek bir test: hangi dilde hangi kod çalışacak ve sonuç nasıl olmalı.</summary>
    public class TestCase
    {
        public string Category { get; set; }
        public string Name { get; set; }
        public int LanguageId { get; set; }
        public string Code { get; set; }
        public string Stdin { get; set; }

        /// <summary>
        /// Çok dosyalı workspace testleri: ana dosyaya (Code) ek olarak yazılacak dosyalar.
        /// null ise yalnızca ana dosya kullanılır.
        /// </summary>
        public List<SourceFile> ExtraFiles { get; set; }

        /// <summary>
        /// true ise CodeRunner'ın çalıştırmadan reddetmesi (SystemError) beklenen sonuçtur
        /// (örn. "../kacis.py" gibi geçersiz dosya adları). Kontrol Check içinde yapılır.
        /// </summary>
        public bool ExpectRejection { get; set; }

        /// <summary>Beklenen davranışın insan tarafından okunabilir açıklaması (rapora yazılır).</summary>
        public string Expected { get; set; }

        /// <summary>Sonucu kontrol eder: başarılıysa null, değilse neden başarısız olduğunu döndürür.</summary>
        public Func<RunResult, string> Check { get; set; }
    }

    /// <summary>Bir testin çalıştırılma sonucu.</summary>
    public class TestOutcome
    {
        public TestCase Test { get; set; }
        public string LanguageName { get; set; }

        /// <summary>BAŞARILI, BAŞARISIZ veya ANTİVİRÜS ENGELLEDİ.</summary>
        public string Status { get; set; }

        /// <summary>Başarısızlık nedeni veya ek not.</summary>
        public string Detail { get; set; }

        /// <summary>Gerçekte ne olduğunun kısa özeti (çıkış kodu, bayraklar, hata mesajı).</summary>
        public string Observed { get; set; }

        public long ElapsedMs { get; set; }
    }
}
