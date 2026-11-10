using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using OnlineCompiler.Core;
using OnlineCompiler.Data;

namespace OnlineCompiler
{
    /// <summary>
    /// Tarayıcıdaki terminal ile konteynerde çalışan program arasındaki tek bir WebSocket oturumu.
    /// Her "Çalıştır" yeni bir bağlantı açar; program bitince bağlantı kapanır.
    ///
    /// Mesajlar JSON'dır.
    ///   Tarayıcı → sunucu:
    ///     {"type":"start","languageId":1,"files":[{"name":"main.py","content":"..."}]}
    ///                                                      ilk mesaj: workspace'i çalıştır
    ///     {"type":"input","data":"Ayşe\n"}                programın stdin'ine yaz
    ///     {"type":"eof"}                                   stdin'i kapat (Ctrl+D)
    ///     {"type":"stop"}                                  programı durdur
    ///   Sunucu → tarayıcı:
    ///     {"type":"status","text":"Derleniyor…"}
    ///     {"type":"compile","output":"...","failed":false}
    ///     {"type":"out","data":"..."} ve {"type":"err","data":"..."}   anlık çıktı
    ///     {"type":"notice","text":"..."}                   bilgi (örn. girdi sınırı aşıldı)
    ///     {"type":"image","data":"<base64 PNG>"}
    ///     {"type":"result", ...}                           son mesaj
    ///     {"type":"error","message":"..."}                 çalıştırılamadı (son mesaj)
    /// </summary>
    internal class TerminalSession
    {
        private const int MaxMessageBytes = 512 * 1024;

        // Aynı kullanıcı / IP'den aynı anda açık terminal oturumu sayısı. Girdi bekleyen bir program konteyner yerini
        // 60 sn'ye kadar tutar; tek kişi birkaç sekmeden program açıp bütün yerleri doldurarak siteyi herkese
        // kapatamasın diye sınırlanır (web.config: MaxSessionsPerClient, varsayılan 1).
        private static readonly ConcurrentDictionary<string, int> ActiveSessions = new ConcurrentDictionary<string, int>();
        private static readonly int MaxSessionsPerClient = ReadMaxSessions();

        private readonly WebSocket _socket;
        private readonly int? _userId;
        private readonly string _clientIp;

        // Gönderilecek mesajlar sıraya alınır ve tek bir iş parçacığı tarafından gönderilir
        // (WebSocket aynı anda yalnızca bir gönderime izin verir; çıktı ise iki ayrı akıştan gelir).
        private readonly BlockingCollection<Dictionary<string, object>> _outbox = new BlockingCollection<Dictionary<string, object>>();
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        public TerminalSession(WebSocket socket, int? userId, string clientIp)
        {
            _socket = socket;
            _userId = userId;
            _clientIp = clientIp;
        }

