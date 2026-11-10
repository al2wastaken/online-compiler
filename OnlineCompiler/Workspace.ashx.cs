using System;
using System.Collections;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Globalization;
using System.IO;
using System.Text;
using System.Web;
using System.Web.Script.Serialization;
using OnlineCompiler.Core;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// Giriş yapmış kullanıcının workspace'lerini veritabanına kaydeden JSON uç noktası (Scripts/workspaces.js kullanır).
    ///
    ///   GET  Workspace.ashx?action=list      → {"workspaces":[{id,name,languageId,activeFile,updated,files:[{name,content}]}]}
    ///   POST Workspace.ashx?action=save      gövde: {id|null,name,languageId,activeFile,files:[...],explanation:{text,created,codeHash}|null}
    ///                                        → {"id":..}
    ///   POST Workspace.ashx?action=delete    gövde: {id} → {"ok":true}
    /// Hata durumunda {"error":"mesaj"} ve uygun HTTP durum kodu döner.
    ///
    /// Güvenlik:
    ///   - Giriş zorunlu; her sorgu UserId ile sınırlıdır (başkasının workspace'i görülemez/değiştirilemez).
    ///   - CSRF: POST isteklerinde "X-OC-Request: 1" başlığı ve JSON gövde zorunludur. Başka bir site bu
    ///     başlığı CORS izni olmadan ekleyemez; Origin başlığı varsa sitenin kendisi olmalıdır.
    ///   - Dosya adları, uzantılar, dosya sayısı ve toplam boyut WorkspaceRules ile doğrulanır.
    /// </summary>
    public class WorkspaceHandler : IHttpHandler
    {
        private const int MaxBodyBytes = 512 * 1024;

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
            // Forms Authentication 401'i giriş sayfasına yönlendirmeye çevirmesin: bu bir JSON uç noktası
            context.Response.SuppressFormsAuthenticationRedirect = true;

            int? userId = CurrentUser.Id;
            if (!userId.HasValue)
            {
                Fail(context, 401, "Workspace'leri buluta kaydetmek için giriş yapın.");
                return;
            }

            string action = context.Request.QueryString["action"] ?? "";
            try
            {
                if (context.Request.HttpMethod == "GET" && action == "list")
                {
                    List(context, userId.Value);
                    return;
                }
                if (context.Request.HttpMethod != "POST")
                {
                    Fail(context, 405, "Geçersiz istek.");
                    return;
                }
                if (!IsTrustedPost(context))
                {
                    Fail(context, 403, "İstek reddedildi.");
                    return;
                }

                Dictionary<string, object> body = ReadBody(context);
                if (body == null)
                    return;   // ReadBody hatayı yazdı

                if (action == "save")
                    Save(context, userId.Value, body);
                else if (action == "delete")
                    Delete(context, userId.Value, body);
                else
                    Fail(context, 400, "Geçersiz işlem.");
            }
            catch (SqlException)
            {
                Fail(context, 503, "Veritabanına bağlanılamadı. Değişiklikler kaydedilemedi.");
            }
        }

        private void List(HttpContext context, int userId)
        {
            var result = new List<object>();
            foreach (WorkspaceData workspace in WorkspaceRepository.GetAll(userId))
                result.Add(ToJson(workspace));
            Write(context, new Dictionary<string, object> { { "workspaces", result } });
        }

        private void Save(HttpContext context, int userId, Dictionary<string, object> body)
        {
            // Dil bilgisi yalnızca veritabanından gelir; tarayıcıdan sadece Id alınır
            int languageId;
            if (!int.TryParse(Convert.ToString(Get(body, "languageId")), out languageId))
            {
                Fail(context, 400, "Geçerli bir dil seçin.");
                return;
            }
            LanguageInfo language = LanguageRepository.GetActiveById(languageId);
            if (language == null)
            {
                Fail(context, 400, "Geçerli bir dil seçin.");
                return;
            }

            string name = CleanName(Get(body, "name") as string);
            if (name == null)
            {
                Fail(context, 400, "Workspace adı 1-" + WorkspaceRules.MaxWorkspaceNameLength + " karakter olmalı.");
                return;
            }

            List<SourceFile> files = ReadFiles(Get(body, "files"));
            string error = WorkspaceRules.Validate(language, files);
            if (error != null)
            {
                Fail(context, 400, error);
                return;
            }

            // Aktif dosya listede yoksa ana dosya kullanılır
            string activeFile = Get(body, "activeFile") as string;
            if (files.Find(f => f.Name == activeFile) == null)
                activeFile = language.FileName;

            var workspace = new WorkspaceData
            {
                Name = name,
                LanguageId = language.Id,
                ActiveFile = activeFile,
                Files = files
            };
            if (!ReadExplanation(Get(body, "explanation"), workspace))
            {
                Fail(context, 400, "Anlatım geçersiz veya çok uzun (en fazla " + AiHandler.MaxExplanationLength + " karakter).");
                return;
            }

            int id;
            object idValue = Get(body, "id");
            if (idValue == null)
            {
                if (WorkspaceRepository.Count(userId) >= WorkspaceRepository.MaxWorkspacesPerUser)
                {
                    Fail(context, 400, "En fazla " + WorkspaceRepository.MaxWorkspacesPerUser + " workspace oluşturabilirsiniz.");
                    return;
                }
                workspace.Id = WorkspaceRepository.Create(userId, workspace);
            }
            else if (int.TryParse(Convert.ToString(idValue), out id))
            {
                workspace.Id = id;
                if (!WorkspaceRepository.Update(userId, workspace))
                {
                    Fail(context, 404, "Workspace bulunamadı (silinmiş olabilir).");
                    return;
                }
            }
            else
            {
                Fail(context, 400, "Geçersiz workspace.");
                return;
            }

            Write(context, new Dictionary<string, object> { { "id", workspace.Id } });
        }

        private void Delete(HttpContext context, int userId, Dictionary<string, object> body)
        {
            int id;
            if (!int.TryParse(Convert.ToString(Get(body, "id")), out id))
            {
                Fail(context, 400, "Geçersiz workspace.");
                return;
            }
            WorkspaceRepository.Delete(userId, id);   // zaten silinmişse de sonuç aynı
            Write(context, new Dictionary<string, object> { { "ok", true } });
        }

        // ------------------------------------------------------------------
        // Yardımcılar
        // ------------------------------------------------------------------

        /// <summary>CSRF koruması: özel başlık, JSON içerik türü ve (varsa) aynı Origin. Ai.ashx de kullanır.</summary>
        internal static bool IsTrustedPost(HttpContext context)
        {
            if (context.Request.Headers["X-OC-Request"] != "1")
                return false;
            string contentType = context.Request.ContentType ?? "";
            if (!contentType.StartsWith("application/json", StringComparison.OrdinalIgnoreCase))
                return false;
            string origin = context.Request.Headers["Origin"];
            string expected = context.Request.Url.GetLeftPart(UriPartial.Authority);
            return string.IsNullOrEmpty(origin) || string.Equals(origin, expected, StringComparison.OrdinalIgnoreCase);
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
            catch (ArgumentException)
            {
                // geçersiz JSON
            }
            catch (InvalidOperationException)
            {
                // beklenmeyen JSON yapısı
            }
            Fail(context, 400, "Geçersiz istek gövdesi.");
            return null;
        }

        /// <summary>JSON'daki files dizisini SourceFile listesine çevirir (biçim hatalıysa boş eleman = null).</summary>
        private static List<SourceFile> ReadFiles(object value)
        {
            var files = new List<SourceFile>();
            var array = value as ArrayList;
            if (array == null)
                return files;
            foreach (object item in array)
            {
                var file = item as Dictionary<string, object>;
                if (file == null)
                {
                    files.Add(null);
                    continue;
                }
                files.Add(new SourceFile(Get(file, "name") as string, (Get(file, "content") as string) ?? ""));
            }
            return files;
        }

        /// <summary>
        /// Yapay zekâ anlatımını okur: {"text":"...","created":"2026-11-06T20:15:00Z","codeHash":"a1b2c3d4"} veya null.
        /// Anlatım yalnızca kullanıcının kendi notudur; sayfada her zaman metin olarak (HTML değil) gösterilir.
        /// Biçim hatalıysa false döner.
        /// </summary>
        private static bool ReadExplanation(object value, WorkspaceData workspace)
        {
            if (value == null)
                return true;   // anlatım yok
            var explanation = value as Dictionary<string, object>;
            if (explanation == null)
                return false;

            string text = Get(explanation, "text") as string;
            if (string.IsNullOrWhiteSpace(text) || text.Length > AiHandler.MaxExplanationLength)
                return false;

            DateTime created;
            DateTime? date = null;
            if (DateTime.TryParse(Get(explanation, "created") as string, CultureInfo.InvariantCulture,
                                  DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out created))
                date = created;

            // Özet tarayıcının hesapladığı kısa bir onaltılık metindir; başka bir şeyse saklanmaz
            string hash = Get(explanation, "codeHash") as string;
            if (hash != null && (hash.Length > 16 || !IsHex(hash)))
                hash = null;

            workspace.Explanation = text.Replace("\r\n", "\n");
            workspace.ExplanationDate = date;
            workspace.ExplanationCodeHash = hash;
            return true;
        }

        private static bool IsHex(string text)
        {
            foreach (char c in text)
            {
                if (!Uri.IsHexDigit(c))
                    return false;
            }
            return true;
        }

        /// <summary>Workspace adını temizler: baştaki/sondaki boşluklar ve kontrol karakterleri. Geçersizse null.</summary>
        private static string CleanName(string name)
        {
            if (name == null)
                return null;
            var builder = new StringBuilder();
            foreach (char c in name.Trim())
            {
                if (!char.IsControl(c))
                    builder.Append(c);
            }
            string clean = builder.ToString().Trim();
            return clean.Length == 0 || clean.Length > WorkspaceRules.MaxWorkspaceNameLength ? null : clean;
        }

        private static Dictionary<string, object> ToJson(WorkspaceData workspace)
        {
            var files = new List<object>();
            foreach (SourceFile file in workspace.Files)
                files.Add(new Dictionary<string, object> { { "name", file.Name }, { "content", file.Content } });
            return new Dictionary<string, object>
            {
                { "id", workspace.Id },
                { "name", workspace.Name },
                { "languageId", workspace.LanguageId },
                { "activeFile", workspace.ActiveFile },
                { "files", files },
                { "explanation", workspace.Explanation == null ? null : new Dictionary<string, object>
                    {
                        { "text", workspace.Explanation },
                        { "created", workspace.ExplanationDate.HasValue
                            ? workspace.ExplanationDate.Value.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture)
                            : null },
                        { "codeHash", workspace.ExplanationCodeHash }
                    }
                }
            };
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
