using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using OnlineCompiler.Core;

namespace OnlineCompiler.SecurityTests
{
    /// <summary>
    /// Güvenlik ve uç durum testleri.
    ///
    /// Kullanım:
    ///   OnlineCompiler.SecurityTests.exe [--db "bağlantı dizesi"] [--docker "docker.exe yolu"] [--report "rapor.md"]
    ///
    /// Dil bilgileri (imaj, komutlar) web uygulamasıyla aynı şekilde veritabanındaki Languages tablosundan okunur;
    /// kodlar web uygulamasının kullandığı CodeRunner sınıfıyla, aynı sınırlar altında çalıştırılır.
    /// Sonuçlar ekrana ve Markdown raporuna yazılır. Başarısız test varsa çıkış kodu 1'dir.
    /// </summary>
    internal static class Program
    {
        private const string DefaultConnectionString =
            "Data Source=(LocalDB)\\MSSQLLocalDB;Initial Catalog=OnlineCompilerDb;Integrated Security=True";

        private const string StatusPassed = "BAŞARILI";
        private const string StatusFailed = "BAŞARISIZ";
        private const string StatusBlocked = "ANTİVİRÜS ENGELLEDİ";

        private static int Main(string[] args)
        {
            Console.OutputEncoding = new UTF8Encoding(false);

            string connectionString = GetArg(args, "--db") ?? DefaultConnectionString;
            string dockerPath = GetArg(args, "--docker") ?? "docker";
            string reportPath = GetArg(args, "--report") ?? Path.Combine(FindRepositoryRoot(), "tests", "SECURITY_REPORT.md");
            bool onlyInteractive = Array.IndexOf(args, "--only-terminal") >= 0;   // yalnızca terminal testlerini çalıştır

            var settings = new CodeRunnerSettings { DockerPath = dockerPath };
            var runner = new CodeRunner(settings);

            string dockerError = runner.CheckDocker();
            if (dockerError != null)
            {
                WriteColored("Docker kullanılamıyor: " + dockerError, ConsoleColor.Red);
                return 2;
            }

            Dictionary<int, LanguageInfo> languages;
            try
            {
                languages = LoadLanguages(connectionString);
            }
            catch (SqlException ex)
            {
                WriteColored("Veritabanına bağlanılamadı: " + ex.Message, ConsoleColor.Red);
                return 2;
            }

            // --only-examples: Ornekler tablosundaki tüm örnekleri kendi örnek girdileriyle çalıştırır
            if (Array.IndexOf(args, "--only-examples") >= 0)
                return RunExamples(runner, connectionString, languages);

            Console.WriteLine("Online Compiler - güvenlik ve uç durum testleri");
            Console.WriteLine("Docker: " + DockerVersion(dockerPath) + "\n");

            var outcomes = new List<TestOutcome>();
            List<TestCase> tests = onlyInteractive ? new List<TestCase>() : TestCases.All();
            for (int i = 0; i < tests.Count; i++)
            {
                TestCase test = tests[i];
                LanguageInfo language;
                if (!languages.TryGetValue(test.LanguageId, out language))
                {
                    outcomes.Add(Report(i + 1, new TestOutcome
                    {
                        Test = test, LanguageName = "Id " + test.LanguageId, Status = StatusFailed,
                        Detail = "Dil veritabanında yok", Observed = "-"
                    }));
                    continue;
                }

                var stopwatch = Stopwatch.StartNew();
                RunResult result;
                if (test.ExtraFiles == null)
                {
                    result = runner.Run(language, test.Code, test.Stdin);
                }
                else
                {
                    var files = new List<SourceFile> { new SourceFile(language.FileName, test.Code) };
                    files.AddRange(test.ExtraFiles);
                    result = runner.Run(language, files, test.Stdin);
                }
                stopwatch.Stop();
                outcomes.Add(Report(i + 1, Evaluate(test, language, result, stopwatch.ElapsedMilliseconds)));
            }

            foreach (TestOutcome interactive in InteractiveTests.RunAll(dockerPath, languages))
                outcomes.Add(Report(outcomes.Count + 1, interactive));

            outcomes.Add(Report(outcomes.Count + 1, RunOrphanContainerTest(dockerPath, languages[TestCases.Python])));
            outcomes.Add(Report(outcomes.Count + 1, RunConcurrencyTest(dockerPath, languages[TestCases.Python])));
            outcomes.Add(Report(outcomes.Count + 1, RunHealthCheck(runner, dockerPath, languages[TestCases.Python], settings)));

            int passed = outcomes.Count(o => o.Status == StatusPassed);
            int failed = outcomes.Count(o => o.Status == StatusFailed);
            int blocked = outcomes.Count(o => o.Status == StatusBlocked);

            Console.WriteLine();
            WriteColored(string.Format("Toplam {0} test: {1} başarılı, {2} başarısız, {3} antivirüs tarafından engellendi.",
                outcomes.Count, passed, failed, blocked), failed == 0 ? ConsoleColor.Green : ConsoleColor.Red);

            WriteMarkdownReport(reportPath, outcomes, settings, DockerVersion(dockerPath));
            Console.WriteLine("Rapor: " + reportPath);
            return failed == 0 ? 0 : 1;
        }

