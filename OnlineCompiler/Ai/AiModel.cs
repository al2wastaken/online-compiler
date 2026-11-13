using System;
using System.Collections.Generic;
using System.Globalization;

namespace OnlineCompiler.Ai
{
    /// <summary>
    /// Bir Gemini modeli ve sitenin o model için uyduğu sınırlar (AiModels ayarından).
    ///
    /// Gemini API'nin ücretsiz katmanında her modelin PROJE başına sınırları vardır: dakikada istek (RPM), dakikada
    /// girdi tokeni (TPM) ve günde istek (RPD, Pasifik saatiyle gece yarısı sıfırlanır). Bu sınırlar aşılırsa Google 429
    /// döndürür ve site herkes için durur. Site bu yüzden sınırları kendisi de sayar:
    ///   - RPM ve TPM bellekte (son 60 saniye),
    ///   - RPD veritabanında (AiUsage tablosunda o modelin bugünkü satır sayısı).
    /// Sınıra gelen model "dolu" sayılır; AI Chat sıradaki modele geçer.
    ///
    /// Ayar biçimi (modeller ";" ile ayrılır):  kimlik|görünen ad|maliyet ağırlığı|RPM|TPM|RPD
    /// </summary>
    public class AiModel
    {
        public string Id { get; private set; }
        public string Label { get; private set; }
        /// <summary>Bütçe birimi çarpanı: ucuz/küçük model daha az birim harcar (bkz. AiCost).</summary>
        public double Weight { get; private set; }
        public int RequestsPerMinute { get; private set; }
        public int TokensPerMinute { get; private set; }
        public int RequestsPerDay { get; private set; }

        // Son 60 saniyedeki istekler: (zaman, girdi tokeni)
        private readonly Queue<KeyValuePair<DateTime, int>> _recent = new Queue<KeyValuePair<DateTime, int>>();
        private readonly object _lock = new object();

        /// <summary>
        /// Dakikalık sınırlara göre şimdi bir istek gönderilebilir mi? estimatedTokens: gönderilecek girdinin tahmini.
        /// Gönderilemiyorsa waitSeconds kaç saniye sonra yer açılacağını söyler.
        /// </summary>
        public bool CanSendNow(int estimatedTokens, out int waitSeconds)
        {
            lock (_lock)
            {
                Trim();
                int tokens = 0;
                foreach (var item in _recent) tokens += item.Value;
                bool ok = _recent.Count < RequestsPerMinute && tokens + estimatedTokens <= TokensPerMinute;
                waitSeconds = ok || _recent.Count == 0
                    ? 0
                    : Math.Max(1, (int)Math.Ceiling(60 - (DateTime.UtcNow - _recent.Peek().Key).TotalSeconds));
                return ok;
            }
        }

        /// <summary>Gönderilen bir isteği dakikalık sayaca ekler (gerçek girdi tokeniyle).</summary>
        public void Record(int inputTokens)
        {
            lock (_lock)
            {
                Trim();
                _recent.Enqueue(new KeyValuePair<DateTime, int>(DateTime.UtcNow, Math.Max(0, inputTokens)));
            }
        }

        private void Trim()
        {
            DateTime limit = DateTime.UtcNow.AddSeconds(-60);
            while (_recent.Count > 0 && _recent.Peek().Key < limit)
                _recent.Dequeue();
        }

        public static List<AiModel> Parse(string setting)
        {
            var models = new List<AiModel>();
            foreach (string item in (setting ?? "").Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string[] p = item.Split('|');
                if (p.Length != 6) continue;
                double weight;
                int rpm, tpm, rpd;
                if (!double.TryParse(p[2].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out weight)
                    || !int.TryParse(p[3].Trim(), out rpm) || !int.TryParse(p[4].Trim(), out tpm)
                    || !int.TryParse(p[5].Trim(), out rpd) || p[0].Trim().Length == 0)
                    continue;
                models.Add(new AiModel
                {
                    Id = p[0].Trim(),
                    Label = p[1].Trim(),
                    Weight = weight,
                    RequestsPerMinute = rpm,
                    TokensPerMinute = tpm,
                    RequestsPerDay = rpd
                });
            }
            return models;
        }
    }

    /// <summary>Bir Gemini çağrısının token sayıları (cevaptaki usageMetadata).</summary>
    public class AiTokens
    {
        public int Input { get; set; }      // promptTokenCount (önbellekten gelenler dahil)
        public int Cached { get; set; }     // cachedContentTokenCount
        public int Output { get; set; }     // candidatesTokenCount
        public int Thoughts { get; set; }   // thoughtsTokenCount

        public void Add(AiTokens other)
        {
            Input += other.Input;
            Cached += other.Cached;
            Output += other.Output;
            Thoughts += other.Thoughts;
        }
    }

    /// <summary>
    /// Token sayılarını bütçe birimine çevirir. Gemini'nin ücretli fiyatlarındaki oranlar örnek alınmıştır:
    ///   - çıktı ve düşünme tokeni, girdi tokeninden ~5 kat pahalıdır,
    ///   - önbellekten gelen girdi (aynı workspace'in tekrar gönderilmesi) normal girdinin ~%25'i sayılır,
    ///   - sonuç modelin ağırlığıyla çarpılır (Flash-Lite, Flash'tan ucuzdur).
    /// Ücretsiz katmanda para ödenmese de birim, kullanıcının sitenin ortak Gemini sınırlarından aldığı payı ölçer.
    /// </summary>
    public static class AiCost
    {
        public const double OutputWeight = 5.0;
        public const double CachedWeight = 0.25;

        public static int Units(AiTokens tokens, AiModel model)
        {
            int fresh = Math.Max(0, tokens.Input - tokens.Cached);
            double raw = fresh + tokens.Cached * CachedWeight + (tokens.Output + tokens.Thoughts) * OutputWeight;
            return (int)Math.Ceiling(raw * (model == null ? 1.0 : model.Weight));
        }
    }
}
