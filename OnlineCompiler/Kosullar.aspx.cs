using System.Configuration;
using System.Web.UI;

namespace OnlineCompiler
{
    /// <summary>Kullanım koşulları. Site sahibi ve iletişim bilgisi Gizlilik sayfasıyla aynı web.config ayarlarından okunur.</summary>
    public partial class TermsPage : Page
    {
        protected string LastUpdated
        {
            get { return "12 Kasım 2026"; }
        }

        protected string Owner
        {
            get { return Setting("PrivacyOwner", "Online Compiler site yöneticisi"); }
        }

        protected string Contact
        {
            get { return Setting("PrivacyContact", "site yöneticisi"); }
        }

        private static string Setting(string key, string defaultValue)
        {
            string value = ConfigurationManager.AppSettings[key];
            return string.IsNullOrWhiteSpace(value) ? defaultValue : value.Trim();
        }
    }
}
