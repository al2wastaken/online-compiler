using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace OnlineCompiler.Core
{
    /// <summary>Workspace'teki tek bir dosya (ad + içerik).</summary>
    public class SourceFile
    {
        public SourceFile()
        {
        }

        public SourceFile(string name, string content)
        {
            Name = name;
            Content = content;
        }

        /// <summary>Dosya adı, örn. "util.py". Klasör içermez.</summary>
        public string Name { get; set; }

        public string Content { get; set; }
    }

    /// <summary>
    /// Çok dosyalı workspace'lerin güvenlik kuralları. Hem kaydederken (Workspace.ashx) hem de
    /// çalıştırmadan hemen önce (CodeRunner) aynı kurallar uygulanır.
    ///
    /// Dosya adları kullanıcıdan geldiği için sıkı bir beyaz liste kullanılır:
    ///   - yalnızca harf, rakam, alt çizgi ve tire; ad '-' ile başlayamaz (komut seçeneği sanılmasın)
    ///   - tek bir nokta ve dilin izin verdiği uzantı (Languages.IzinliUzantilar)
    ///   - klasör, "..", boşluk, tırnak, $ gibi karakterler yasak
    /// Adlar komutlara kabuk olmadan, "/code/ad" biçiminde ayrı bir argüman olarak verilir.
    /// </summary>
    public static class WorkspaceRules
    {
        public const int MaxFiles = 20;
        public const int MaxTotalBytes = 100 * 1024;
        public const int MaxNameLength = 60;
        public const int MaxWorkspaceNameLength = 60;

        private static readonly Regex SafeName = new Regex(@"^[A-Za-z0-9_][A-Za-z0-9_\-]{0,49}\.[A-Za-z0-9]{1,10}$");

        /// <summary>Tarayıcıdaki doğrulamanın da kullandığı desen (JavaScript RegExp olarak gönderilir).</summary>
        public static string FileNamePattern
        {
            get { return SafeName.ToString(); }
        }

        /// <summary>Dilin kaynak dosya uzantısı (ana dosyanınki), örn. ".py".</summary>
        public static string SourceExtension(LanguageInfo language)
        {
            return Path.GetExtension(language.FileName ?? "").ToLowerInvariant();
        }

        /// <summary>Dilin workspace'te izin verdiği uzantılar. Tanımlı değilse yalnızca kaynak uzantısı.</summary>
        public static List<string> AllowedExtensions(LanguageInfo language)
        {
            var list = new List<string>();
            string source = SourceExtension(language);
            if (source.Length > 0)
                list.Add(source);
            foreach (string part in (language.AllowedExtensions ?? "").Split(','))
            {
                string extension = part.Trim().ToLowerInvariant();
                if (extension.Length > 1 && extension[0] == '.' && !list.Contains(extension))
                    list.Add(extension);
            }
            return list;
        }

        /// <summary>Tek bir dosya adını kontrol eder; sorun yoksa null, varsa mesaj döner.</summary>
        public static string ValidateFileName(LanguageInfo language, string name)
        {
            if (string.IsNullOrEmpty(name) || name.Length > MaxNameLength || !SafeName.IsMatch(name))
                return "Geçersiz dosya adı: \"" + Shorten(name) + "\". Yalnızca harf, rakam, _ ve - kullanılabilir " +
                       "(örn. yardimci" + SourceExtension(language) + ").";
            List<string> allowed = AllowedExtensions(language);
            if (!allowed.Contains(Path.GetExtension(name).ToLowerInvariant()))
                return "\"" + name + "\" uzantısına bu dilde izin verilmiyor. İzin verilenler: " + string.Join(", ", allowed);
            return null;
        }

        /// <summary>
        /// Workspace dosyalarının tamamını kontrol eder: sayı, adlar, tekrar eden ad, ana dosya ve toplam boyut.
        /// Sorun yoksa null, varsa kullanıcıya gösterilebilecek bir mesaj döner.
        /// </summary>
        public static string Validate(LanguageInfo language, IList<SourceFile> files)
        {
            if (language == null)
                return "Dil seçilmedi.";
            if (files == null || files.Count == 0)
                return "Workspace'te dosya yok.";
            if (files.Count > MaxFiles)
                return "Bir workspace'te en fazla " + MaxFiles + " dosya olabilir.";

            // Windows'ta dosya sistemi büyük/küçük harf ayırmaz: "Util.py" ile "util.py" aynı dosyadır
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            bool hasEntry = false;
            long totalBytes = 0;
            foreach (SourceFile file in files)
            {
                if (file == null)
                    return "Geçersiz dosya.";
                string error = ValidateFileName(language, file.Name);
                if (error != null)
                    return error;
                if (!names.Add(file.Name))
                    return "\"" + file.Name + "\" adında birden fazla dosya var.";
                if (file.Name == language.FileName)
                    hasEntry = true;
                totalBytes += Encoding.UTF8.GetByteCount(file.Content ?? "");
            }

            if (!hasEntry)
                return "Ana dosya (" + language.FileName + ") bulunamadı. Program bu dosyadan başlar.";
            if (totalBytes > MaxTotalBytes)
                return "Dosyaların toplam boyutu en fazla " + (MaxTotalBytes / 1024) + " KB olabilir.";
            return null;
        }

        /// <summary>
        /// Derleme komutundaki {kaynaklar} yer tutucusuna gelecek dosyalar: kaynak uzantılı dosyalar,
        /// önce ana dosya, sonra ada göre sıralı. Konteyner içindeki tam yol olarak döner (/code/util.c).
        /// </summary>
        public static List<string> SourcePaths(LanguageInfo language, IList<SourceFile> files, string codeMount)
        {
            string extension = SourceExtension(language);
            var others = new List<string>();
            foreach (SourceFile file in files)
            {
                if (file.Name != language.FileName
                    && string.Equals(Path.GetExtension(file.Name), extension, StringComparison.OrdinalIgnoreCase))
                    others.Add(file.Name);
            }
            others.Sort(StringComparer.Ordinal);

            var paths = new List<string> { codeMount + "/" + language.FileName };
            foreach (string name in others)
                paths.Add(codeMount + "/" + name);
            return paths;
        }

        private static string Shorten(string text)
        {
            if (text == null)
                return "";
            return text.Length > 40 ? text.Substring(0, 40) + "…" : text;
        }
    }
}
