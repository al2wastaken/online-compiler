using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Web.Script.Serialization;

namespace OnlineCompiler.Ai
{
    /// <summary>
    /// Gemini'nin cevabı. Kod üretmede Code + Summary, anlatımda Text dolar. Error doluysa istek başarısız olmuştur.
    /// </summary>
    public class GeminiResult
    {
        public string Code { get; set; }
        public string Text { get; set; }
        public string Summary { get; set; }
        public string Model { get; set; }
        public string Error { get; set; }
    }

    /// <summary>
    /// Google Gemini API (generateContent) istemcisi.
    ///
    /// - Kod üretmede cevap serbest metin değil, JSON şemasıyla istenir: {"code": "...", "summary": "..."}.
    ///   Böylece kodu açıklamadan ayırmak için metin ayıklamak gerekmez.
    /// - Kod anlatımında (ExplainCode) cevap düz metindir (basit Markdown).
    /// - Modeller sırayla denenir: bir model yoğunluk (503), kota (429) veya geçici bir hata verirse
    ///   listedeki sıradaki modele geçilir. Anahtar hatası gibi kalıcı hatalarda hemen durulur.
    /// - API anahtarı URL'ye değil "x-goog-api-key" başlığına yazılır (sunucu kayıtlarına düşmesin).
    /// </summary>
    public class GeminiClient
    {
        private const string BaseUrl = "https://generativelanguage.googleapis.com/v1beta/models/";

        private readonly string _apiKey;
        private readonly string[] _models;
        private readonly int _timeoutMs;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        public GeminiClient(string apiKey, string[] models, int timeoutSeconds)
        {
            _apiKey = apiKey;
            _models = models;
            _timeoutMs = timeoutSeconds * 1000;
        }

        /// <summary>Kod üretir: cevap {"code","summary"} JSON'udur.</summary>
        public GeminiResult GenerateCode(string systemInstruction, string userPrompt)
        {
            return Send(systemInstruction, userPrompt, true);
        }

        /// <summary>Kodu anlatan düz metin (Markdown) üretir.</summary>
        public GeminiResult ExplainCode(string systemInstruction, string userPrompt)
        {
            return Send(systemInstruction, userPrompt, false);
        }

        private GeminiResult Send(string systemInstruction, string userPrompt, bool jsonAnswer)
        {
            string body = _json.Serialize(BuildRequest(systemInstruction, userPrompt, jsonAnswer));
            string lastError = "Yapay zekâ modeli yapılandırılmamış.";

            foreach (string model in _models)
            {
                bool tryNextModel;
                GeminiResult result = CallModel(model, body, jsonAnswer, out tryNextModel);
                if (result.Error == null || !tryNextModel)
                    return result;
                lastError = result.Error;   // geçici hata: sıradaki modeli dene
            }
            return new GeminiResult { Error = lastError };
        }

        private static Dictionary<string, object> BuildRequest(string systemInstruction, string userPrompt, bool jsonAnswer)
        {
            var request = new Dictionary<string, object>
            {
                { "systemInstruction", new Dictionary<string, object> { { "parts", new[] { Text(systemInstruction) } } } },
                { "contents", new[]
                    {
                        new Dictionary<string, object> { { "role", "user" }, { "parts", new[] { Text(userPrompt) } } }
                    }
                }
            };
            if (jsonAnswer)
            {
                request["generationConfig"] = new Dictionary<string, object>
                    {
                        { "responseMimeType", "application/json" },
                        { "responseSchema", new Dictionary<string, object>
                            {
                                { "type", "OBJECT" },
                                { "properties", new Dictionary<string, object>
                                    {
                                        { "code", new Dictionary<string, object> { { "type", "STRING" } } },
                                        { "summary", new Dictionary<string, object> { { "type", "STRING" } } }
                                    }
                                },
                                { "required", new[] { "code", "summary" } }
                            }
                        }
                    };
            }
            return request;
        }

        private static Dictionary<string, object> Text(string text)
        {
            return new Dictionary<string, object> { { "text", text } };
        }

        /// <summary>Tek bir modeli çağırır. tryNextModel: hata geçiciyse (başka model denenebilir) true.</summary>
        private GeminiResult CallModel(string model, string body, bool jsonAnswer, out bool tryNextModel)
        {
            tryNextModel = false;
            var request = (HttpWebRequest)WebRequest.Create(BaseUrl + Uri.EscapeDataString(model) + ":generateContent");
            request.Method = "POST";
            request.ContentType = "application/json; charset=utf-8";
            request.Headers["x-goog-api-key"] = _apiKey;
            request.Timeout = _timeoutMs;
            request.ReadWriteTimeout = _timeoutMs;

            int status;
            string responseText;
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(body);
                using (Stream stream = request.GetRequestStream())
                    stream.Write(bytes, 0, bytes.Length);

                using (var response = (HttpWebResponse)request.GetResponse())
                {
                    status = (int)response.StatusCode;
                    responseText = ReadAll(response);
                }
            }
            catch (WebException ex)
            {
                var response = ex.Response as HttpWebResponse;
                if (response == null)
                {
                    // Zaman aşımı veya ağ hatası
                    tryNextModel = true;
                    return Fail(ex.Status == WebExceptionStatus.Timeout
                        ? "Yapay zekâ zamanında cevap vermedi. Tekrar deneyin."
                        : "Yapay zekâ servisine bağlanılamadı (internet bağlantısını kontrol edin).");
                }
                using (response)
                {
                    status = (int)response.StatusCode;
                    responseText = ReadAll(response);
                }
            }

