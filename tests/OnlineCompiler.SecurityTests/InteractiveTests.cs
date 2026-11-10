using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using OnlineCompiler.Core;

namespace OnlineCompiler.SecurityTests
{
    /// <summary>
    /// Terminal (etkileşimli çalıştırma) testleri: program çalışırken girdi gönderme, EOF, durdurma ve
    /// girdi beklerken zaman aşımı. Web arayüzündeki terminal aynı CodeRunner.RunInteractive metodunu kullanır.
    /// </summary>
    internal static class InteractiveTests
    {
        public static List<TestOutcome> RunAll(string dockerPath, Dictionary<int, LanguageInfo> languages)
        {
            var runner = new CodeRunner(new CodeRunnerSettings { DockerPath = dockerPath });
            LanguageInfo python = languages[TestCases.Python];
            LanguageInfo c = languages[TestCases.C];

            return new List<TestOutcome>
            {
                QuestionAnswer(runner, python, "Soru → girdi → cevap (Python)",
                    "ad = input('Adınız: ')\nyas = int(input('Yaşınız: '))\nprint(f'Merhaba {ad}, seneye {yas + 1} yaşındasınız')\n",
                    new[] { "Adınız: ", "Yaşınız: " }, new[] { "Ayşe", "20" }, "Merhaba Ayşe, seneye 21 yaşındasınız"),

                QuestionAnswer(runner, c, "Soru → girdi → cevap (C, printf + scanf)",
                    "#include <stdio.h>\n\nint main(void)\n{\n    int x;\n    printf(\"Sayı girin: \");\n" +
                    "    scanf(\"%d\", &x);\n    printf(\"Karesi: %d\\n\", x * x);\n    return 0;\n}\n",
                    new[] { "Sayı girin: " }, new[] { "7" }, "Karesi: 49"),

                EndOfInput(runner, python),
                StopButton(runner, python),
                IdleTimeout(dockerPath, python)
            };
        }

        /// <summary>Her soru ekrana geldikten SONRA cevabı gönderir; soru girdiden önce gelmezse test başarısız olur.</summary>
        private static TestOutcome QuestionAnswer(CodeRunner runner, LanguageInfo language, string name, string code,
            string[] prompts, string[] answers, string expectedOutput)
        {
            var output = new StringBuilder();
            var io = new InteractiveIO { StdoutReceived = text => { lock (output) output.Append(text); } };
            var stopwatch = Stopwatch.StartNew();
            Task<RunResult> run = Task.Run(() => runner.RunInteractive(language, code, io));

            string failure = null;
            for (int i = 0; i < prompts.Length && failure == null; i++)
            {
                string prompt = prompts[i];
                if (!WaitFor(() => Snapshot(output).Contains(prompt), 30000, run))
                    failure = "\"" + prompt + "\" sorusu girdi gönderilmeden gelmedi (çıktı tamponda kaldı)";
                else
                    io.SendInput(answers[i] + "\n");
            }

            RunResult result = run.Result;
            stopwatch.Stop();
            if (failure == null && result.SystemError != null)
                failure = "sistem hatası: " + result.SystemError;
            if (failure == null && (result.ExitCode != 0 || !result.Stdout.Contains(expectedOutput)))
                failure = "beklenen çıktı gelmedi: " + result.Stdout.Trim();
            if (failure == null && io.InputLog != string.Join("\n", answers) + "\n")
                failure = "girdi kaydı hatalı";

            return Outcome("Terminal", name, language, "Soru girdiden önce görünür; cevap programa ulaşır",
                failure, stopwatch.ElapsedMilliseconds,
                "çıkış=" + result.ExitCode + ", çıktı: \"" + Flatten(result.Stdout) + "\"");
        }

        /// <summary>EOF (Ctrl+D): sys.stdin.read() ancak stdin kapanınca biter.</summary>
        private static TestOutcome EndOfInput(CodeRunner runner, LanguageInfo python)
        {
            var io = new InteractiveIO();
            var started = new ManualResetEventSlim();
            io.StatusChanged = status => { if (status == "Çalışıyor") started.Set(); };
            var stopwatch = Stopwatch.StartNew();
            Task<RunResult> run = Task.Run(() => runner.RunInteractive(python,
                "import sys\nsatirlar = sys.stdin.read().splitlines()\nprint(len(satirlar), 'satır okundu')\n", io));

            started.Wait(30000);
            io.SendInput("bir\niki\n");
            io.SendInput("üç\n");
            Thread.Sleep(1500);
            bool finishedBeforeEof = run.IsCompleted;
            io.CloseInput();
            RunResult result = run.Result;
            stopwatch.Stop();

            string failure = null;
            if (finishedBeforeEof)
                failure = "program EOF gelmeden bitti";
            else if (result.ExitCode != 0 || !result.Stdout.Contains("3 satır okundu"))
                failure = "beklenen çıktı gelmedi: " + result.Stdout.Trim() + result.Stderr.Trim();

            return Outcome("Terminal", "EOF ile girdiyi bitirme (Python)", python,
                "Program EOF gelene kadar bekler, sonra 3 satırı sayar", failure, stopwatch.ElapsedMilliseconds,
                "çıkış=" + result.ExitCode + ", çıktı: \"" + Flatten(result.Stdout) + "\"");
        }

