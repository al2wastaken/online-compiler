using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Web.Hosting;

namespace OnlineCompiler.Ai
{
    /// <summary>
    /// Bir AI Chat cevabının görünen parçası. Türler:
    ///   thought : modelin düşünme özeti (akarak büyür)
    ///   text    : cevap metni, Markdown (akarak büyür)
    ///   tool    : araç adımı (dosya yazıldı, program çalıştırıldı ...); Detail çıktı/ayrıntı, Status ok|error|run
    ///   info / error : bilgi ve hata satırları (model değişti, bütçe bitti ...)
    /// </summary>
    public class ChatBlock
    {
        public string Type { get; set; }
        public StringBuilder Text { get; } = new StringBuilder();
        public string Detail { get; set; }
        public string Status { get; set; }
        /// <summary>Akan blok kapandı mı (araç adımı veya yeni model çağrısı gelince kapanır)</summary>
        public bool Closed { get; set; }

        public Dictionary<string, object> ToJson()
        {
            return new Dictionary<string, object>
            {
                { "type", Type }, { "text", Text.ToString() }, { "detail", Detail }, { "status", Status }
            };
        }
    }

    /// <summary>
    /// Arka planda süren bir AI Chat turu (kullanıcının bir mesajına verilen cevap). Bir tur birkaç Gemini çağrısı ve
    /// program çalıştırması sürebildiği için (Cloudflare 100 saniyeden uzun HTTP isteklerini keser) tek istekte beklenmez:
    /// Ai.ashx?action=send turu başlatıp kimliğini döndürür, tarayıcı ?action=status ile yeni blokları sorar.
    ///
    /// Turlar yalnızca bellekte tutulur; kalıcı kayıt tur bitince veritabanına yazılan mesajdır.
    /// Kimlik 128 bit rastgeledir; giriş yapmış kullanıcının turunu başka bir hesap göremez.
    /// </summary>
    public class ChatJob
    {
        private readonly object _lock = new object();
        private readonly List<ChatBlock> _blocks = new List<ChatBlock>();
        private Dictionary<string, object> _result;
        private string _error;

        public ChatJob(int? userId, string ownerIp)
        {
            var bytes = new byte[16];
            using (var random = RandomNumberGenerator.Create())
                random.GetBytes(bytes);
            Id = BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
            UserId = userId;
            OwnerIp = ownerIp;
            Created = DateTime.UtcNow;
            State = "running";
        }

        public string Id { get; private set; }
        public int? UserId { get; private set; }
        /// <summary>Giriş yapmamış kullanıcıda aynı anda tek tur sınırı için IP adresi.</summary>
        public string OwnerIp { get; private set; }
        public DateTime Created { get; private set; }
        /// <summary>running | done | failed | cancelled</summary>
        public string State { get; private set; }
        /// <summary>"Durdur" dendi veya uygulama kapanıyor; agent bir sonraki fırsatta durur.</summary>
        public bool CancelRequested { get; private set; }

        public void RequestCancel()
        {
            CancelRequested = true;
        }

        /// <summary>Akan metni (düşünce veya cevap) son bloğa ekler; tür değiştiyse yeni blok açar.</summary>
        public void AppendDelta(string type, string text)
        {
            lock (_lock)
            {
                ChatBlock last = _blocks.Count > 0 ? _blocks[_blocks.Count - 1] : null;
                if (last == null || last.Closed || last.Type != type)
                {
                    last = new ChatBlock { Type = type };
                    _blocks.Add(last);
                }
                last.Text.Append(text);
            }
        }

        /// <summary>Kapalı bir blok ekler (araç adımı, bilgi, hata) ve indeksini döndürür.</summary>
        public int AddBlock(string type, string text, string detail = null, string status = null)
        {
            lock (_lock)
            {
                CloseLast();
                var block = new ChatBlock { Type = type, Detail = detail, Status = status, Closed = true };
                block.Text.Append(text);
                _blocks.Add(block);
                return _blocks.Count - 1;
            }
        }

        /// <summary>Var olan bir bloğu günceller (ör. "çalıştırılıyor…" → "hatasız bitti").</summary>
        public void UpdateBlock(int index, string text, string detail, string status)
        {
            lock (_lock)
            {
                ChatBlock block = _blocks[index];
                block.Text.Clear().Append(text);
                block.Detail = detail;
                block.Status = status;
            }
        }

        /// <summary>Yeni bir model çağrısı başlarken akan blok kapanır (düşünceler karışmasın).</summary>
        public void CloseLast()
        {
            lock (_lock)
            {
                if (_blocks.Count > 0) _blocks[_blocks.Count - 1].Closed = true;
            }
        }

