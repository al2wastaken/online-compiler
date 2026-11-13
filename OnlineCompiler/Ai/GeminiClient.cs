using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Web.Script.Serialization;

namespace OnlineCompiler.Ai
{
    /// <summary>Akışlı bir Gemini çağrısının sonucu.</summary>
    public class GeminiResult
    {
        /// <summary>
        /// Modelin cevabındaki parçalar, akıştaki küçük parçalar birleştirilmiş olarak. Araç çağrısı olan turlarda
        /// bu parçalar (düşünce imzaları dahil) bir sonraki isteğe AYNEN geri gönderilmelidir.
        /// </summary>
        public List<Dictionary<string, object>> Parts { get; } = new List<Dictionary<string, object>>();

        /// <summary>Modelin istediği araç çağrıları (functionCall nesneleri: name, args, id).</summary>
        public List<Dictionary<string, object>> FunctionCalls { get; } = new List<Dictionary<string, object>>();

        public AiTokens Tokens { get; } = new AiTokens();
        public string FinishReason { get; set; }

        /// <summary>Doluysa çağrı başarısız olmuştur.</summary>
        public string Error { get; set; }
        /// <summary>Hata geçiciyse (yoğunluk, kota, zaman aşımı) başka bir modelle denenebilir.</summary>
        public bool Retryable { get; set; }
    }

    /// <summary>
    /// Google Gemini API istemcisi (streamGenerateContent, Server-Sent Events).
    ///
    /// - Cevap parça parça gelir; her metin parçası geldikçe onDelta çağrılır. Böylece tarayıcı modelin düşünmesini
    ///   ve cevabını yazılırken görür. Düşünme özeti parçaları "thought": true ile işaretlidir.
    /// - Araç çağrıları (functionCall) ve düşünce imzaları (thoughtSignature) Parts listesinde saklanır.
    /// - API anahtarı URL'ye değil "x-goog-api-key" başlığına yazılır (sunucu kayıtlarına düşmesin).
    /// - Model seçimi ve yedek modele geçiş çağıranın (ChatAgent) işidir.
    /// </summary>
    public class GeminiClient
    {
        private const string BaseUrl = "https://generativelanguage.googleapis.com/v1beta/models/";

        private readonly string _apiKey;
        private readonly int _timeoutMs;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        public GeminiClient(string apiKey, int timeoutSeconds)
        {
            _apiKey = apiKey;
            _timeoutMs = timeoutSeconds * 1000;
        }

        /// <summary>
        /// İsteği gönderir ve cevabı akış olarak okur. onDelta(isThought, metin): her yeni metin parçasında çağrılır.
        /// isCancelled true dönerse okuma durdurulur (sonuçta Error dolar). İstisna fırlatmaz.
        /// </summary>
        public GeminiResult Stream(string model, Dictionary<string, object> request,
            Action<bool, string> onDelta, Func<bool> isCancelled)
        {
            var result = new GeminiResult();
            var http = (HttpWebRequest)WebRequest.Create(BaseUrl + Uri.EscapeDataString(model) + ":streamGenerateContent?alt=sse");
            http.Method = "POST";
            http.ContentType = "application/json; charset=utf-8";
            http.Headers["x-goog-api-key"] = _apiKey;
            http.Timeout = _timeoutMs;              // ilk cevaba kadar
            http.ReadWriteTimeout = _timeoutMs;     // iki parça arasında en fazla bekleme

            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(_json.Serialize(request));
                using (Stream stream = http.GetRequestStream())
                    stream.Write(bytes, 0, bytes.Length);

                using (var response = (HttpWebResponse)http.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                {
                    string line;
                    while ((line = reader.ReadLine()) != null)
                    {
                        if (isCancelled())
                        {
                            http.Abort();
                            result.Error = "Durduruldu.";
                            return result;
                        }
                        if (!line.StartsWith("data:", StringComparison.Ordinal))
                            continue;
                        string error = ReadChunk(line.Substring(5).Trim(), result, onDelta);
                        if (error != null)
                        {
                            result.Error = error;
                            result.Retryable = true;
                            return result;
                        }
                    }
                }
            }
            catch (WebException ex)
            {
                var response = ex.Response as HttpWebResponse;
                if (response == null)
                {
                    result.Retryable = true;
                    result.Error = ex.Status == WebExceptionStatus.Timeout
                        ? "Yapay zekâ zamanında cevap vermedi."
                        : ex.Status == WebExceptionStatus.RequestCanceled
                            ? "Durduruldu."
                            : "Yapay zekâ servisine bağlanılamadı (internet bağlantısını kontrol edin).";
                    return result;
                }
                using (response)
                using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                {
                    string text = reader.ReadToEnd();
                    DescribeHttpError((int)response.StatusCode, text, result);
                    // Sebebi günlüğe yaz (Google'ın mesajı; anahtar URL'de olmadığı için günlüğe düşmez)
                    Log.Info("Gemini " + model + " HTTP " + (int)response.StatusCode + ": " +
                             (text.Length > 400 ? text.Substring(0, 400) : text).Replace("\n", " "));
                }
                return result;
            }
            catch (IOException)
            {
                result.Retryable = true;
                result.Error = "Yapay zekâ bağlantısı yarıda kesildi.";
                return result;
            }

            if (result.Parts.Count == 0)
            {
                result.Error = result.FinishReason == "SAFETY" || result.FinishReason == "PROHIBITED_CONTENT"
                    ? "Yapay zekâ bu isteğe cevap vermedi (güvenlik filtresi)."
                    : "Yapay zekâ cevap üretmedi.";
            }
            return result;
        }