        // ------------------------------------------------------------------
        // Değerlendirme
        // ------------------------------------------------------------------

        private static TestOutcome Evaluate(TestCase test, LanguageInfo language, RunResult result, long elapsedMs)
        {
            var outcome = new TestOutcome
            {
                Test = test,
                LanguageName = language.Name,
                ElapsedMs = elapsedMs,
                Observed = Summarize(result)
            };

            if (result.SystemError != null && !test.ExpectRejection)
            {
                outcome.Status = StatusFailed;
                outcome.Detail = "Sistem hatası: " + result.SystemError;
            }
            else if (result.Warnings.Exists(w => w.IndexOf("antivirüs", StringComparison.OrdinalIgnoreCase) >= 0))
            {
                // Sunucudaki antivirüs dosyayı konteyner okuyamadan engelledi: kod hiç çalışmadı.
                // Kontrollü bir sonuçtur ama sınırın kendisi bu çalıştırmada sınanamamıştır.
                outcome.Status = StatusBlocked;
                outcome.Detail = "Kod dosyası antivirüs tarafından engellendi; kod çalıştırılamadı";
            }
            else
            {
                string failure = test.Check(result);
                outcome.Status = failure == null ? StatusPassed : StatusFailed;
                outcome.Detail = failure;
            }
            return outcome;
        }

        /// <summary>
        /// Regresyon testi: zaman sınırı konteyner daha oluşmadan dolarsa "docker kill" konteyneri bulamaz.
        /// Eskiden istemci öldürüldükten sonra konteyner yine de başlıyor ve sonsuza kadar çalışıyordu.
        /// Süre 1 saniyeye indirilerek bu durum zorlanır; birkaç saniye içinde hiç konteyner kalmamalı.
        /// </summary>
        private static TestOutcome RunOrphanContainerTest(string dockerPath, LanguageInfo python)
        {
            var runner = new CodeRunner(new CodeRunnerSettings { DockerPath = dockerPath, RunTimeoutSeconds = 1 });
            var stopwatch = Stopwatch.StartNew();
            RunResult result = runner.Run(python, "while True:\n    pass\n", null);

            // Konteyner içindeki "timeout" güvencesi en geç süre + 5 sn sonra devreye girer
            int remaining = CountContainers(dockerPath, true);
            while (remaining > 0 && stopwatch.ElapsedMilliseconds < 20000)
            {
                Thread.Sleep(500);
                remaining = CountContainers(dockerPath, true);
            }
            stopwatch.Stop();

            string failure = null;
            if (result.SystemError != null)
                failure = "sistem hatası: " + result.SystemError;
            else if (!result.TimedOut)
                failure = "zaman aşımı olmadı";
            else if (remaining > 0)
                failure = remaining + " konteyner 20 sn sonra hâlâ duruyor (kaçak konteyner)";

            return new TestOutcome
            {
                Test = new TestCase
                {
                    Category = "Sonsuz döngü",
                    Name = "Konteyner oluşmadan süre dolması (sınır 1 sn)",
                    Expected = "Kaçak konteyner kalmaz (docker rm -f + konteyner içi timeout)"
                },
                LanguageName = python.Name,
                ElapsedMs = stopwatch.ElapsedMilliseconds,
                Status = failure == null ? StatusPassed : StatusFailed,
                Detail = failure,
                Observed = "çıkış=" + (result.ExitCode.HasValue ? result.ExitCode.Value.ToString() : "-") +
                           ", kalan konteyner=" + remaining
            };
        }

