using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace OnlineCompiler.Core
{
    /// <summary>
    /// Kullanıcı kodunu Docker konteynerinde çalıştırır.
    ///
    /// Her istek için:
    ///   1. Benzersiz bir geçici klasör oluşturulur: code\ (salt okunur), build\ (derleme çıktısı), out\ (grafikler).
    ///      Workspace'in tüm dosyaları code\ klasörüne yazılır (adlar WorkspaceRules ile doğrulanır).
    ///   2. Derleme gereken dillerde önce derleme konteyneri, sonra çalıştırma konteyneri başlatılır.
    ///   3. Konteyner sıkı sınırlarla (ağ yok, bellek/CPU/işlem sınırı, salt okunur kök) çalışır.
    ///   4. Süre dolarsa "docker kill" ile konteyner durdurulur.
    ///   5. Geçici klasör her durumda silinir.
    ///
    /// Bu sınıf web arayüzünden bağımsızdır; test projesinden de doğrudan kullanılabilir.
    /// Thread-safe'tir; web uygulamasında tek bir örnek paylaşılmalıdır.
    /// </summary>
    public class CodeRunner
    {
        private const string CodeMount = "/code";
        private const string BuildMount = "/build";
        private const string OutMount = "/out";

        // Languages tablosu güvenilir kaynak olsa da yine de kontrol ediyoruz (savunma derinliği).
        private static readonly Regex SafeFileName = new Regex(@"^[A-Za-z0-9_\-]+\.[A-Za-z0-9]+$");
        private static readonly Regex SafeImageName = new Regex(@"^[a-z0-9][a-z0-9._/:\-]*$");

        private static readonly byte[] PngSignature = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };

        private readonly CodeRunnerSettings _settings;
        private readonly SemaphoreSlim _slots;

        public CodeRunner(CodeRunnerSettings settings)
        {
            _settings = settings ?? new CodeRunnerSettings();
            _slots = new SemaphoreSlim(_settings.MaxConcurrentRuns, _settings.MaxConcurrentRuns);
            RemoveStdinPreamble();
        }

        /// <summary>
        /// .NET Framework, alt sürecin stdin'ini Console.InputEncoding ile açar ve kodlama UTF-8 ise
        /// borunun başına BOM (EF BB BF) yazar; kullanıcı programı ilk satırı "﻿3" gibi okur.
        /// Konsol kod sayfası UTF-8 ise kodlamayı BOM'suz UTF-8 yaparak bunu engelliyoruz.
        /// (IIS altında konsol olmadığından kodlama zaten BOM'suz ANSI olur.)
        /// </summary>
        private static void RemoveStdinPreamble()
        {
            try
            {
                if (Console.InputEncoding.GetPreamble().Length > 0)
                    Console.InputEncoding = new UTF8Encoding(false);
            }
            catch (IOException) { }
            catch (InvalidOperationException) { }
        }

        public CodeRunnerSettings Settings
        {
            get { return _settings; }
        }

        /// <summary>
        /// Kodu verilen dilde çalıştırır; stdin baştan verilir ve kapatılır (toplu çalıştırma, testlerde kullanılır).
        /// Hiçbir durumda istisna fırlatmaz; hatalar RunResult içinde döner.
        /// </summary>
        public RunResult Run(LanguageInfo language, string code, string stdin)
        {
            return Run(language, SingleFile(language, code), stdin);
        }

        /// <summary>Çok dosyalı workspace'i çalıştırır (toplu). Ana dosya language.FileName'dir.</summary>
        public RunResult Run(LanguageInfo language, IList<SourceFile> files, string stdin)
        {
            return Execute(language, files, stdin, null, _settings.RunTimeoutSeconds);
        }

        /// <summary>
        /// Kodu etkileşimli olarak çalıştırır: çıktı geldikçe <paramref name="io"/> üzerinden iletilir,
        /// kullanıcının yazdıkları io.SendInput ile programa gider. Program bitene kadar bekler.
        /// Süre sınırı <see cref="CodeRunnerSettings.InteractiveTimeoutSeconds"/>'tır.
        /// </summary>
        public RunResult RunInteractive(LanguageInfo language, string code, InteractiveIO io)
        {
            return RunInteractive(language, SingleFile(language, code), io);
        }

        /// <summary>Çok dosyalı workspace'i etkileşimli olarak çalıştırır.</summary>
        public RunResult RunInteractive(LanguageInfo language, IList<SourceFile> files, InteractiveIO io)
        {
            if (io == null)
                throw new ArgumentNullException("io");
            try
            {
                return Execute(language, files, null, io, _settings.InteractiveTimeoutSeconds);
            }
            finally
            {
                io.CloseInput();   // girdi gönderen iş parçacığı serbest kalsın
            }
        }

        /// <summary>Tek dosyalı eski kullanım: kod, dilin ana dosyası olarak yazılır.</summary>
        private static IList<SourceFile> SingleFile(LanguageInfo language, string code)
        {
            return new List<SourceFile> { new SourceFile(language == null ? null : language.FileName, code ?? "") };
        }

        private RunResult Execute(LanguageInfo language, IList<SourceFile> files, string stdin, InteractiveIO io, int timeoutSeconds)
        {
            if (language == null)
                return RunResult.FromSystemError("Dil seçilmedi.");
            if (!SafeFileName.IsMatch(language.FileName ?? "") || !SafeImageName.IsMatch(language.DockerImage ?? "")
                || string.IsNullOrWhiteSpace(language.RunCommand))
                return RunResult.FromSystemError("Dil kaydı geçersiz (dosya adı, imaj veya komut hatalı).");

            // Dosya adları kullanıcıdan gelir: yazmadan önce beyaz listeyle tekrar doğrula
            string filesError = WorkspaceRules.Validate(language, files);
            if (filesError != null)
                return RunResult.FromSystemError(filesError);
            List<string> sources = WorkspaceRules.SourcePaths(language, files, CodeMount);

            // Aynı anda en fazla N konteyner: boş yer yoksa bir süre bekle
            if (!_slots.Wait(0))
            {
                if (io != null)
                    io.RaiseStatus("Sırada bekleniyor…");
                if (!_slots.Wait(TimeSpan.FromSeconds(_settings.QueueWaitSeconds)))
                    return RunResult.FromSystemError("Sunucu şu anda çok meşgul. Lütfen birkaç saniye sonra tekrar deneyin.");
            }

            string workDir = null;
            try
            {
                workDir = CreateWorkDirectory();
                string codeDir = Path.Combine(workDir, "code");
                string outDir = Path.Combine(workDir, "out");
                string buildDir = language.NeedsCompile ? Path.Combine(workDir, "build") : null;

                Directory.CreateDirectory(codeDir);
                Directory.CreateDirectory(outDir);
                if (buildDir != null)
                    Directory.CreateDirectory(buildDir);

                // Satır sonlarını Linux'a uygun hale getir, BOM'suz UTF-8 yaz.
                // Ad doğrulandığı için (klasör ayırıcısı, ".." yok) dosya her zaman codeDir içinde kalır.
                foreach (SourceFile file in files)
                {
                    string path = Path.GetFullPath(Path.Combine(codeDir, file.Name));
                    if (!string.Equals(Path.GetDirectoryName(path), Path.GetFullPath(codeDir), StringComparison.OrdinalIgnoreCase))
                        return RunResult.FromSystemError("Geçersiz dosya adı.");
                    File.WriteAllText(path, NormalizeNewLines(file.Content ?? ""), new UTF8Encoding(false));
                }

                var result = new RunResult();

                // 1) Derleme adımı (gerekirse). Derleme etkileşimli değildir.
                if (language.NeedsCompile)
                {
                    if (io != null)
                        io.RaiseStatus("Derleniyor…");
                    var compile = RunContainer(language, BuildCommand(language.CompileCommand, sources), true,
                        codeDir, buildDir, null, null, null, _settings.CompileTimeoutSeconds);
                    if (compile.SystemError != null)
                        return RunResult.FromSystemError(compile.SystemError);

                    // Uyarılar başarılı derlemede de gösterilsin diye çıktı her durumda saklanır
                    result.CompileOutput = (compile.Stdout + compile.Stderr).Trim();
                    result.CompileDurationMs = compile.DurationMs;
                    bool compileFailed = compile.TimedOut || compile.ExitCode != 0;
                    if (io != null)
                        io.RaiseCompileFinished(result.CompileOutput, compileFailed);

                    if (compileFailed)
                    {
                        result.CompileFailed = true;
                        result.ExitCode = compile.ExitCode;
                        if (compile.TimedOut)
                            result.Warnings.Add("Derleme " + _settings.CompileTimeoutSeconds + " saniyede bitmedi ve durduruldu.");
                        if (compile.Truncated)
                            result.Warnings.Add("Derleme çıktısı çok uzun olduğu için kesildi.");
                        return result;
                    }
                    if (io != null && io.StopRequested)
                    {
                        result.Stopped = true;
                        result.Warnings.Add("Program çalıştırılmadan durduruldu.");
                        return result;
                    }
                }

                // 2) Çalıştırma adımı
                if (io != null)
                    io.RaiseStatus("Çalışıyor");
                var run = RunContainer(language, BuildCommand(language.RunCommand, sources), false,
                    codeDir, buildDir, outDir, stdin, io, timeoutSeconds);
                if (run.SystemError != null)
                    return RunResult.FromSystemError(run.SystemError);

                result.Stdout = run.Stdout;
                result.Stderr = run.Stderr;
                result.ExitCode = run.ExitCode;
                result.DurationMs = run.DurationMs;
                result.TimedOut = run.TimedOut;
                result.Stopped = run.Stopped;
                result.OutputTruncated = run.Truncated;

                if (run.Stopped)
                    result.Warnings.Add("Program kullanıcı tarafından durduruldu.");
                else if (run.TimedOut)
                    result.Warnings.Add("Zaman aşımı: program " + timeoutSeconds + " saniye içinde bitmedi ve durduruldu.");
                else if (run.ExitCode == 137)
                {
                    // 137 = 128 + SIGKILL. Zaman aşımı yoksa en olası neden bellek sınırının aşılmasıdır.
                    result.MemoryLimitExceeded = true;
                    result.Warnings.Add("Program sonlandırıldı (kod 137). Büyük ihtimalle bellek sınırı (" + _settings.RunMemory + ") aşıldı.");
                }
                if (run.Truncated)
                    result.Warnings.Add("Çıktı " + (_settings.MaxOutputBytes / 1024) + " KB sınırını aştığı için kesildi.");
                if (run.Stderr.IndexOf("Permission denied: '" + CodeMount + "/", StringComparison.Ordinal) >= 0
                    || run.Stderr.IndexOf("can't open file '" + CodeMount + "/", StringComparison.Ordinal) >= 0)
                    result.Warnings.Add("Kod dosyası konteynerde okunamadı. Sunucudaki antivirüs yazılımı dosyayı " +
                                        "(örn. fork bombası gibi şüpheli bir kalıp nedeniyle) engellemiş olabilir.");

                ReadImages(outDir, result);
                return result;
            }
            catch (Exception ex)
            {
                return RunResult.FromSystemError("Beklenmeyen hata: " + ex.Message);
            }
            finally
            {
                DeleteDirectory(workDir);
                _slots.Release();
            }
        }

        /// <summary>
        /// Docker'ın kullanılabilir olup olmadığını kontrol eder.
        /// Sorun yoksa null, varsa kullanıcıya gösterilebilecek bir mesaj döndürür.
        /// </summary>
        public string CheckDocker()
        {
            var args = new List<string> { "version", "--format", "{{.Server.Version}}" };
            var outcome = RunDockerProcess(args, null, 15000, null);
            if (outcome.SystemError != null)
                return outcome.SystemError;
            if (outcome.ExitCode != 0)
                return DescribeDockerError(outcome.Stderr) ?? ("Docker'a bağlanılamadı: " + outcome.Stderr.Trim());
            return null;
        }

        // ------------------------------------------------------------------
        // Konteyner çalıştırma
        // ------------------------------------------------------------------

        private ProcessOutcome RunContainer(LanguageInfo language, List<string> command, bool isCompileStep,
            string codeDir, string buildDir, string outDir, string stdin, InteractiveIO io, int timeoutSeconds)
        {
            string containerName = "oc_" + Guid.NewGuid().ToString("N");
            string memory = isCompileStep ? _settings.CompileMemory : _settings.RunMemory;

            var args = new List<string>
            {
                "run", "--rm", "-i",
                "--name", containerName,
                "--pull", "never",              // imaj yoksa internetten indirmeye çalışma
                "--log-driver", "none",         // çıktıyı Docker'ın log dosyasına yazma
                "--network", "none",
                "--memory", memory,
                "--memory-swap", memory,        // swap yok
                "--cpus", _settings.Cpus,
                "--pids-limit", _settings.PidsLimit.ToString(),
                "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges",
                "--read-only",
                "--tmpfs", "/tmp:rw,size=64m",
                "--ulimit", "fsize=" + _settings.MaxFileSizeBytes,
                "--user", _settings.ContainerUser,
                "--workdir", CodeMount,         // "veri.txt" gibi göreli yollar workspace dosyalarını bulsun
                "-e", "HOME=/tmp",
                "--mount", BindMount(codeDir, CodeMount, true)
            };

            if (buildDir != null)
                args.AddRange(new[] { "--mount", BindMount(buildDir, BuildMount, !isCompileStep) });
            if (outDir != null)
                args.AddRange(new[] { "--mount", BindMount(outDir, OutMount, false) });

            args.Add(language.DockerImage);

            // İkinci güvence: komut konteynerin içinde de "timeout" ile sarılır. Sunucu konteyneri
            // durduramasa bile (ör. Docker yavaş açıldığı için "docker kill" konteyneri bulamazsa)
            // konteyner süre + 5 saniye sonra kendini öldürür; --rm ile de silinir.
            args.AddRange(new[] { "timeout", "-s", "KILL", (timeoutSeconds + 5).ToString() });
            args.AddRange(command);

            var outcome = RunDockerProcess(args, stdin, timeoutSeconds * 1000, containerName, io);

            // docker run kendisi hata verdiyse (imaj yok, daemon kapalı...) bunu kullanıcı hatasından ayır
            if (outcome.SystemError == null && !outcome.TimedOut && !outcome.Stopped)
            {
                string dockerError = null;
                if (outcome.ExitCode == 125)
                    dockerError = DescribeDockerError(outcome.Stderr) ?? ("Docker konteyneri başlatamadı: " + outcome.Stderr.Trim());
                else if (outcome.ExitCode != 0)
                    dockerError = DescribeDockerError(outcome.Stderr);
                if (dockerError != null)
                    outcome.SystemError = dockerError;
            }
            return outcome;
        }

        /// <summary>
        /// docker.exe'yi çalıştırır. stdout/stderr asenkron ve boyut sınırlı okunur (deadlock olmaz).
        /// Süre dolarsa veya io üzerinden durdurma istenirse containerName verilmişse "docker kill" çağrılır.
        /// io verilirse çıktı parça parça iletilir ve stdin, kullanıcı yazdıkça beslenir.
        /// </summary>
        private ProcessOutcome RunDockerProcess(List<string> args, string stdin, int timeoutMs, string containerName,
            InteractiveIO io = null)
        {
            var outcome = new ProcessOutcome();
            var startInfo = new ProcessStartInfo
            {
                FileName = _settings.DockerPath,
                Arguments = BuildArgumentString(args),
                UseShellExecute = false,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };
            // Windows Server'da Docker motoru WSL2 içinde çalışır; docker.exe ona TCP ile bağlanır
            if (!string.IsNullOrWhiteSpace(_settings.DockerHost))
                startInfo.EnvironmentVariables["DOCKER_HOST"] = _settings.DockerHost;

            using (var process = new Process { StartInfo = startInfo })
            {
                try
                {
                    process.Start();
                }
                catch (Win32Exception)
                {
                    outcome.SystemError = "Docker bulunamadı. Sunucuda Docker Desktop kurulu ve çalışıyor olmalı " +
                                          "(web.config'teki DockerPath ayarını kontrol edin).";
                    return outcome;
                }

                var stopwatch = Stopwatch.StartNew();
                int maxBytes = _settings.MaxOutputBytes;
                Action<string> onStdout = io != null ? (Action<string>)io.RaiseStdout : null;
                Action<string> onStderr = io != null ? (Action<string>)io.RaiseStderr : null;
                // Okuma/yazma işleri bloklayarak çalışır (borular senkron açılır); bu yüzden thread pool'dan değil
                // kendi iş parçacıklarında çalışırlar. Aksi halde çok kullanıcılı yükte pool tükenir, okuyucu geç
                // başlar ve programın çıktısı kaybolur (bkz. tests/load-test/LOAD_TEST_REPORT.md).
                Task<CapturedText> stdoutTask = StartThread(() => ReadLimited(process.StandardOutput.BaseStream, maxBytes, onStdout));
                Task<CapturedText> stderrTask = StartThread(() => ReadLimited(process.StandardError.BaseStream, maxBytes, onStderr));
                if (io != null)
                    StartThread(() => { PumpInput(process, io); return true; });
                else
                    StartThread(() => { WriteStdin(process, stdin); return true; });

                // Süre dolana, program bitene veya kullanıcı durdurana kadar bekle
                bool exited;
                while (!(exited = process.WaitForExit(100)))
                {
                    if (stopwatch.ElapsedMilliseconds >= timeoutMs)
                    {
                        outcome.TimedOut = true;
                        break;
                    }
                    if (io != null && io.StopRequested)
                    {
                        outcome.Stopped = true;
                        break;
                    }
                }

                if (!exited)
                {
                    // Sadece docker.exe'yi öldürmek konteyneri durdurmaz; konteyneri adıyla öldür.
                    bool killed = containerName == null || KillContainer(containerName);
                    if (!process.WaitForExit(5000))
                    {
                        try { process.Kill(); } catch (InvalidOperationException) { } catch (Win32Exception) { }
                        process.WaitForExit(2000);
                    }
                    // "docker kill" başarısızsa konteyner o an henüz oluşmamış olabilir; istemci öldürüldükten
                    // sonra yine de başlayabilir. Bu yüzden zorla silmeyi birkaç kez dene.
                    if (!killed)
                        ForceRemoveContainer(containerName);
                }
                stopwatch.Stop();
                if (io != null)
                    io.CloseInput();   // program bitti: girdi gönderen iş parçacığı sonlansın

                // Okuma görevlerinin bitmesini bekle (docker.exe kapanınca akışlar da kapanır)
                Task.WaitAll(new Task[] { stdoutTask, stderrTask }, 5000);
                CapturedText stdout = stdoutTask.Status == TaskStatus.RanToCompletion ? stdoutTask.Result : CapturedText.Empty;
                CapturedText stderr = stderrTask.Status == TaskStatus.RanToCompletion ? stderrTask.Result : CapturedText.Empty;

                outcome.Stdout = stdout.Text;
                outcome.Stderr = stderr.Text;
                outcome.Truncated = stdout.Truncated || stderr.Truncated;
                outcome.ExitCode = process.HasExited ? process.ExitCode : (int?)null;
                outcome.DurationMs = stopwatch.ElapsedMilliseconds;
            }
            return outcome;
        }

        /// <summary>
        /// Bloklayarak çalışan bir işi thread pool yerine kendi iş parçacığında başlatır (LongRunning).
        /// Thread pool kısa işler içindir; uzun süre bekleyen işler onu tıkar.
        /// </summary>
        internal static Task<T> StartThread<T>(Func<T> work)
        {
            return Task.Factory.StartNew(work, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
        }

        /// <summary>Konteyneri SIGKILL ile durdurur. Başarılıysa true.</summary>
        private bool KillContainer(string containerName)
        {
            var args = new List<string> { "kill", containerName };
            ProcessOutcome outcome = RunDockerProcess(args, null, 10000, null);
            return outcome.SystemError == null && outcome.ExitCode == 0;
        }

        /// <summary>Konteyneri (çalışıyor veya yalnızca oluşturulmuş olsun) zorla siler; birkaç kez dener.</summary>
        private void ForceRemoveContainer(string containerName)
        {
            for (int attempt = 0; attempt < 5; attempt++)
            {
                ProcessOutcome outcome = RunDockerProcess(new List<string> { "rm", "-f", containerName }, null, 10000, null);
                if (outcome.ExitCode == 0)
                    return;
                Thread.Sleep(1000);
            }
        }

        private static void WriteStdin(Process process, string stdin)
        {
            try
            {
                Stream stream = process.StandardInput.BaseStream;
                if (!string.IsNullOrEmpty(stdin))
                {
                    byte[] bytes = new UTF8Encoding(false).GetBytes(NormalizeNewLines(stdin));
                    stream.Write(bytes, 0, bytes.Length);
                    stream.Flush();
                }
                // stdin'i kapat: program daha fazla girdi beklerse takılmak yerine EOF alır
                process.StandardInput.Close();
            }
            catch (IOException) { }               // program stdin'i okumadan bittiyse
            catch (ObjectDisposedException) { }
            catch (InvalidOperationException) { }
        }

        /// <summary>
        /// Etkileşimli modda kullanıcının yazdıklarını geldikçe programın stdin'ine yazar.
        /// io.CloseInput() çağrılınca (EOF veya program bitti) stdin kapatılır.
        /// </summary>
        private static void PumpInput(Process process, InteractiveIO io)
        {
            var encoding = new UTF8Encoding(false);
            try
            {
                Stream stream = process.StandardInput.BaseStream;
                foreach (string text in io.InputQueue.GetConsumingEnumerable())
                {
                    byte[] bytes = encoding.GetBytes(NormalizeNewLines(text));
                    stream.Write(bytes, 0, bytes.Length);
                    stream.Flush();
                }
                process.StandardInput.Close();
            }
            catch (IOException) { }               // program stdin'i kapattı veya bitti
            catch (ObjectDisposedException) { }
            catch (InvalidOperationException) { }
        }

        /// <summary>
        /// Akışı sonuna kadar okur ama yalnızca ilk maxBytes baytı saklar; fazlasını atar.
        /// onChunk verilirse saklanan her parça metne çevrilip hemen iletilir (terminal için).
        /// </summary>
        private static CapturedText ReadLimited(Stream stream, int maxBytes, Action<string> onChunk = null)
        {
            var kept = new MemoryStream();
            var chunk = new byte[8192];
            // Çok baytlı UTF-8 karakterler (ğ, ü...) iki parçaya bölünebilir; Decoder bunu düzgün birleştirir
            Decoder decoder = new UTF8Encoding(false).GetDecoder();
            bool truncated = false;
            int read;
            while ((read = stream.Read(chunk, 0, chunk.Length)) > 0)
            {
                int room = maxBytes - (int)kept.Length;
                int keep = Math.Max(0, Math.Min(room, read));
                if (keep > 0)
                {
                    kept.Write(chunk, 0, keep);
                    if (onChunk != null)
                    {
                        var chars = new char[decoder.GetCharCount(chunk, 0, keep)];
                        int count = decoder.GetChars(chunk, 0, keep, chars, 0);
                        if (count > 0)
                            onChunk(new string(chars, 0, count));
                    }
                }
                if (read > room)
                    truncated = true;
            }
            return new CapturedText(Encoding.UTF8.GetString(kept.ToArray()), truncated);
        }

        /// <summary>Docker'ın kendi hata mesajlarını anlaşılır Türkçe mesajlara çevirir. Docker hatası değilse null.</summary>
        private static string DescribeDockerError(string stderr)
        {
            string text = (stderr ?? "").Trim();
            if (text.IndexOf("No such image", StringComparison.OrdinalIgnoreCase) >= 0)
                return "Docker imajı bulunamadı. README'deki 'Docker imajlarını build etme' adımını uygulayın. (" + text + ")";
            if (text.StartsWith("error during connect", StringComparison.OrdinalIgnoreCase)
                || text.StartsWith("failed to connect to the docker API", StringComparison.OrdinalIgnoreCase)
                || text.IndexOf("Docker Desktop is unable to start", StringComparison.OrdinalIgnoreCase) >= 0
                || text.IndexOf("Cannot connect to the Docker daemon", StringComparison.OrdinalIgnoreCase) >= 0
                || text.IndexOf("docker daemon is not running", StringComparison.OrdinalIgnoreCase) >= 0)
                return "Docker çalışmıyor. Docker Desktop'ı başlatıp tekrar deneyin.";
            if (text.IndexOf("permission denied while trying to connect", StringComparison.OrdinalIgnoreCase) >= 0
                || (text.IndexOf("pipe", StringComparison.OrdinalIgnoreCase) >= 0
                    && text.IndexOf("Access is denied", StringComparison.OrdinalIgnoreCase) >= 0))
                return "Docker'a erişim izni yok. Web uygulamasını çalıştıran kullanıcı 'docker-users' grubunda olmalı.";
            return null;
        }

        // ------------------------------------------------------------------
        // Yardımcılar
        // ------------------------------------------------------------------

        private string CreateWorkDirectory()
        {
            string root = WorkRoot;
            DeleteStaleDirectories(root);
            string dir = Path.Combine(root, Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            return dir;
        }

        /// <summary>
        /// Önceki çalıştırmalardan silinemeden kalmış klasörleri temizler. Antivirüs yazılımları
        /// (örn. fork bombası içeren bir dosyayı tararken) klasörü bir süre kilitleyebilir;
        /// finally içindeki silme o an başarısız olursa klasör burada sonradan silinir.
        /// </summary>
        private static void DeleteStaleDirectories(string root)
        {
            if (!Directory.Exists(root))
                return;
            DateTime limit = DateTime.UtcNow.AddMinutes(-15);
            foreach (string dir in Directory.GetDirectories(root))
            {
                if (Directory.GetCreationTimeUtc(dir) < limit)
                    DeleteDirectory(dir);
            }
        }

        private static void DeleteDirectory(string dir)
        {
            if (dir == null)
                return;
            // Dosya kilitleri kısa sürede kalkar; birkaç kez dene
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    if (Directory.Exists(dir))
                        Directory.Delete(dir, true);
                    return;
                }
                catch (IOException) { Thread.Sleep(200); }
                catch (UnauthorizedAccessException) { Thread.Sleep(200); }
            }
        }

        /// <summary>out\figure_1.png, figure_2.png ... dosyalarını okur (boyut ve PNG imzası kontrolüyle).</summary>
        private void ReadImages(string outDir, RunResult result)
        {
            for (int i = 1; i <= _settings.MaxImages; i++)
            {
                var file = new FileInfo(Path.Combine(outDir, "figure_" + i + ".png"));
                if (!file.Exists)
                    break;
                // Konteyner içinden oluşturulmuş bağlantıları (symlink) takip etme
                if ((file.Attributes & FileAttributes.ReparsePoint) != 0)
                    continue;
                if (file.Length > _settings.MaxImageBytes)
                {
                    result.Warnings.Add("figure_" + i + ".png çok büyük olduğu için gösterilmedi.");
                    continue;
                }
                byte[] bytes = File.ReadAllBytes(file.FullName);
                if (!StartsWith(bytes, PngSignature))
                    continue;
                result.ImagesBase64.Add(Convert.ToBase64String(bytes));
            }
        }

        private static bool StartsWith(byte[] data, byte[] prefix)
        {
            if (data.Length < prefix.Length)
                return false;
            for (int i = 0; i < prefix.Length; i++)
                if (data[i] != prefix[i])
                    return false;
            return true;
        }

        private string BindMount(string hostPath, string containerPath, bool readOnly)
        {
            string mount = "type=bind,source=" + MapHostPath(hostPath) + ",target=" + containerPath;
            return readOnly ? mount + ",readonly" : mount;
        }

        /// <summary>
        /// Windows yolunu Docker motorunun gördüğü yola çevirir (HostPathMap). Örn. "C:\OcWork=/mnt/c/OcWork" ayarıyla
        /// C:\OcWork\abc\code → /mnt/c/OcWork/abc/code. Ayar yoksa veya yol kökün altında değilse yol olduğu gibi kalır.
        /// </summary>
        internal string MapHostPath(string hostPath)
        {
            string map = _settings.HostPathMap;
            if (string.IsNullOrWhiteSpace(map) || map.IndexOf('=') < 0)
                return hostPath;
            string windowsRoot = map.Substring(0, map.IndexOf('=')).Trim().TrimEnd('\\');
            string linuxRoot = map.Substring(map.IndexOf('=') + 1).Trim().TrimEnd('/');
            string full = Path.GetFullPath(hostPath).TrimEnd('\\');
            if (!full.Equals(windowsRoot, StringComparison.OrdinalIgnoreCase)
                && !full.StartsWith(windowsRoot + "\\", StringComparison.OrdinalIgnoreCase))
                return hostPath;
            return linuxRoot + full.Substring(windowsRoot.Length).Replace('\\', '/');
        }

        /// <summary>Geçici çalışma klasörlerinin kökü (sağlık kontrolü disk alanını buradan ölçer).</summary>
        public string WorkRoot
        {
            get
            {
                return string.IsNullOrWhiteSpace(_settings.WorkRoot)
                    ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OnlineCompiler", "work")
                    : _settings.WorkRoot;
            }
        }

        /// <summary>DB'den gelen komutu boşluklardan böler (kabuk kullanılmaz).</summary>
        /// <summary>
        /// Languages tablosundaki komutu argümanlara böler. {kaynaklar} yer tutucusu, kaynak dosyaların
        /// konteyner içindeki yollarıyla (her biri ayrı argüman) değiştirilir. Kabuk kullanılmaz.
        /// </summary>
        private static List<string> BuildCommand(string command, List<string> sources)
        {
            var args = new List<string>();
            foreach (string part in SplitCommand(command))
            {
                if (part == "{kaynaklar}")
                    args.AddRange(sources);
                else
                    args.Add(part);
            }
            return args;
        }

        private static IEnumerable<string> SplitCommand(string command)
        {
            return command.Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
        }

        private static string NormalizeNewLines(string text)
        {
            return text.Replace("\r\n", "\n").Replace("\r", "\n");
        }

        /// <summary>Argüman listesini Windows komut satırı kurallarına göre tırnaklayarak birleştirir.</summary>
        internal static string BuildArgumentString(IEnumerable<string> args)
        {
            var parts = new List<string>();
            foreach (string arg in args)
                parts.Add(QuoteArgument(arg));
            return string.Join(" ", parts);
        }

        internal static string QuoteArgument(string arg)
        {
            if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0)
                return arg;

            var sb = new StringBuilder("\"");
            int backslashes = 0;
            foreach (char c in arg)
            {
                if (c == '\\')
                {
                    backslashes++;
                    continue;
                }
                if (c == '"')
                    sb.Append('\\', backslashes * 2 + 1);   // tırnaktan önceki \ işaretlerini ve tırnağı kaçır
                else
                    sb.Append('\\', backslashes);
                sb.Append(c);
                backslashes = 0;
            }
            sb.Append('\\', backslashes * 2);               // kapanış tırnağından önceki \ işaretleri
            sb.Append('"');
            return sb.ToString();
        }

        // ------------------------------------------------------------------
        // İç veri sınıfları
        // ------------------------------------------------------------------

        private class ProcessOutcome
        {
            public string SystemError;
            public string Stdout = "";
            public string Stderr = "";
            public int? ExitCode;
            public long DurationMs;
            public bool TimedOut;
            public bool Stopped;
            public bool Truncated;
        }

        private class CapturedText
        {
            public static readonly CapturedText Empty = new CapturedText("", false);

            public CapturedText(string text, bool truncated)
            {
                Text = text;
                Truncated = truncated;
            }

            public string Text { get; private set; }
            public bool Truncated { get; private set; }
        }
    }
}
