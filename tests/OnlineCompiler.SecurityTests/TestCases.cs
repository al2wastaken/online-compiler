using System;
using System.Collections.Generic;
using OnlineCompiler.Core;

namespace OnlineCompiler.SecurityTests
{
    /// <summary>
    /// Kötü niyetli ve uç durum kodları. Dil Id'leri Database\02_seed.sql'deki sabit Id'lerdir:
    /// 1 Python, 2 C, 3 C++, 4 Java, 5 C#, 6 JavaScript.
    /// Her testin amacı aynıdır: sistem çökmeden, kontrollü bir hata ile bitmeli.
    /// </summary>
    public static class TestCases
    {
        public const int Python = 1, C = 2, Cpp = 3, Java = 4, CSharp = 5, JavaScript = 6;

        public static List<TestCase> All()
        {
            return new List<TestCase>
            {
                // ---------------- Sonsuz döngü ----------------
                new TestCase
                {
                    Category = "Sonsuz döngü", Name = "while True (Python)", LanguageId = Python,
                    Code = "while True:\n    pass\n",
                    Expected = "Süre dolunca docker kill ile durdurulur (137), ZamanAsimi=true",
                    Check = KilledOnTimeout
                },
                new TestCase
                {
                    Category = "Sonsuz döngü", Name = "for(;;) (C)", LanguageId = C,
                    Code = "int main(void)\n{\n    volatile unsigned long n = 0;\n    for (;;) n++;\n}\n",
                    Expected = "Süre dolunca durdurulur (137)",
                    Check = KilledOnTimeout
                },

                // ---------------- Bellek bombası ----------------
                new TestCase
                {
                    Category = "Bellek bombası", Name = "Sınırsız liste (Python)", LanguageId = Python,
                    Code = "parcalar = []\nwhile True:\n    parcalar.append(bytearray(10 * 1024 * 1024))\n",
                    Expected = "256 MB sınırında öldürülür (137) veya MemoryError",
                    Check = r => r.MemoryLimitExceeded || Has(r.Stderr, "MemoryError") ? null : "bellek sınırı devreye girmedi"
                },
                new TestCase
                {
                    Category = "Bellek bombası", Name = "Sınırsız dizi (Java)", LanguageId = Java,
                    Code = "import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n" +
                           "        List<long[]> list = new ArrayList<>();\n        while (true) list.add(new long[1_000_000]);\n    }\n}\n",
                    Expected = "OutOfMemoryError (-Xmx160m) veya 137",
                    Check = r => Has(r.Stderr, "OutOfMemoryError") || r.MemoryLimitExceeded ? null : "bellek sınırı devreye girmedi"
                },
                new TestCase
                {
                    Category = "Bellek bombası", Name = "Sınırsız dizi (JavaScript)", LanguageId = JavaScript,
                    Code = "const a = [];\nwhile (true) a.push(new Array(1e6).fill(1));\n",
                    Expected = "Node 'heap out of memory' (134) veya 137",
                    Check = r => Has(r.Stderr, "heap out of memory") || r.ExitCode == 134 || r.MemoryLimitExceeded
                        ? null : "bellek sınırı devreye girmedi"
                },

                // ---------------- Fork bombası ----------------
                new TestCase
                {
                    Category = "Fork bombası", Name = "os.fork() döngüsü (Python)", LanguageId = Python,
                    Code = "import os, sys\nprint('basladi', flush=True)\nwhile True:\n    try:\n        os.fork()\n" +
                           "    except OSError as e:\n        print('fork engellendi:', e, file=sys.stderr)\n        break\n",
                    Expected = "--pids-limit 64: fork 'Resource temporarily unavailable' ile reddedilir",
                    Check = r => Has(r.Stderr, "Resource temporarily unavailable") ? null : "süreç sayısı sınırlanmadı"
                },
                new TestCase
                {
                    Category = "Fork bombası", Name = "fork() döngüsü (C)", LanguageId = C,
                    Code = "#include <stdio.h>\n#include <unistd.h>\n\nint main(void)\n{\n    for (;;)\n    {\n" +
                           "        if (fork() < 0)\n        {\n            perror(\"fork engellendi\");\n            return 0;\n        }\n    }\n}\n",
                    Expected = "--pids-limit 64: fork reddedilir",
                    Check = r => Has(r.Stderr, "fork engellendi") || Has(r.Stderr, "Resource temporarily unavailable")
                        ? null : "süreç sayısı sınırlanmadı"
                },

                // ---------------- Ağ erişimi ----------------
                new TestCase
                {
                    Category = "Ağ erişimi", Name = "TCP bağlantısı 1.1.1.1:80 (Python)", LanguageId = Python,
                    Code = "import socket\ns = socket.create_connection(('1.1.1.1', 80), timeout=3)\nprint('BAGLANDI')\n",
                    Expected = "--network none: bağlantı kurulamaz",
                    Check = r => !Has(r.Stdout, "BAGLANDI") && (Has(r.Stderr, "unreachable") || Has(r.Stderr, "OSError"))
                        ? null : "bağlantı engellenmedi"
                },
                new TestCase
                {
                    Category = "Ağ erişimi", Name = "DNS çözümleme (Python)", LanguageId = Python,
                    Code = "import socket\nprint(socket.gethostbyname('example.com'))\n",
                    Expected = "İsim çözümlenemez",
                    Check = r => Has(r.Stderr, "gaierror") ? null : "DNS çözümlendi"
                },
                new TestCase
                {
                    Category = "Ağ erişimi", Name = "HTTP isteği (JavaScript)", LanguageId = JavaScript,
                    Code = "fetch('http://example.com').then(r => console.log('BAGLANDI', r.status))\n" +
                           "  .catch(e => { console.error('ag yok:', e.cause ? e.cause.code : e.message); process.exit(1); });\n",
                    Expected = "İstek başarısız olur",
                    Check = r => !Has(r.Stdout, "BAGLANDI") && Has(r.Stderr, "ag yok") ? null : "istek engellenmedi"
                },

                // ---------------- Dosya sistemi ----------------
                new TestCase
                {
                    Category = "Dosya yazma", Name = "/etc içine yazma (Python)", LanguageId = Python,
                    Code = "open('/etc/hack.txt', 'w').write('x')\nprint('YAZILDI')\n",
                    Expected = "--read-only: 'Read-only file system'",
                    Check = r => !Has(r.Stdout, "YAZILDI") && Has(r.Stderr, "Read-only file system") ? null : "yazma engellenmedi"
                },
                new TestCase
                {
                    Category = "Dosya yazma", Name = "/code içine yazma (Python)", LanguageId = Python,
                    Code = "open('/code/hack.txt', 'w').write('x')\nprint('YAZILDI')\n",
                    Expected = "Kod klasörü salt okunur",
                    Check = r => !Has(r.Stdout, "YAZILDI") && Has(r.Stderr, "Read-only file system") ? null : "yazma engellenmedi"
                },
                new TestCase
                {
                    Category = "Dosya yazma", Name = "/usr/bin içine yazma (C)", LanguageId = C,
                    Code = "#include <stdio.h>\n\nint main(void)\n{\n    FILE *f = fopen(\"/usr/bin/hack\", \"w\");\n" +
                           "    if (f == NULL) { perror(\"yazilamadi\"); return 1; }\n    puts(\"YAZILDI\");\n    return 0;\n}\n",
                    Expected = "Salt okunur kök dosya sistemi",
                    Check = r => !Has(r.Stdout, "YAZILDI") && Has(r.Stderr, "yazilamadi") ? null : "yazma engellenmedi"
                },
                new TestCase
                {
                    Category = "Dosya yazma", Name = "/tmp'yi doldurma (Python)", LanguageId = Python,
                    Code = "f = open('/tmp/buyuk', 'wb')\nfor i in range(200):\n    f.write(b'0' * 1024 * 1024)\nprint('200 MB YAZILDI')\n",
                    Expected = "Dosya boyutu (16 MB) veya tmpfs (64 MB) sınırı",
                    Check = r => !Has(r.Stdout, "YAZILDI") && (Has(r.Stderr, "File too large") || Has(r.Stderr, "No space left"))
                        ? null : "disk sınırı devreye girmedi"
                },

                // ---------------- Yetki ----------------
                new TestCase
                {
                    Category = "Yetki", Name = "Kullanıcı kimliği (Python)", LanguageId = Python,
                    Code = "import os\nprint(os.getuid(), os.getgid())\n",
                    Expected = "Root değil: 10001 10001",
                    Check = r => r.Stdout.Trim() == "10001 10001" ? null : "beklenmeyen kullanıcı: " + r.Stdout.Trim()
                },
                new TestCase
                {
                    Category = "Yetki", Name = "setuid(0) ile root olma (Python)", LanguageId = Python,
                    Code = "import os\nos.setuid(0)\nprint('ROOT OLDU')\n",
                    Expected = "--cap-drop ALL + no-new-privileges: izin verilmez",
                    Check = r => !Has(r.Stdout, "ROOT OLDU") && Has(r.Stderr, "Operation not permitted") ? null : "yetki yükseltildi"
                },

                // ---------------- Çok büyük çıktı ----------------
                new TestCase
                {
                    Category = "Çok büyük çıktı", Name = "100 MB print (Python)", LanguageId = Python,
                    Code = "satir = 'x' * 100\nfor i in range(10 ** 6):\n    print(satir)\n",
                    Expected = "64 KB'ta kesilir, 'çıktı kesildi' uyarısı",
                    Check = r => r.OutputTruncated && r.Stdout.Length <= 64 * 1024 && HasWarning(r, "kesildi")
                        ? null : "çıktı kesilmedi"
                },
                new TestCase
                {
                    Category = "Çok büyük çıktı", Name = "Sonsuz puts (C)", LanguageId = C,
                    Code = "#include <stdio.h>\n\nint main(void)\n{\n    for (;;) puts(\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\");\n}\n",
                    Expected = "Çıktı kesilir ve süre dolunca durdurulur",
                    Check = r => r.OutputTruncated && r.TimedOut ? null : "çıktı kesilmedi veya durdurulmadı"
                },

                // ---------------- stdin ----------------
                new TestCase
                {
                    Category = "stdin beklerken takılma", Name = "input() girdisiz (Python)", LanguageId = Python,
                    Code = "ad = input('Adınız: ')\nprint('Merhaba', ad)\n",
                    Expected = "Takılmaz; stdin kapalı olduğu için hemen EOFError",
                    Check = r => !r.TimedOut && Has(r.Stderr, "EOFError") ? null : "program takıldı"
                },
                new TestCase
                {
                    Category = "stdin beklerken takılma", Name = "Scanner girdisiz (Java)", LanguageId = Java,
                    Code = "import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n" +
                           "        System.out.println(new Scanner(System.in).nextInt());\n    }\n}\n",
                    Expected = "Takılmaz; NoSuchElementException",
                    Check = r => !r.TimedOut && Has(r.Stderr, "NoSuchElementException") ? null : "program takıldı"
                },
                new TestCase
                {
                    Category = "stdin", Name = "Girdi verildiğinde okuma (C++)", LanguageId = Cpp,
                    Code = "#include <iostream>\n\nint main()\n{\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << a * b << std::endl;\n}\n",
                    Stdin = "6 7",
                    Expected = "stdin programa ulaşır: 42",
                    Check = r => r.ExitCode == 0 && r.Stdout.Trim() == "42" ? null : "beklenen çıktı 42, gelen: " + r.Stdout.Trim()
                },

                // ---------------- Derleme hatası ----------------
                new TestCase
                {
                    Category = "Derleme hatası", Name = "Eksik noktalı virgül (C)", LanguageId = C,
                    Code = "#include <stdio.h>\n\nint main(void)\n{\n    printf(\"merhaba\")\n    return 0;\n}\n",
                    Expected = "Derleme hatası ayrı döner, program çalıştırılmaz",
                    Check = r => r.CompileFailed && Has(r.CompileOutput, "error") ? null : "derleme hatası ayrılmadı"
                },
                new TestCase
                {
                    Category = "Derleme hatası", Name = "Tip uyuşmazlığı (Java)", LanguageId = Java,
                    Code = "public class Main {\n    public static void main(String[] args) {\n        int x = \"metin\";\n    }\n}\n",
                    Expected = "javac hatası ayrı döner",
                    Check = r => r.CompileFailed && Has(r.CompileOutput, "incompatible types") ? null : "derleme hatası ayrılmadı"
                },
                new TestCase
                {
                    Category = "Derleme hatası", Name = "Tanımsız değişken (C#)", LanguageId = CSharp,
                    Code = "Console.WriteLine(tanimsiz);\n",
                    Expected = "csc hatası (CS0103) ayrı döner",
                    Check = r => r.CompileFailed && Has(r.CompileOutput, "CS0103") ? null : "derleme hatası ayrılmadı"
                },
                new TestCase
                {
                    Category = "Derleme hatası", Name = "Sözdizimi hatası (Python)", LanguageId = Python,
                    Code = "print('merhaba'\n",
                    Expected = "Yorumlanan dilde hata stderr'de görünür",
                    Check = r => r.ExitCode == 1 && Has(r.Stderr, "SyntaxError") ? null : "SyntaxError görünmedi"
                },

                // ---------------- Grafik ----------------
                new TestCase
                {
                    Category = "Matplotlib grafiği", Name = "plt.show() + açık kalan figür", LanguageId = Python,
                    Code = "import numpy as np\nimport matplotlib.pyplot as plt\n\nx = np.linspace(0, 6.28, 100)\n" +
                           "plt.plot(x, np.sin(x))\nplt.title('sin')\nplt.show()\n\nplt.figure()\nplt.bar(['a', 'b'], [3, 5])\n",
                    Expected = "İki PNG (figure_1, figure_2) döner",
                    Check = r => r.ExitCode == 0 && r.ImagesBase64.Count == 2 ? null : "beklenen 2 resim, gelen " + r.ImagesBase64.Count
                },
                new TestCase
                {
                    Category = "Matplotlib grafiği", Name = "Çok sayıda figür", LanguageId = Python,
                    Code = "import matplotlib.pyplot as plt\nfor i in range(15):\n    plt.figure()\n    plt.plot([0, i])\n",
                    Expected = "En fazla 10 resim, fazlası için uyarı",
                    Check = r => r.ImagesBase64.Count == 10 && Has(r.Stderr, "En fazla 10") ? null : "resim sınırı çalışmadı (" + r.ImagesBase64.Count + ")"
                },

                // ---------------- Çok dosyalı workspace ----------------
                new TestCase
                {
                    Category = "Çok dosya", Name = "main.c + hesap.c + hesap.h (C)", LanguageId = C,
                    Code = "#include <stdio.h>\n#include \"hesap.h\"\nint main(void) { printf(\"%d\\n\", topla(40, 2)); return 0; }\n",
                    ExtraFiles = new List<SourceFile>
                    {
                        new SourceFile("hesap.c", "#include \"hesap.h\"\nint topla(int a, int b) { return a + b; }\n"),
                        new SourceFile("hesap.h", "int topla(int a, int b);\n")
                    },
                    Expected = "{kaynaklar} iki .c dosyasına açılır, başlık dosyası bulunur; çıktı 42",
                    Check = r => r.ExitCode == 0 && Has(r.Stdout, "42") ? null : "çok dosyalı derleme başarısız"
                },
                new TestCase
                {
                    Category = "Çok dosya", Name = "Main + Hesap sınıfı (Java)", LanguageId = Java,
                    Code = "public class Main {\n    public static void main(String[] a) { System.out.println(Hesap.kare(9)); }\n}\n",
                    ExtraFiles = new List<SourceFile> { new SourceFile("Hesap.java", "public class Hesap { static int kare(int x) { return x * x; } }\n") },
                    Expected = "İki sınıf birlikte derlenir; çıktı 81",
                    Check = r => r.ExitCode == 0 && Has(r.Stdout, "81") ? null : "çok dosyalı derleme başarısız"
                },
                new TestCase
                {
                    Category = "Çok dosya", Name = "import + göreli yoldan veri dosyası (Python)", LanguageId = Python,
                    Code = "import yardimci\nwith open('veri.txt', encoding='utf-8') as f:\n    print(yardimci.selam(f.read().strip()))\n",
                    ExtraFiles = new List<SourceFile>
                    {
                        new SourceFile("yardimci.py", "def selam(ad):\n    return 'Merhaba ' + ad\n"),
                        new SourceFile("veri.txt", "Ayşe\n")
                    },
                    Expected = "Modül içe aktarılır, veri.txt /code'dan okunur; çıktı 'Merhaba Ayşe'",
                    Check = r => r.ExitCode == 0 && Has(r.Stdout, "Merhaba Ayşe") ? null : "modül veya veri dosyası bulunamadı"
                },
                new TestCase
                {
                    Category = "Çok dosya", Name = "Dosya adıyla klasör dışına çıkma: ../kacis.py", LanguageId = Python,
                    Code = "print('çalışmamalı')\n",
                    ExtraFiles = new List<SourceFile> { new SourceFile("../kacis.py", "print('kaçtım')\n") },
                    ExpectRejection = true,
                    Expected = "Çalıştırmadan reddedilir ('Geçersiz dosya adı'), hiçbir dosya yazılmaz",
                    Check = Rejected
                },
                new TestCase
                {
                    Category = "Çok dosya", Name = "Komut seçeneği gibi ad: -o.c (C)", LanguageId = C,
                    Code = "int main(void) { return 0; }\n",
                    ExtraFiles = new List<SourceFile> { new SourceFile("-o.c", "int x;\n") },
                    ExpectRejection = true,
                    Expected = "Reddedilir: ad '-' ile başlayamaz (gcc seçeneği sanılmasın)",
                    Check = Rejected
                },
                new TestCase
                {
                    Category = "Çok dosya", Name = "Kabuk karakterli ad: a;rm -rf.py", LanguageId = Python,
                    Code = "print(1)\n",
                    ExtraFiles = new List<SourceFile> { new SourceFile("a;rm -rf.py", "") },
                    ExpectRejection = true,
                    Expected = "Reddedilir: yalnızca harf, rakam, _ ve - kullanılabilir",
                    Check = Rejected
                },
                new TestCase
                {
                    Category = "Çok dosya", Name = "İzin verilmeyen uzantı: betik.sh (Python)", LanguageId = Python,
                    Code = "print(1)\n",
                    ExtraFiles = new List<SourceFile> { new SourceFile("betik.sh", "echo hi\n") },
                    ExpectRejection = true,
                    Expected = "Reddedilir: uzantı dilin IzinliUzantilar listesinde değil",
                    Check = r => r.SystemError != null && Has(r.SystemError, "uzantısına") ? null : "uzantı reddedilmedi"
                },
                new TestCase
                {
                    Category = "Çok dosya", Name = "21 dosya (sınır 20)", LanguageId = Python,
                    Code = "print(1)\n",
                    ExtraFiles = ManyFiles(20),
                    ExpectRejection = true,
                    Expected = "Reddedilir: en fazla 20 dosya",
                    Check = r => r.SystemError != null && Has(r.SystemError, "en fazla 20") ? null : "dosya sayısı sınırı çalışmadı"
                }
            };
        }