            if (status != 200)
                return DescribeHttpError(status, responseText, out tryNextModel);

            GeminiResult result = ParseResponse(responseText, jsonAnswer);
            result.Model = model;
            return result;
        }

        private static GeminiResult DescribeHttpError(int status, string responseText, out bool tryNextModel)
        {
            // 429: kota/dakika sınırı, 5xx: yoğunluk veya sunucu hatası, 404: model kaldırılmış
            tryNextModel = status == 429 || status == 404 || status >= 500;
            if (status == 429)
                return Fail("Yapay zekâ kullanım sınırına ulaşıldı. Biraz sonra tekrar deneyin.");
            if (status >= 500)
                return Fail("Yapay zekâ servisi şu an çok yoğun. Biraz sonra tekrar deneyin.");
            if (status == 404)
                return Fail("Yapay zekâ modeli bulunamadı (web.config'teki GeminiModels ayarını kontrol edin).");
            if (status == 401 || status == 403 || responseText.IndexOf("API_KEY", StringComparison.Ordinal) >= 0)
                return Fail("Gemini API anahtarı geçersiz veya yetkisiz (Secrets.config'teki GeminiApiKey).");
            return Fail("Yapay zekâ isteği reddedildi (HTTP " + status + ").");
        }

        /// <summary>generateContent cevabından {"code","summary"} JSON'unu (veya anlatım metnini) çıkarır.</summary>
        private GeminiResult ParseResponse(string responseText, bool jsonAnswer)
        {
            try
            {
                var root = _json.Deserialize<Dictionary<string, object>>(responseText);
                var candidates = Get(root, "candidates") as ArrayList;
                if (candidates == null || candidates.Count == 0)
                    return Fail("Yapay zekâ bu isteğe cevap vermedi (istek güvenlik filtresine takılmış olabilir).");

                var candidate = (Dictionary<string, object>)candidates[0];
                var content = Get(candidate, "content") as Dictionary<string, object>;
                var parts = content == null ? null : Get(content, "parts") as ArrayList;

                // "Düşünen" modeller düşünce parçaları da gönderebilir; yalnızca cevap metnini al
                var text = new StringBuilder();
                if (parts != null)
                {
                    foreach (Dictionary<string, object> part in parts)
                    {
                        if (Get(part, "thought") is bool && (bool)Get(part, "thought"))
                            continue;
                        text.Append(Get(part, "text") as string);
                    }
                }
                if (text.Length == 0)
                {
                    string reason = Get(candidate, "finishReason") as string;
                    return Fail("Yapay zekâ cevap üretmedi" + (reason == "SAFETY" ? " (güvenlik filtresi)." : "."));
                }

                if (!jsonAnswer)
                {
                    // Anlatım: cevap uzunluk sınırında kesildiyse kullanıcıya söylenir
                    string explanation = StripMarkdownFence(text.ToString()).Trim();
                    if (Get(candidate, "finishReason") as string == "MAX_TOKENS")
                        explanation += "\n\n_(Anlatım uzunluk sınırına ulaştığı için burada kesildi.)_";
                    return new GeminiResult { Text = explanation };
                }

                var answer = _json.Deserialize<Dictionary<string, object>>(text.ToString());
                string code = Get(answer, "code") as string;
                if (string.IsNullOrWhiteSpace(code))
                    return Fail("Yapay zekâ boş kod döndürdü. Yönergeyi daha açık yazıp tekrar deneyin.");

                return new GeminiResult
                {
                    Code = StripCodeFence(code),
                    Summary = (Get(answer, "summary") as string ?? "").Trim()
                };
            }
            catch (Exception ex) when (ex is ArgumentException || ex is InvalidOperationException || ex is InvalidCastException)
            {
                return Fail("Yapay zekânın cevabı okunamadı. Tekrar deneyin.");
            }
        }

        /// <summary>Model istenmediği halde kodu ```python ... ``` içine koyduysa çerçeveyi kaldırır.</summary>
        private static string StripCodeFence(string code)
        {
            string trimmed = code.Trim();
            if (!trimmed.StartsWith("```"))
                return code;
            int firstNewLine = trimmed.IndexOf('\n');
            int lastFence = trimmed.LastIndexOf("```", StringComparison.Ordinal);
            if (firstNewLine < 0 || lastFence <= firstNewLine)
                return code;
            return trimmed.Substring(firstNewLine + 1, lastFence - firstNewLine - 1);
        }

        /// <summary>Model anlatımın tamamını ```markdown ... ``` içine koyduysa çerçeveyi kaldırır.</summary>
        private static string StripMarkdownFence(string text)
        {
            string trimmed = text.Trim();
            if (trimmed.StartsWith("```markdown") || trimmed.StartsWith("```md"))
                return StripCodeFence(trimmed);
            return text;
        }

        private static string ReadAll(HttpWebResponse response)
        {
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                return reader.ReadToEnd();
        }

        private static object Get(Dictionary<string, object> dictionary, string key)
        {
            object value;
            return dictionary != null && dictionary.TryGetValue(key, out value) ? value : null;
        }

        private static GeminiResult Fail(string message)
        {
            return new GeminiResult { Error = message };
        }
    }
}