        /// <summary>Durdur düğmesi: sonsuz döngü kullanıcı isteğiyle hemen durdurulur.</summary>
        private static TestOutcome StopButton(CodeRunner runner, LanguageInfo python)
        {
            var io = new InteractiveIO();
            var started = new ManualResetEventSlim();
            io.StatusChanged = status => { if (status == "Çalışıyor") started.Set(); };
            Task<RunResult> run = Task.Run(() => runner.RunInteractive(python, "while True:\n    pass\n", io));

            started.Wait(30000);
            Thread.Sleep(2000);
            var stopwatch = Stopwatch.StartNew();
            io.RequestStop();
            RunResult result = run.Result;
            stopwatch.Stop();

            string failure = null;
            if (!result.Stopped)
                failure = "durduruldu olarak işaretlenmedi";
            else if (result.ExitCode != 137)
                failure = "konteyner öldürülmedi (çıkış " + result.ExitCode + ")";
            else if (stopwatch.ElapsedMilliseconds > 8000)
                failure = "durdurma çok yavaş (" + stopwatch.ElapsedMilliseconds + " ms)";

            return Outcome("Terminal", "Durdur düğmesi (Python sonsuz döngü)", python,
                "Program birkaç saniye içinde öldürülür (137)", failure, stopwatch.ElapsedMilliseconds,
                "çıkış=" + result.ExitCode + ", durduruldu=" + result.Stopped + ", durdurma süresi " + stopwatch.ElapsedMilliseconds + " ms");
        }

        /// <summary>Kullanıcı hiç girdi vermezse program sonsuza kadar beklemez: etkileşimli süre sınırında durdurulur.</summary>
        private static TestOutcome IdleTimeout(string dockerPath, LanguageInfo python)
        {
            var runner = new CodeRunner(new CodeRunnerSettings { DockerPath = dockerPath, InteractiveTimeoutSeconds = 4 });
            var io = new InteractiveIO();
            var stopwatch = Stopwatch.StartNew();
            RunResult result = runner.RunInteractive(python, "ad = input('Adınız: ')\nprint(ad)\n", io);
            stopwatch.Stop();

            string failure = null;
            if (!result.TimedOut)
                failure = "zaman aşımı olmadı";
            else if (result.ExitCode != 137)
                failure = "konteyner öldürülmedi (çıkış " + result.ExitCode + ")";

            return Outcome("Terminal", "Girdi beklerken zaman aşımı (sınır 4 sn)", python,
                "Girdi gelmezse süre sonunda durdurulur", failure, stopwatch.ElapsedMilliseconds,
                "çıkış=" + result.ExitCode + ", zaman aşımı=" + result.TimedOut);
        }

        // ------------------------------------------------------------------

        private static bool WaitFor(Func<bool> condition, int timeoutMs, Task run)
        {
            var stopwatch = Stopwatch.StartNew();
            while (stopwatch.ElapsedMilliseconds < timeoutMs)
            {
                if (condition())
                    return true;
                if (run.IsCompleted)
                    return condition();
                Thread.Sleep(50);
            }
            return false;
        }

        private static string Snapshot(StringBuilder sb)
        {
            lock (sb) return sb.ToString();
        }

        private static string Flatten(string text)
        {
            text = (text ?? "").Replace("\r", "").Replace("\n", " ⏎ ").Trim();
            return text.Length > 90 ? text.Substring(0, 90) + "…" : text;
        }

        private static TestOutcome Outcome(string category, string name, LanguageInfo language, string expected,
            string failure, long elapsedMs, string observed)
        {
            return new TestOutcome
            {
                Test = new TestCase { Category = category, Name = name, Expected = expected },
                LanguageName = language.Name,
                Status = failure == null ? "BAŞARILI" : "BAŞARISIZ",
                Detail = failure,
                Observed = observed,
                ElapsedMs = elapsedMs
            };
        }
    }
}