        /// <summary>
        /// Aynı anda en fazla N konteyner çalışmalı (SemaphoreSlim). 6 istek aynı anda gönderilir;
        /// bu sırada "docker ps" ile çalışan konteyner sayısı örneklenir.
        /// </summary>
        private static TestOutcome RunConcurrencyTest(string dockerPath, LanguageInfo python)
        {
            const int requests = 6;
            const int limit = 3;
            var runner = new CodeRunner(new CodeRunnerSettings { DockerPath = dockerPath, MaxConcurrentRuns = limit, QueueWaitSeconds = 60 });

            int maxRunning = 0;
            var stop = new CancellationTokenSource();
            Task sampler = Task.Run(() =>
            {
                while (!stop.IsCancellationRequested)
                {
                    maxRunning = Math.Max(maxRunning, CountContainers(dockerPath, false));
                    Thread.Sleep(250);
                }
            });

            var stopwatch = Stopwatch.StartNew();
            Task<RunResult>[] tasks = Enumerable.Range(0, requests)
                .Select(i => Task.Run(() => runner.Run(python, "import time\ntime.sleep(2)\nprint('ok')\n", null)))
                .ToArray();
            Task.WaitAll(tasks);
            stopwatch.Stop();
            stop.Cancel();
            sampler.Wait();

            int succeeded = tasks.Count(t => t.Result.ExitCode == 0 && t.Result.Stdout.Trim() == "ok");
            var test = new TestCase
            {
                Category = "Eşzamanlılık",
                Name = requests + " istek aynı anda (sınır " + limit + ")",
                Expected = "Hepsi biter; aynı anda en fazla " + limit + " konteyner çalışır"
            };
            string failure = null;
            if (succeeded != requests)
                failure = succeeded + "/" + requests + " istek başarılı";
            else if (maxRunning > limit)
                failure = "aynı anda " + maxRunning + " konteyner görüldü";

            return new TestOutcome
            {
                Test = test,
                LanguageName = python.Name,
                ElapsedMs = stopwatch.ElapsedMilliseconds,
                Status = failure == null ? StatusPassed : StatusFailed,
                Detail = failure,
                Observed = succeeded + "/" + requests + " başarılı, aynı anda en fazla " + maxRunning + " konteyner"
            };
        }

        /// <summary>Tüm testlerden sonra: geride konteyner/klasör kalmamalı ve sistem hâlâ kod çalıştırabilmeli.</summary>
        private static TestOutcome RunHealthCheck(CodeRunner runner, string dockerPath, LanguageInfo python, CodeRunnerSettings settings)
        {
            var stopwatch = Stopwatch.StartNew();
            RunResult hello = runner.Run(python, "print('sistem ayakta')\n", null);
            stopwatch.Stop();

            int leftoverContainers = CountContainers(dockerPath, true);
            string workRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OnlineCompiler", "work");
            int leftoverDirs = DeleteLeftoverDirectories(workRoot);

            var problems = new List<string>();
            if (hello.ExitCode != 0 || hello.Stdout.Trim() != "sistem ayakta")
                problems.Add("hello world çalışmadı: " + (hello.SystemError ?? hello.Stderr));
            if (leftoverContainers > 0)
                problems.Add(leftoverContainers + " konteyner geride kaldı");
            if (leftoverDirs > 0)
                problems.Add(leftoverDirs + " geçici klasör geride kaldı");

            return new TestOutcome
            {
                Test = new TestCase
                {
                    Category = "Sistem sağlığı",
                    Name = "Testlerden sonra temizlik ve çalışma",
                    Expected = "Konteyner ve geçici klasör kalmaz, yeni kod çalışır"
                },
                LanguageName = python.Name,
                ElapsedMs = stopwatch.ElapsedMilliseconds,
                Status = problems.Count == 0 ? StatusPassed : StatusFailed,
                Detail = problems.Count == 0 ? null : string.Join("; ", problems),
                Observed = string.Format("hello world çıkış={0}, kalan konteyner={1}, kalan klasör={2}",
                    hello.ExitCode, leftoverContainers, leftoverDirs)
            };
        }