        /// <summary>Kaydedilecek adımlar: tool/info/error blokları (düşünce ve metin ayrı saklanır).</summary>
        public List<Dictionary<string, object>> StepsForStorage()
        {
            lock (_lock)
            {
                var steps = new List<Dictionary<string, object>>();
                foreach (ChatBlock block in _blocks)
                    steps.Add(block.ToJson());
                return steps;
            }
        }

        public void Complete(Dictionary<string, object> result)
        {
            lock (_lock)
            {
                CloseLast();
                _result = result;
                State = "done";
            }
        }

        public void Fail(string error)
        {
            lock (_lock)
            {
                _error = error;
                State = "failed";
            }
        }

        public void Cancelled(Dictionary<string, object> result)
        {
            lock (_lock)
            {
                _result = result;
                State = "cancelled";
            }
        }

        /// <summary>
        /// Ai.ashx?action=status cevabı. since: tarayıcının elindeki blok sayısı. Son blok hâlâ büyüyor olabileceği
        /// için bir önceki bloktan itibaren gönderilir ("offset" alanı tarayıcıya nereden değiştireceğini söyler).
        /// </summary>
        public Dictionary<string, object> Snapshot(int since)
        {
            lock (_lock)
            {
                int offset = Math.Max(0, Math.Min(since - 1, _blocks.Count));
                var blocks = new List<Dictionary<string, object>>();
                for (int i = offset; i < _blocks.Count; i++)
                    blocks.Add(_blocks[i].ToJson());
                var snapshot = new Dictionary<string, object>
                {
                    { "state", State }, { "offset", offset }, { "blocks", blocks }
                };
                if (_error != null) snapshot["error"] = _error;
                if (_result != null) snapshot["result"] = _result;
                return snapshot;
            }
        }
    }

    /// <summary>Süren ve yeni biten AI Chat turları (bellekte).</summary>
    public static class ChatJobs
    {
        /// <summary>Biten turun sonucu bu kadar süre sorgulanabilir; sonra silinir.</summary>
        private static readonly TimeSpan KeepFor = TimeSpan.FromMinutes(15);

        private static readonly ConcurrentDictionary<string, ChatJob> Jobs = new ConcurrentDictionary<string, ChatJob>();

        /// <summary>
        /// Turu arka planda başlatır. QueueBackgroundWorkItem, IIS uygulamayı kapatırken işin bitmesini kısa bir süre
        /// bekler ve iptal sinyali gönderir; agent bunu "Durdur" gibi değerlendirir.
        /// </summary>
        public static void Start(ChatJob job, Action work)
        {
            RemoveOld();
            Jobs[job.Id] = job;
            HostingEnvironment.QueueBackgroundWorkItem(token =>
            {
                using (token.Register(job.RequestCancel))
                {
                    try
                    {
                        work();
                    }
                    catch (Exception ex)
                    {
                        // Agent hataları kendisi yakalar; buraya düşen beklenmeyen bir hatadır
                        Log.Error("AI Chat turu beklenmeyen bir hatayla bitti", ex);
                        if (job.State == "running")
                            job.Fail("Beklenmeyen bir sunucu hatası oluştu. Tekrar deneyin.");
                    }
                }
            });
        }

        /// <summary>Turu bulur. Giriş yapmış kullanıcının turu yalnızca aynı hesaptan görülebilir.</summary>
        public static ChatJob Find(string id, int? userId)
        {
            ChatJob job;
            if (string.IsNullOrEmpty(id) || !Jobs.TryGetValue(id, out job))
                return null;
            return job.UserId == userId ? job : null;
        }

        /// <summary>Aynı kullanıcının (giriş yoksa aynı IP'nin) süren bir turu var mı (aynı anda yalnızca bir tur).</summary>
        public static bool HasRunning(int? userId, string ip)
        {
            foreach (ChatJob job in Jobs.Values)
            {
                if (job.State == "running" && job.UserId == userId && (userId.HasValue || job.OwnerIp == ip))
                    return true;
            }
            return false;
        }

        private static void RemoveOld()
        {
            DateTime limit = DateTime.UtcNow - KeepFor;
            foreach (KeyValuePair<string, ChatJob> pair in Jobs)
            {
                if (pair.Value.Created < limit && pair.Value.State != "running")
                {
                    ChatJob removed;
                    Jobs.TryRemove(pair.Key, out removed);
                }
            }
        }
    }
}