        /// <summary>Akıştaki bir JSON parçasını sonuca ekler. Parçada hata varsa mesajını döndürür.</summary>
        private string ReadChunk(string json, GeminiResult result, Action<bool, string> onDelta)
        {
            Dictionary<string, object> chunk;
            try { chunk = _json.Deserialize<Dictionary<string, object>>(json); }
            catch (ArgumentException) { return null; }      // bozuk satır: atla
            if (chunk == null) return null;

            var error = Get(chunk, "error") as Dictionary<string, object>;
            if (error != null)
                return "Yapay zekâ servisi hata verdi: " + (Get(error, "message") as string ?? "bilinmeyen hata");

            // usageMetadata her parçada o ana kadarki toplamı verir; son gelen geçerlidir
            var usage = Get(chunk, "usageMetadata") as Dictionary<string, object>;
            if (usage != null)
            {
                result.Tokens.Input = ToInt(Get(usage, "promptTokenCount"));
                result.Tokens.Cached = ToInt(Get(usage, "cachedContentTokenCount"));
                result.Tokens.Output = ToInt(Get(usage, "candidatesTokenCount"));
                result.Tokens.Thoughts = ToInt(Get(usage, "thoughtsTokenCount"));
            }

            var candidates = Get(chunk, "candidates") as ArrayList;
            if (candidates == null || candidates.Count == 0) return null;
            var candidate = candidates[0] as Dictionary<string, object>;
            string finish = Get(candidate, "finishReason") as string;
            if (finish != null) result.FinishReason = finish;

            var content = Get(candidate, "content") as Dictionary<string, object>;
            var parts = Get(content, "parts") as ArrayList;
            if (parts == null) return null;

            foreach (object item in parts)
            {
                var part = item as Dictionary<string, object>;
                if (part == null) continue;
                string signature = Get(part, "thoughtSignature") as string;

                var call = Get(part, "functionCall") as Dictionary<string, object>;
                if (call != null)
                {
                    result.Parts.Add(part);           // imzasıyla birlikte aynen saklanır
                    result.FunctionCalls.Add(call);
                    continue;
                }

                string text = Get(part, "text") as string;
                if (text == null && signature == null) continue;
                bool thought = IsThought(part);

                // Aynı türden art arda gelen metinler tek parçada birleşir (imzalı parça kapanmış sayılır)
                Dictionary<string, object> last = result.Parts.Count > 0 ? result.Parts[result.Parts.Count - 1] : null;
                bool appendToLast = last != null && last.ContainsKey("text") && !last.ContainsKey("thoughtSignature")
                    && IsThought(last) == thought;
                if (appendToLast)
                {
                    last["text"] = (string)last["text"] + (text ?? "");
                }
                else
                {
                    last = new Dictionary<string, object> { { "text", text ?? "" } };
                    if (thought) last["thought"] = true;
                    result.Parts.Add(last);
                }
                if (signature != null) last["thoughtSignature"] = signature;
                if (!string.IsNullOrEmpty(text)) onDelta(thought, text);
            }
            return null;
        }

        private static bool IsThought(Dictionary<string, object> part)
        {
            object value = Get(part, "thought");
            return value is bool && (bool)value;
        }

        private static void DescribeHttpError(int status, string responseText, GeminiResult result)
        {
            // 429: kota/dakika sınırı, 5xx: yoğunluk veya sunucu hatası, 404: model kaldırılmış
            result.Retryable = status == 429 || status == 404 || status >= 500;
            if (status == 429)
                result.Error = "Bu modelin Gemini kullanım sınırı doldu.";
            else if (status >= 500)
                result.Error = "Bu model şu an çok yoğun.";
            else if (status == 404)
                result.Error = "Yapay zekâ modeli bulunamadı (web.config'teki AiModels ayarını kontrol edin).";
            else if (status == 401 || status == 403 || responseText.IndexOf("API_KEY", StringComparison.Ordinal) >= 0)
                result.Error = "Gemini API anahtarı geçersiz veya yetkisiz (Secrets.config'teki GeminiApiKey).";
            else
                result.Error = "Yapay zekâ isteği reddedildi (HTTP " + status + ").";
        }

        private static int ToInt(object value)
        {
            return value is int ? (int)value : 0;
        }

        private static object Get(Dictionary<string, object> dictionary, string key)
        {
            object value;
            return dictionary != null && dictionary.TryGetValue(key, out value) ? value : null;
        }
    }
}