        public async Task RunAsync()
        {
            // Gönderme döngüsü ve program, oturum boyunca (60 sn'ye kadar) bloklayarak bekler; thread pool'u
            // tıkamamaları için kendi iş parçacıklarında çalışırlar (LongRunning).
            Task sender = Task.Factory.StartNew(SendLoop, CancellationToken.None,
                TaskCreationOptions.LongRunning, TaskScheduler.Default);
            Task receiver = null;
            InteractiveIO io = null;
            string clientKey = _userId.HasValue ? "user:" + _userId.Value : "ip:" + _clientIp;
            bool slotTaken = false;
            try
            {
                Dictionary<string, object> start = await ReceiveMessageAsync();

                if (ActiveSessions.AddOrUpdate(clientKey, 1, (key, count) => count + 1) > MaxSessionsPerClient)
                {
                    ActiveSessions.AddOrUpdate(clientKey, 0, (key, count) => count - 1);
                    SendError("Aynı anda yalnızca " + MaxSessionsPerClient + " program çalıştırabilirsiniz. " +
                              "Başka bir sekmede çalışan programı durdurup tekrar deneyin.");
                    return;
                }
                slotTaken = true;
                if (start == null || GetString(start, "type") != "start")
                {
                    SendError("Geçersiz başlangıç mesajı.");
                    return;
                }

                LanguageInfo language;
                List<SourceFile> files;
                string error = Validate(start, out language, out files);
                if (error != null)
                {
                    SendError(error);
                    return;
                }

                io = new InteractiveIO
                {
                    StdoutReceived = text => Enqueue("out", "data", text),
                    StderrReceived = text => Enqueue("err", "data", text),
                    StatusChanged = text => Enqueue("status", "text", text),
                    CompileFinished = (output, failed) => Enqueue(new Dictionary<string, object>
                    {
                        { "type", "compile" }, { "output", output }, { "failed", failed }
                    })
                };

                InteractiveIO sessionIo = io;
                Task<RunResult> run = Task.Factory.StartNew(() => RunnerService.Runner.RunInteractive(language, files, sessionIo),
                    CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
                receiver = ReceiveLoopAsync(io);

                RunResult result = await run;
                if (result.SystemError != null)
                {
                    // Docker kapalı, imaj yok, sunucu meşgul gibi sistem hataları günlüğe de yazılır
                    Log.Warn("Kod çalıştırılamadı (" + language.Name + "): " + result.SystemError);
                    SendError(result.SystemError);
                    return;
                }
                SendResult(result);
            }
            catch (Exception ex)
            {
                Log.Error("Terminal oturumunda beklenmeyen hata", ex);
                SendError("Bağlantıda beklenmeyen bir hata oluştu.");
            }
            finally
            {
                if (slotTaken)
                {
                    int left = ActiveSessions.AddOrUpdate(clientKey, 0, (key, count) => count - 1);
                    if (left <= 0)
                    {
                        int ignored;
                        ActiveSessions.TryRemove(clientKey, out ignored);
                    }
                }
                // Bağlantı koptuysa veya hata olduysa program arkada çalışmaya devam etmesin
                if (io != null)
                    io.RequestStop();
                _outbox.CompleteAdding();
                await sender;
                await CloseAsync();
                if (receiver != null)
                    await Task.WhenAny(receiver, Task.Delay(3000));
            }
        }

        /// <summary>start mesajını doğrular; sorun yoksa null, varsa kullanıcıya gösterilecek mesaj döner.</summary>
        private string Validate(Dictionary<string, object> start, out LanguageInfo language, out List<SourceFile> files)
        {
            language = null;
            files = ReadFiles(GetValue(start, "files"));

            // Dil bilgisi (imaj, dosya adı, komutlar) yalnızca veritabanından gelir; tarayıcıdan sadece Id alınır
            int languageId;
            if (!int.TryParse(Convert.ToString(GetValue(start, "languageId")), out languageId))
                return "Geçerli bir dil seçin.";
            try
            {
                language = LanguageRepository.GetActiveById(languageId);
            }
            catch (SqlException)
            {
                return "Veritabanına bağlanılamadı.";
            }
            if (language == null)
                return "Geçerli bir dil seçin.";

            // Dosya adları, uzantılar, sayı ve toplam boyut (CodeRunner çalıştırmadan önce tekrar kontrol eder)
            string filesError = WorkspaceRules.Validate(language, files);
            if (filesError != null)
                return filesError;
            bool hasCode = false;
            foreach (SourceFile file in files)
                hasCode |= (file.Content ?? "").Trim().Length > 0;
            if (!hasCode)
                return "Çalıştırılacak kod yok.";

            // Hız sınırı: giriş yapılmışsa kullanıcıya, yapılmamışsa IP adresine göre
            string rateKey = _userId.HasValue ? "user:" + _userId.Value : "ip:" + _clientIp;
            TimeSpan retryAfter;
            if (!RunnerService.RateLimiter.TryAcquire(rateKey, out retryAfter))
                return "Çok sık çalıştırıyorsunuz. " + Math.Ceiling(retryAfter.TotalSeconds) + " saniye sonra tekrar deneyin.";
            return null;
        }

        /// <summary>Program çalışırken tarayıcıdan gelen girdi / EOF / durdur mesajlarını işler.</summary>
        private async Task ReceiveLoopAsync(InteractiveIO io)
        {
            try
            {
                while (_socket.State == WebSocketState.Open)
                {
                    Dictionary<string, object> message = await ReceiveMessageAsync();
                    if (message == null)
                        break;   // tarayıcı bağlantıyı kapattı

                    switch (GetString(message, "type"))
                    {
                        case "input":
                            if (!io.SendInput(GetString(message, "data")))
                                Enqueue("notice", "text", "Girdi gönderilemedi (girdi kapatıldı veya " +
                                                          (io.MaxInputChars / 1024) + " KB sınırı aşıldı).");
                            break;
                        case "eof":
                            io.CloseInput();
                            break;
                        case "stop":
                            io.RequestStop();
                            break;
                    }
                }
            }
            catch (Exception)
            {
                // bağlantı koptu
            }
            finally
            {
                // Tarayıcı sekmesi kapatılırsa program da durdurulur
                io.RequestStop();
            }
        }

        /// <summary>JSON'daki files dizisini SourceFile listesine çevirir.</summary>
        private static List<SourceFile> ReadFiles(object value)
        {
            var files = new List<SourceFile>();
            var array = value as ArrayList;
            if (array == null)
                return files;
            foreach (object item in array)
            {
                var file = item as Dictionary<string, object>;
                files.Add(file == null ? null : new SourceFile(GetString(file, "name"), GetString(file, "content") ?? ""));
            }
            return files;
        }

        /// <summary>Sonucun kısa açıklaması (terminaldeki durum etiketi).</summary>
        private static string DescribeStatus(RunResult result)
        {
            if (result.CompileFailed) return "Derleme hatası";
            if (result.Stopped) return "Durduruldu";
            if (result.TimedOut) return "Zaman aşımı";
            if (result.ExitCode == 0) return "Başarılı";
            return "Hata (çıkış kodu " + (result.ExitCode.HasValue ? result.ExitCode.Value.ToString() : "-") + ")";
        }

        private void SendResult(RunResult result)
        {
            foreach (string image in result.ImagesBase64)
                Enqueue("image", "data", image);

            Enqueue(new Dictionary<string, object>
            {
                { "type", "result" },
                { "status", DescribeStatus(result) },
                { "exitCode", result.ExitCode },
                { "durationMs", result.DurationMs },
                { "compileDurationMs", result.CompileDurationMs },
                { "compileFailed", result.CompileFailed },
                { "timedOut", result.TimedOut },
                { "stopped", result.Stopped },
                { "warnings", result.Warnings.ToArray() }
            });
        }

        private void SendError(string message)
        {
            Enqueue("error", "message", message);
        }

        // ------------------------------------------------------------------
        // WebSocket alt düzey işlemleri
        // ------------------------------------------------------------------

        private void Enqueue(string type, string key, string value)
        {
            Enqueue(new Dictionary<string, object> { { "type", type }, { key, value } });
        }

        private void Enqueue(Dictionary<string, object> message)
        {
            try
            {
                _outbox.Add(message);
            }
            catch (InvalidOperationException)
            {
                // oturum kapanıyor
            }
        }

        private void SendLoop()
        {
            foreach (Dictionary<string, object> message in _outbox.GetConsumingEnumerable())
            {
                if (_socket.State != WebSocketState.Open)
                    continue;   // bağlantı kapandı: kalan mesajları at
                byte[] bytes = Encoding.UTF8.GetBytes(_json.Serialize(message));
                try
                {
                    _socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, CancellationToken.None)
                        .GetAwaiter().GetResult();
                }
                catch (Exception)
                {
                    // bağlantı koptu
                }
            }
        }

