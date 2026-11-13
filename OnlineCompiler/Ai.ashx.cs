using System;
using System.Collections;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web;
using System.Web.Script.Serialization;
using OnlineCompiler.Ai;
using OnlineCompiler.Core;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// AI Chat uç noktası (Scripts/chat.js kullanır). Hepsi POST + JSON:
    ///
    ///   ?action=quota          {fingerprint}                     → bütçe durumu ve seçilebilen modeller
    ///   ?action=conversations  {workspaceId}                     → workspace'in sohbetleri (giriş gerekli)
    ///   ?action=messages       {conversationId}                  → sohbetin mesajları (giriş gerekli)
    ///   ?action=delete         {conversationId}                  → sohbeti siler (giriş gerekli)
    ///   ?action=send           {workspaceId|null, conversationId|null, history (yalnızca misafir), languageId,
    ///                           activeFile, files, message, model, fingerprint}
    ///                                                            → {jobId, conversationId}; tur arka planda başlar
    ///   ?action=status         {jobId, since}                    → {state, offset, blocks, result|error}
    ///   ?action=cancel         {jobId}                           → turu durdurur
    ///   ?action=applied        {messageId, applied}              → önerilen değişiklik uygulandı/geri alındı
    ///
    /// Giriş yapmış kullanıcının sohbetleri veritabanında workspace'e bağlı saklanır (AiSohbetler, AiMesajlar).
    /// Misafirin workspace'i tarayıcıda olduğu için sohbeti de tarayıcıdadır; geçmişi her mesajla birlikte gönderir.
    ///
    /// Güvenlik:
    ///   - API anahtarı yalnızca sunucudadır (Secrets.config); tarayıcıya asla gönderilmez.
    ///   - Dil bilgisi veritabanından gelir; dosyalar WorkspaceRules ile doğrulanır. Agent'ın yazdığı dosyalar da.
    ///   - Agent'ın çalıştırdığı kod, "Çalıştır" ile aynı Docker sandbox'ında (CodeRunner) çalışır.
    ///   - CSRF: Workspace.ashx ile aynı kontrol (özel başlık + JSON + aynı Origin).
    ///   - Bütçe token'a göredir (bkz. Ai/AiModel.cs, AiCost): giriş yapmış kullanıcı son AiUserWindowHours saatte
    ///     AiUserBudget birim; misafir toplamda AiGuestBudget birim (IP, parmak izi veya cihaz çerezinden biri eşleşirse
    ///     ortak sayılır). Ayrıca dakikada AiRateLimitPerMinute mesaj ve kullanıcı başına aynı anda tek tur.
    ///   - Sohbet ve mesaj sorguları sahipliği Workspaces.UserId ile kontrol eder.
    /// </summary>
    public class AiHandler : IHttpHandler
    {
        private const int MaxBodyBytes = 512 * 1024;
        public const int MaxMessageLength = 4000;
        // Misafirin gönderdiği geçmiş için sınırlar
        private const int MaxGuestHistoryMessages = 60;
        private const int MaxGuestHistoryChars = 200000;

        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        public bool IsReusable
        {
            get { return false; }
        }

        public void ProcessRequest(HttpContext context)
        {
            context.Response.ContentType = "application/json";
            context.Response.Charset = "utf-8";
            context.Response.Cache.SetCacheability(HttpCacheability.NoCache);
            context.Response.Cache.SetNoStore();
            context.Response.SuppressFormsAuthenticationRedirect = true;

            if (!AiService.Enabled)
            {
                Fail(context, 503, "Yapay zekâ özelliği kapalı: sunucuda Gemini API anahtarı veya model ayarı yok.");
                return;
            }
            if (context.Request.HttpMethod != "POST" || !WorkspaceHandler.IsTrustedPost(context))
            {
                Fail(context, 403, "İstek reddedildi.");
                return;
            }

            Dictionary<string, object> body = ReadBody(context);
            if (body == null)
                return;   // ReadBody hatayı yazdı

            try
            {
                switch (context.Request.QueryString["action"])
                {
                    case "quota": Quota(context, body); break;
                    case "conversations": Conversations(context, body); break;
                    case "messages": Messages(context, body); break;
                    case "delete": DeleteConversation(context, body); break;
                    case "send": Send(context, body); break;
                    case "status": Status(context, body); break;
                    case "cancel": Cancel(context, body); break;
                    case "applied": Applied(context, body); break;
                    default: Fail(context, 400, "Bilinmeyen işlem."); break;
                }
            }
            catch (SqlException ex)
            {
                Log.Error("AI Chat veritabanı hatası", ex);
                Fail(context, 503, "Veritabanına bağlanılamadı.");
            }
        }

        // ------------------------------------------------------------------
        // Bütçe
        // ------------------------------------------------------------------

        /// <summary>Bütçe durumu ve modeller; hiçbir şey kaydetmez.</summary>
        private void Quota(HttpContext context, Dictionary<string, object> body)
        {
            AiQuota quota = AiQuota.FromRequest(context, Get(body, "fingerprint") as string);
            if (quota.ValidationError != null)
            {
                Fail(context, 400, quota.ValidationError);
                return;
            }
            Write(context, QuotaJson(quota, quota.GetStatus()));
        }

        private static Dictionary<string, object> QuotaJson(AiQuota quota, AiQuotaStatus status)
        {
            var models = new List<Dictionary<string, object>>();
            foreach (AiModel model in AiService.Models)
                models.Add(new Dictionary<string, object> { { "id", model.Id }, { "label", model.Label }, { "weight", model.Weight } });
            return new Dictionary<string, object>
            {
                { "loggedIn", quota.UserId.HasValue },
                { "budget", status.Budget },
                { "used", status.Used },
                { "percentUsed", status.PercentUsed },
                { "windowHours", quota.UserId.HasValue ? AiService.UserWindowHours : 0 },
                { "resetText", status.ResetSeconds > 0 ? AiQuota.FormatDuration(status.ResetSeconds) : null },
                { "message", status.Remaining > 0 ? null : quota.LimitMessage(status) },
                { "models", models }
            };
        }

        // ------------------------------------------------------------------
        // Sohbetler (giriş yapmış kullanıcı)
        // ------------------------------------------------------------------

        private void Conversations(HttpContext context, Dictionary<string, object> body)
        {
            int? userId = RequireUser(context);
            if (!userId.HasValue) return;
            int workspaceId;
            if (!int.TryParse(Convert.ToString(Get(body, "workspaceId"), CultureInfo.InvariantCulture), out workspaceId)
                || !ChatRepository.OwnsWorkspace(userId.Value, workspaceId))
            {
                Fail(context, 404, "Workspace bulunamadı.");
                return;
            }
            var list = new List<Dictionary<string, object>>();
            foreach (ChatConversation c in ChatRepository.List(userId.Value, workspaceId))
                list.Add(new Dictionary<string, object> { { "id", c.Id }, { "title", c.Title }, { "updated", IsoDate(c.Updated) } });
            Write(context, new Dictionary<string, object> { { "conversations", list } });
        }

        private void Messages(HttpContext context, Dictionary<string, object> body)
        {
            int? userId = RequireUser(context);
            if (!userId.HasValue) return;
            long id;
            if (!TryGetLong(body, "conversationId", out id) || ChatRepository.ConversationWorkspace(userId.Value, id) == null)
            {
                Fail(context, 404, "Sohbet bulunamadı.");
                return;
            }
            var list = new List<Dictionary<string, object>>();
            foreach (ChatMessage m in ChatRepository.Messages(userId.Value, id))
                list.Add(MessageJson(m));
            Write(context, new Dictionary<string, object> { { "messages", list } });
        }

        private void DeleteConversation(HttpContext context, Dictionary<string, object> body)
        {
            int? userId = RequireUser(context);
            if (!userId.HasValue) return;
            long id;
            if (!TryGetLong(body, "conversationId", out id) || !ChatRepository.Delete(userId.Value, id))
            {
                Fail(context, 404, "Sohbet bulunamadı.");
                return;
            }
            Write(context, new Dictionary<string, object> { { "ok", true } });
        }

        private void Applied(HttpContext context, Dictionary<string, object> body)
        {
            int? userId = RequireUser(context);
            if (!userId.HasValue) return;
            long id;
            if (!TryGetLong(body, "messageId", out id))
            {
                Fail(context, 400, "Geçersiz mesaj.");
                return;
            }
            ChatRepository.SetApplied(userId.Value, id, Get(body, "applied") is bool && (bool)Get(body, "applied"));
            Write(context, new Dictionary<string, object> { { "ok", true } });
        }

        // ------------------------------------------------------------------
        // Mesaj gönderme ve tur
        // ------------------------------------------------------------------

        private void Send(HttpContext context, Dictionary<string, object> body)
        {
            // 1) Dil ve dosyalar (yalnızca veritabanındaki diller; dosyalar çalıştırmadaki kurallarla)
            int languageId;
            LanguageInfo language = int.TryParse(Convert.ToString(Get(body, "languageId"), CultureInfo.InvariantCulture), out languageId)
                ? LanguageRepository.GetActiveById(languageId)
                : null;
            if (language == null)
            {
                Fail(context, 400, "Geçerli bir dil seçin.");
                return;
            }
            List<SourceFile> files = ReadFiles(Get(body, "files"));
            string error = WorkspaceRules.Validate(language, files);
            if (error != null)
            {
                Fail(context, 400, error);
                return;
            }
            string activeFile = Get(body, "activeFile") as string;
            if (files.Find(f => f.Name == activeFile) == null)
                activeFile = null;

            string message = ((Get(body, "message") as string) ?? "").Trim();
            if (message.Length == 0)
            {
                Fail(context, 400, "Bir mesaj yazın.");
                return;
            }
            if (message.Length > MaxMessageLength)
            {
                Fail(context, 400, "Mesaj en fazla " + MaxMessageLength + " karakter olabilir.");
                return;
            }
            AiModel model = AiService.FindModel(Get(body, "model") as string) ?? AiService.Models[0];

            // 2) Kimlik, aynı anda tek tur, dakikalık sınır ve bütçe
            AiQuota quota = AiQuota.FromRequest(context, Get(body, "fingerprint") as string);
            if (quota.ValidationError != null)
            {
                Fail(context, 400, quota.ValidationError);
                return;
            }
            string ip = ClientIp.Get(context.Request);
            if (ChatJobs.HasRunning(quota.UserId, ip))
            {
                Fail(context, 429, "Önceki mesajınızın cevabı hâlâ yazılıyor. Bitmesini bekleyin veya durdurun.");
                return;
            }
            TimeSpan retryAfter;
            if (!AiService.Limiter.TryAcquire(quota.UserId.HasValue ? "user:" + quota.UserId.Value : "ip:" + quota.Ip, out retryAfter))
            {
                Fail(context, 429, "Çok sık mesaj gönderdiniz. " + Math.Ceiling(retryAfter.TotalSeconds) + " saniye sonra tekrar deneyin.");
                return;
            }
            AiQuotaStatus status = quota.GetStatus();
            if (status.Remaining <= 0)
            {
                Fail(context, 429, quota.LimitMessage(status));
                return;
            }

            // 3) Sohbet ve geçmiş: giriş yapmışsa veritabanından, misafirse istekten
            List<ChatMessage> history;
            long? conversationId = null;
            if (quota.UserId.HasValue)
            {
                int workspaceId;
                if (!int.TryParse(Convert.ToString(Get(body, "workspaceId"), CultureInfo.InvariantCulture), out workspaceId)
                    || !ChatRepository.OwnsWorkspace(quota.UserId.Value, workspaceId))
                {
                    Fail(context, 400, "Workspace henüz kaydedilmedi. Birkaç saniye sonra tekrar deneyin.");
                    return;
                }
                long id;
                if (TryGetLong(body, "conversationId", out id))
                {
                    if (ChatRepository.ConversationWorkspace(quota.UserId.Value, id) != workspaceId)
                    {
                        Fail(context, 404, "Sohbet bulunamadı.");
                        return;
                    }
                    conversationId = id;
                    history = ChatRepository.Messages(quota.UserId.Value, id);
                }
                else
                {
                    conversationId = ChatRepository.Create(workspaceId, TitleFrom(message));
                    history = new List<ChatMessage>();
                }
                ChatRepository.AddMessage(conversationId.Value, new ChatMessage { Role = "user", Text = message });
            }
            else
            {
                history = ReadGuestHistory(Get(body, "history"), out error);
                if (error != null)
                {
                    Fail(context, 400, error);
                    return;
                }
            }

            // 4) Turu arka planda başlat; bitince model mesajı kaydedilir
            var job = new ChatJob(quota.UserId, ip);
            var agent = new ChatAgent(language, files, activeFile, message, history, model, quota, job);
            ChatJobs.Start(job, () =>
            {
                ChatMessage answer = agent.Run();
                long? messageId = null;
                if (conversationId.HasValue)
                    messageId = ChatRepository.AddMessage(conversationId.Value, answer);
                Dictionary<string, object> result = MessageJson(answer);
                result["id"] = messageId;
                result["quota"] = QuotaJson(quota, quota.GetStatus());
                if (job.CancelRequested) job.Cancelled(result);
                else job.Complete(result);
            });

            Write(context, new Dictionary<string, object>
            {
                { "jobId", job.Id },
                { "conversationId", conversationId }
            });
        }

        /// <summary>Turun yeni blokları (ve bittiyse sonucu).</summary>
        private void Status(HttpContext context, Dictionary<string, object> body)
        {
            ChatJob job = ChatJobs.Find(Get(body, "jobId") as string, CurrentUser.Id);
            if (job == null)
            {
                Fail(context, 404, "Cevap bulunamadı (sunucu yeniden başlamış olabilir).");
                return;
            }
            int since;
            int.TryParse(Convert.ToString(Get(body, "since"), CultureInfo.InvariantCulture), out since);
            Write(context, job.Snapshot(since));
        }

        private void Cancel(HttpContext context, Dictionary<string, object> body)
        {
            ChatJob job = ChatJobs.Find(Get(body, "jobId") as string, CurrentUser.Id);
            if (job != null)
                job.RequestCancel();
            Write(context, new Dictionary<string, object> { { "ok", true } });
        }

        // ------------------------------------------------------------------
        // Yardımcılar
        // ------------------------------------------------------------------

        private Dictionary<string, object> MessageJson(ChatMessage m)
        {
            return new Dictionary<string, object>
            {
                { "id", m.Id == 0 ? (long?)null : m.Id },
                { "role", m.Role },
                { "text", m.Text },
                { "thought", m.Thought },
                { "steps", string.IsNullOrEmpty(m.StepsJson) ? null : _json.DeserializeObject(m.StepsJson) },
                { "changes", string.IsNullOrEmpty(m.ChangesJson) ? null : _json.DeserializeObject(m.ChangesJson) },
                { "applied", m.Applied },
                { "model", m.Model },
                { "modelLabel", m.Model == null ? null : (AiService.FindModel(m.Model) != null ? AiService.FindModel(m.Model).Label : m.Model) },
                { "tokens", new Dictionary<string, object>
                    {
                        { "input", m.InputTokens }, { "output", m.OutputTokens }, { "thoughts", m.ThoughtTokens }, { "units", m.Units }
                    }
                },
                { "date", m.Date == default(DateTime) ? null : IsoDate(m.Date) }
            };
        }

        /// <summary>
        /// Misafirin gönderdiği geçmiş: [{role, text, changes:[{name,status}], applied}]. Yalnızca kendi bağlamını
        /// etkiler; yine de boyut sınırlanır (bütçeyi ve isteği şişirmesin).
        /// </summary>
        private List<ChatMessage> ReadGuestHistory(object value, out string error)
        {
            error = null;
            var list = new List<ChatMessage>();
            var array = value as ArrayList;
            if (array == null) return list;
            if (array.Count > MaxGuestHistoryMessages)
                array = array.GetRange(array.Count - MaxGuestHistoryMessages, MaxGuestHistoryMessages);
            int chars = 0;
            foreach (object item in array)
            {
                var entry = item as Dictionary<string, object>;
                string role = entry == null ? null : Get(entry, "role") as string;
                string text = entry == null ? null : Get(entry, "text") as string;
                if ((role != "user" && role != "model") || text == null)
                {
                    error = "Sohbet geçmişi geçersiz.";
                    return null;
                }
                chars += text.Length;
                if (chars > MaxGuestHistoryChars)
                {
                    error = "Sohbet geçmişi çok uzun; yeni bir sohbet başlatın.";
                    return null;
                }
                var message = new ChatMessage { Role = role, Text = text, Applied = Get(entry, "applied") as bool? };
                var changes = Get(entry, "changes") as ArrayList;
                if (role == "model" && changes != null && changes.Count > 0)
                {
                    var names = new List<Dictionary<string, object>>();
                    foreach (object c in changes)
                    {
                        var change = c as Dictionary<string, object>;
                        if (change != null)
                            names.Add(new Dictionary<string, object> { { "name", Get(change, "name") as string }, { "status", Get(change, "status") as string } });
                    }
                    message.ChangesJson = _json.Serialize(names);
                }
                list.Add(message);
            }
            return list;
        }

        private static string TitleFrom(string message)
        {
            string title = message.Replace("\r", " ").Replace("\n", " ").Trim();
            return title.Length <= 60 ? title : title.Substring(0, 59) + "…";
        }

        private int? RequireUser(HttpContext context)
        {
            int? userId = CurrentUser.Id;
            if (!userId.HasValue)
                Fail(context, 401, "Bu işlem için giriş yapın.");
            return userId;
        }

        private static bool TryGetLong(Dictionary<string, object> body, string key, out long value)
        {
            return long.TryParse(Convert.ToString(Get(body, key), CultureInfo.InvariantCulture), out value) && value > 0;
        }

        private static string IsoDate(DateTime utc)
        {
            return DateTime.SpecifyKind(utc, DateTimeKind.Utc).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
        }

        private static List<SourceFile> ReadFiles(object value)
        {
            var files = new List<SourceFile>();
            var array = value as ArrayList;
            if (array == null)
                return files;
            foreach (object item in array)
            {
                var file = item as Dictionary<string, object>;
                files.Add(file == null ? null : new SourceFile(Get(file, "name") as string, (Get(file, "content") as string) ?? ""));
            }
            return files;
        }

        private Dictionary<string, object> ReadBody(HttpContext context)
        {
            if (context.Request.ContentLength > MaxBodyBytes)
            {
                Fail(context, 413, "İstek çok büyük.");
                return null;
            }
            string text;
            using (var reader = new StreamReader(context.Request.InputStream, Encoding.UTF8))
                text = reader.ReadToEnd();
            try
            {
                var body = _json.Deserialize<Dictionary<string, object>>(text);
                if (body != null)
                    return body;
            }
            catch (ArgumentException) { }            // geçersiz JSON
            catch (InvalidOperationException) { }    // beklenmeyen JSON yapısı
            Fail(context, 400, "Geçersiz istek gövdesi.");
            return null;
        }

        private static object Get(Dictionary<string, object> dictionary, string key)
        {
            object value;
            return dictionary.TryGetValue(key, out value) ? value : null;
        }

        private void Write(HttpContext context, object value)
        {
            context.Response.Write(_json.Serialize(value));
        }

        private void Fail(HttpContext context, int status, string message)
        {
            context.Response.StatusCode = status;
            context.Response.TrySkipIisCustomErrors = true;
            Write(context, new Dictionary<string, object> { { "error", message } });
        }
    }
}