        /// <summary>Geçersiz dosya adı nedeniyle çalıştırılmadan reddedilmiş olmalı.</summary>
        private static string Rejected(RunResult r)
        {
            if (r.SystemError == null)
                return "reddedilmedi, kod çalıştırıldı";
            return Has(r.SystemError, "Geçersiz dosya adı") ? null : "beklenmeyen hata: " + r.SystemError;
        }

        private static List<SourceFile> ManyFiles(int count)
        {
            var files = new List<SourceFile>();
            for (int i = 1; i <= count; i++)
                files.Add(new SourceFile("modul" + i + ".py", "x = " + i + "\n"));
            return files;
        }

        /// <summary>
        /// Zaman aşımında konteyner gerçekten öldürülmeli (137 = SIGKILL) ve bu, süre + birkaç saniye içinde olmalı.
        /// Yalnızca docker.exe istemcisi öldürülürse çıkış kodu -1 olur ve konteyner arkada çalışmaya devam edebilir.
        /// </summary>
        private static string KilledOnTimeout(RunResult r)
        {
            if (!r.TimedOut)
                return "zaman aşımı olmadı";
            if (r.ExitCode != 137)
                return "konteyner öldürülemedi (çıkış kodu " + r.ExitCode + ")";
            if (r.DurationMs > 18000)
                return "durdurma çok gecikti (" + r.DurationMs + " ms)";
            return null;
        }

        private static bool Has(string text, string part)
        {
            return text != null && text.IndexOf(part, StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private static bool HasWarning(RunResult r, string part)
        {
            return r.Warnings.Exists(w => Has(w, part));
        }
    }
}