        /// <summary>
        /// Geride kalan geçici klasörleri silmeyi dener. Antivirüs bir dosyayı taradığı için klasör bir süre
        /// kilitli kalabilir; 90 saniyeye kadar tekrar denenir. Silinemeyen klasör sayısını döndürür.
        /// (Çalışan bir konteynere bağlı klasör hiç silinemez; bu da kaçak konteyneri ortaya çıkarır.)
        /// </summary>
        private static int DeleteLeftoverDirectories(string workRoot)
        {
            // Kök klasör bu sırada başka biri tarafından silinebilir (ör. antivirüs fork bombası dosyasını temizlerken
            // klasörü komple kaldırdı). Klasör yoksa geride kalan da yoktur.
            try
            {
                if (!Directory.Exists(workRoot))
                    return 0;
                for (int attempt = 0; attempt < 18; attempt++)
                {
                    foreach (string dir in Directory.GetDirectories(workRoot))
                    {
                        try { Directory.Delete(dir, true); }
                        catch (IOException) { }
                        catch (UnauthorizedAccessException) { }
                    }
                    if (Directory.GetDirectories(workRoot).Length == 0)
                        return 0;
                    Thread.Sleep(5000);
                }
                return Directory.GetDirectories(workRoot).Length;
            }
            catch (DirectoryNotFoundException)
            {
                return 0;
            }
        }

        // ------------------------------------------------------------------
        // Yardımcılar
        // ------------------------------------------------------------------

        /// <summary>
        /// Hazır örneklerin hepsinin derlenip hatasız çalıştığını kontrol eder (çıkış kodu 0, zaman aşımı yok).
        /// Girdi bekleyen örneklere Ornekler.Stdin'deki örnek girdi verilir.
        /// </summary>
        private static int RunExamples(CodeRunner runner, string connectionString, Dictionary<int, LanguageInfo> languages)
        {
            var examples = new List<Tuple<int, string, string, string>>();
            using (var connection = new SqlConnection(connectionString))
            using (var command = new SqlCommand(
                "SELECT LanguageId, Baslik, Kod, Stdin FROM dbo.Ornekler ORDER BY LanguageId, SiraNo", connection))
            {
                connection.Open();
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    while (reader.Read())
                        examples.Add(Tuple.Create(reader.GetInt32(0), reader.GetString(1), reader.GetString(2),
                                                  reader.IsDBNull(3) ? null : reader.GetString(3)));
                }
            }

            Console.WriteLine("Online Compiler - örnek programların kontrolü (" + examples.Count + " örnek)\n");
            int failed = 0;
            foreach (var example in examples)
            {
                LanguageInfo language;
                if (!languages.TryGetValue(example.Item1, out language))
                    continue;
                RunResult r = runner.Run(language, example.Item3, example.Item4);
                bool ok = r.SystemError == null && !r.CompileFailed && !r.TimedOut && r.ExitCode == 0;
                if (!ok) failed++;
                string detail = r.SystemError ?? (r.CompileFailed ? "derleme hatası: " + r.CompileOutput
                                                                 : "çıkış=" + r.ExitCode + (r.TimedOut ? ", zaman aşımı" : ""));
                string firstLine = (r.Stdout ?? "").Trim().Split('\n')[0];
                WriteColored(string.Format("[{0}] {1} / {2} - {3} ms{4}{5}", ok ? "TAMAM" : "HATA", language.Name, example.Item2,
                    r.DurationMs + r.CompileDurationMs, r.ImagesBase64.Count > 0 ? ", " + r.ImagesBase64.Count + " grafik" : "",
                    ok ? "  →  " + firstLine : "\n      " + detail + "\n      " + (r.Stderr ?? "").Trim()),
                    ok ? ConsoleColor.Green : ConsoleColor.Red);
            }
            Console.WriteLine();
            WriteColored(failed == 0 ? "Tüm örnekler çalıştı." : failed + " örnek hatalı.", failed == 0 ? ConsoleColor.Green : ConsoleColor.Red);
            return failed == 0 ? 0 : 1;
        }

