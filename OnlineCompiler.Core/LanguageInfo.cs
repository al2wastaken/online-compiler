namespace OnlineCompiler.Core
{
    /// <summary>
    /// Bir programlama dilinin çalıştırma bilgileri (veritabanındaki Languages tablosunun bir satırı).
    /// Komutlar yalnızca buradan gelir; kullanıcı girdisinden asla komut oluşturulmaz.
    /// </summary>
    public class LanguageInfo
    {
        public int Id { get; set; }

        /// <summary>Ekranda görünen ad, örn. "Python 3.12".</summary>
        public string Name { get; set; }

        /// <summary>Kodun çalışacağı Docker imajı, örn. "onlinecompiler-python".</summary>
        public string DockerImage { get; set; }

        /// <summary>Kodun yazılacağı dosya adı, örn. "main.py". Konteynerde /code/main.py olur.</summary>
        public string FileName { get; set; }

        /// <summary>Derleme komutu. Yorumlanan dillerde null/boş. Çıktılar /build klasörüne yazılmalı.</summary>
        public string CompileCommand { get; set; }

        /// <summary>Çalıştırma komutu, örn. "python /opt/runner/runner.py /code/main.py".</summary>
        public string RunCommand { get; set; }

        /// <summary>
        /// Workspace'te kullanılabilecek uzantılar, virgülle ayrılmış (örn. ".c,.h,.txt").
        /// Boşsa yalnızca ana dosyanın uzantısı kullanılabilir. Bkz. <see cref="WorkspaceRules"/>.
        /// </summary>
        public string AllowedExtensions { get; set; }

        public bool NeedsCompile
        {
            get { return !string.IsNullOrWhiteSpace(CompileCommand); }
        }
    }
}
