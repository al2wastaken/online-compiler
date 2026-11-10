using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Web.Script.Serialization;
using System.Web.UI;
using OnlineCompiler.Core;
using OnlineCompiler.Data;
using OnlineCompiler.Security;

namespace OnlineCompiler
{
    /// <summary>
    /// Editör (çalışma alanı) sayfası. Sayfa tek seferde yüklenir; sonrasında her şey tarayıcıda olur:
    ///   - workspace ve dosya işlemleri: Scripts/workspaces.js
    ///       giriş yapılmışsa Workspace.ashx ile veritabanına, yapılmamışsa tarayıcıya (localStorage) kaydedilir
    ///   - çalıştırma: Scripts/terminal.js, Terminal.ashx'e WebSocket ile bağlanır
    /// Bu sınıf yalnızca dilleri, örnekleri ve sınırları sayfaya JSON olarak yazar.
    /// </summary>
    public partial class _Default : Page
    {
        /// <summary>Durum çubuğunda gösterilir.</summary>
        protected int InteractiveTimeoutSeconds
        {
            get { return RunnerService.Runner.Settings.InteractiveTimeoutSeconds; }
        }

        protected void Page_Load(object sender, EventArgs e)
        {
            var languages = new List<object>();
            var examples = new List<object>();
            try
            {
                foreach (LanguageInfo language in LanguageRepository.GetActive())
                {
                    languages.Add(new Dictionary<string, object>
                    {
                        { "id", language.Id },
                        { "name", language.Name },
                        { "fileName", language.FileName },
                        { "extensions", WorkspaceRules.AllowedExtensions(language) }
                    });
                    foreach (Example example in ExampleRepository.GetByLanguage(language.Id))
                    {
                        examples.Add(new Dictionary<string, object>
                        {
                            { "id", example.Id },
                            { "languageId", example.LanguageId },
                            { "title", example.Title },
                            { "code", example.Code },
                            { "inputHint", InputHint(example) }
                        });
                    }
                }
                if (languages.Count == 0)
                    ShowError("Veritabanında aktif dil yok. Database\\02_seed.sql scriptini çalıştırın.");
            }
            catch (SqlException)
            {
                ShowError("Veritabanına bağlanılamadı. web.config'teki 'OnlineCompilerDb' bağlantı dizesini ve " +
                          "Database klasöründeki scriptlerin çalıştırıldığını kontrol edin.");
            }

            int? userId = CurrentUser.Id;
            var data = new Dictionary<string, object>
            {
                { "languages", languages },
                { "examples", examples },
                { "user", userId.HasValue ? (object)new Dictionary<string, object> { { "id", userId.Value }, { "name", CurrentUser.Name } } : null },
                { "apiUrl", ResolveUrl("~/Workspace.ashx") },
                // Yapay zekâ ile kod üretme (Scripts/ai.js). Anahtar tanımlı değilse düğme gösterilmez.
                { "ai", new Dictionary<string, object>
                    {
                        { "enabled", Ai.AiService.Enabled },
                        { "url", ResolveUrl("~/Ai.ashx") },
                        { "loginUrl", ResolveUrl("~/Login") },
                        { "registerUrl", ResolveUrl("~/Register") },
                        { "maxPrompt", AiHandler.MaxPromptLength },
                        { "maxFocus", AiHandler.MaxFocusLength }
                    }
                },
                { "limits", new Dictionary<string, object>
                    {
                        { "maxFiles", WorkspaceRules.MaxFiles },
                        { "maxTotalBytes", WorkspaceRules.MaxTotalBytes },
                        { "maxWorkspaces", WorkspaceRepository.MaxWorkspacesPerUser },
                        { "maxWorkspaceName", WorkspaceRules.MaxWorkspaceNameLength },
                        { "fileNamePattern", WorkspaceRules.FileNamePattern }
                    }
                }
            };

            // "<" karakteri < olarak yazılır: örnek kodlarda "</script>" olsa bile script bloğu kapanmaz
            AppDataJson.Text = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }
                .Serialize(data).Replace("<", "\\u003c");

            LoginRequiredPanel.Visible = !userId.HasValue;
        }

        /// <summary>Örnek girdi bekliyorsa terminale ne yazılabileceğini söyleyen ipucu.</summary>
        private static string InputHint(Example example)
        {
            if (string.IsNullOrWhiteSpace(example.Stdin))
                return "";
            string lines = example.Stdin.Replace("\r\n", "\n").Trim().Replace("\n", " ⏎ ");
            return "Bu örnek girdi bekler; çalıştırınca terminale örneğin şunu yazabilirsiniz: " + lines;
        }

        private void ShowError(string message)
        {
            ErrorPanel.Visible = true;
            ErrorText.Text = message;
        }
    }
}