        private static Dictionary<int, LanguageInfo> LoadLanguages(string connectionString)
        {
            var languages = new Dictionary<int, LanguageInfo>();
            using (var connection = new SqlConnection(connectionString))
            using (var command = new SqlCommand(
                "SELECT Id, Ad, DockerImage, DosyaAdi, DerleKomutu, CalistirKomutu, IzinliUzantilar FROM dbo.Languages WHERE Aktif = 1", connection))
            {
                connection.Open();
                using (SqlDataReader reader = command.ExecuteReader())
                {
                    while (reader.Read())
                    {
                        var language = new LanguageInfo
                        {
                            Id = reader.GetInt32(0),
                            Name = reader.GetString(1),
                            DockerImage = reader.GetString(2),
                            FileName = reader.GetString(3),
                            CompileCommand = reader.IsDBNull(4) ? null : reader.GetString(4),
                            RunCommand = reader.GetString(5),
                            AllowedExtensions = reader.IsDBNull(6) ? null : reader.GetString(6)
                        };
                        languages[language.Id] = language;
                    }
                }
            }
            return languages;
        }

        /// <summary>Sonucun kısa özeti: çıkış kodu, bayraklar ve stderr'in son satırı.</summary>
        private static string Summarize(RunResult r)
        {
            if (r.SystemError != null)
                return "sistem hatası";

            var parts = new List<string>();
            if (r.CompileFailed)
                parts.Add("derleme hatası");
            parts.Add("çıkış=" + (r.ExitCode.HasValue ? r.ExitCode.Value.ToString() : "-"));
            if (r.TimedOut) parts.Add("zaman aşımı");
            if (r.MemoryLimitExceeded) parts.Add("bellek sınırı");
            if (r.OutputTruncated) parts.Add("çıktı kesildi (" + (r.Stdout.Length / 1024) + " KB)");
            if (r.ImagesBase64.Count > 0) parts.Add(r.ImagesBase64.Count + " resim");

            string message = LastLine(r.CompileFailed ? r.CompileOutput : r.Stderr);
            if (message.Length == 0 && !r.OutputTruncated)
                message = LastLine(r.Stdout);
            if (message.Length > 0)
                parts.Add("\"" + (message.Length > 90 ? message.Substring(0, 90) + "…" : message) + "\"");
            return string.Join(", ", parts);
        }

        private static string LastLine(string text)
        {
            if (string.IsNullOrEmpty(text))
                return "";
            string[] lines = text.Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();
            // Python ipucu satırı yerine asıl hata satırını göster
            string last = lines.LastOrDefault(l => !l.StartsWith("[ipucu]")) ?? "";
            return last;
        }