        /// <summary>Bir JSON mesajını (parçalar halinde gelebilir) okur. Bağlantı kapandıysa null.</summary>
        private async Task<Dictionary<string, object>> ReceiveMessageAsync()
        {
            var buffer = new ArraySegment<byte>(new byte[8192]);
            using (var message = new MemoryStream())
            {
                WebSocketReceiveResult received;
                do
                {
                    received = await _socket.ReceiveAsync(buffer, CancellationToken.None);
                    if (received.MessageType == WebSocketMessageType.Close)
                        return null;
                    message.Write(buffer.Array, 0, received.Count);
                    if (message.Length > MaxMessageBytes)
                        throw new InvalidDataException("Mesaj çok büyük.");
                } while (!received.EndOfMessage);

                if (received.MessageType != WebSocketMessageType.Text)
                    return new Dictionary<string, object>();
                return _json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(message.ToArray()))
                       ?? new Dictionary<string, object>();
            }
        }

        private async Task CloseAsync()
        {
            try
            {
                if (_socket.State == WebSocketState.Open || _socket.State == WebSocketState.CloseReceived)
                    await _socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None);
            }
            catch (Exception)
            {
                // zaten kapanmış
            }
        }

        private static object GetValue(Dictionary<string, object> message, string key)
        {
            object value;
            return message.TryGetValue(key, out value) ? value : null;
        }

        private static string GetString(Dictionary<string, object> message, string key)
        {
            return GetValue(message, key) as string;
        }

        private static int ReadMaxSessions()
        {
            int value;
            return int.TryParse(System.Configuration.ConfigurationManager.AppSettings["MaxSessionsPerClient"], out value) && value > 0
                ? value : 1;
        }
    }
}