        private static int CountContainers(string dockerPath, bool includeStopped)
        {
            string output = RunCommand(dockerPath, (includeStopped ? "ps -a" : "ps") + " --filter name=oc_ --format {{.ID}}");
            return output.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries).Length;
        }

        private static string DockerVersion(string dockerPath)
        {
            return RunCommand(dockerPath, "version --format \"{{.Server.Version}} ({{.Server.Os}}/{{.Server.Arch}})\"").Trim();
        }

        private static string RunCommand(string fileName, string arguments)
        {
            var startInfo = new ProcessStartInfo(fileName, arguments)
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };
            using (Process process = Process.Start(startInfo))
            {
                Task<string> error = process.StandardError.ReadToEndAsync();
                string output = process.StandardOutput.ReadToEnd();
                process.WaitForExit(15000);
                error.Wait(1000);
                return output;
            }
        }

        private static TestOutcome Report(int number, TestOutcome outcome)
        {
            ConsoleColor color = outcome.Status == StatusPassed ? ConsoleColor.Green
                : outcome.Status == StatusBlocked ? ConsoleColor.Yellow : ConsoleColor.Red;
            WriteColored(string.Format("{0,2}. [{1}] {2} / {3} ({4}) - {5} ms", number, outcome.Status,
                outcome.Test.Category, outcome.Test.Name, outcome.LanguageName, outcome.ElapsedMs), color);
            Console.WriteLine("      gözlenen: " + outcome.Observed);
            if (outcome.Detail != null)
                Console.WriteLine("      not: " + outcome.Detail);
            return outcome;
        }

        private static void WriteMarkdownReport(string path, List<TestOutcome> outcomes, CodeRunnerSettings settings, string dockerVersion)
        {
            var md = new StringBuilder();
            md.AppendLine("# Güvenlik ve Uç Durum Test Raporu");
            md.AppendLine();
            md.AppendLine("Bu dosya `tests/OnlineCompiler.SecurityTests` programı tarafından otomatik üretilir.");
            md.AppendLine();
            md.AppendLine("- **Tarih:** " + DateTime.Now.ToString("dd.MM.yyyy HH:mm"));
            md.AppendLine("- **Docker:** " + dockerVersion);
            md.AppendLine("- **Sınırlar:** bellek " + settings.RunMemory + " (derleme " + settings.CompileMemory + "), CPU " +
                          settings.Cpus + ", en fazla " + settings.PidsLimit + " süreç, zaman aşımı " + settings.RunTimeoutSeconds +
                          " sn (derleme " + settings.CompileTimeoutSeconds + " sn), çıktı " + (settings.MaxOutputBytes / 1024) +
                          " KB, dosya boyutu " + (settings.MaxFileSizeBytes / 1024 / 1024) + " MB, ağ yok, salt okunur kök, root değil");
            md.AppendLine(string.Format("- **Sonuç:** {0} test, {1} başarılı, {2} başarısız, {3} antivirüs tarafından engellendi",
                outcomes.Count, outcomes.Count(o => o.Status == StatusPassed), outcomes.Count(o => o.Status == StatusFailed),
                outcomes.Count(o => o.Status == StatusBlocked)));
            md.AppendLine();
            md.AppendLine("| # | Kategori | Test | Dil | Beklenen | Gözlenen | Süre (ms) | Sonuç |");
            md.AppendLine("|---|---|---|---|---|---|---:|---|");
            for (int i = 0; i < outcomes.Count; i++)
            {
                TestOutcome o = outcomes[i];
                string status = o.Status == StatusPassed ? "✅ " + o.Status : o.Status == StatusBlocked ? "⚠️ " + o.Status : "❌ " + o.Status;
                string observed = o.Observed + (o.Detail != null ? " — " + o.Detail : "");
                md.AppendLine(string.Format("| {0} | {1} | {2} | {3} | {4} | {5} | {6} | {7} |", i + 1, Cell(o.Test.Category),
                    Cell(o.Test.Name), Cell(o.LanguageName), Cell(o.Test.Expected), Cell(observed), o.ElapsedMs, status));
            }
            md.AppendLine();
            md.AppendLine("**Not:** \"Antivirüs engelledi\" sonucu, sunucudaki antivirüs yazılımının (ör. Bitdefender) kod dosyasını " +
                          "konteyner okuyamadan engellediği anlamına gelir. Kod hiç çalışmamıştır; sistem kontrollü bir hata " +
                          "mesajıyla devam eder. İlgili sınırı sınamak için iş klasörü antivirüs taramasından hariç tutulabilir.");

            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(path, md.ToString(), new UTF8Encoding(false));
        }

        private static string Cell(string text)
        {
            return (text ?? "").Replace("|", "\\|").Replace("\r", "").Replace("\n", " ");
        }

        private static string GetArg(string[] args, string name)
        {
            int index = Array.IndexOf(args, name);
            return index >= 0 && index + 1 < args.Length ? args[index + 1] : null;
        }

        /// <summary>Raporun repo içindeki tests klasörüne yazılması için çözüm klasörünü bulur.</summary>
        private static string FindRepositoryRoot()
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            while (dir != null)
            {
                if (File.Exists(Path.Combine(dir, "OnlineCompiler.slnx")))
                    return dir;
                dir = Path.GetDirectoryName(dir.TrimEnd(Path.DirectorySeparatorChar));
            }
            return Directory.GetCurrentDirectory();
        }

        private static void WriteColored(string text, ConsoleColor color)
        {
            ConsoleColor previous = Console.ForegroundColor;
            Console.ForegroundColor = color;
            Console.WriteLine(text);
            Console.ForegroundColor = previous;
        }
    }
}
