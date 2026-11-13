using System;
using System.Configuration;
using System.Web.UI;

namespace OnlineCompiler
{
    /// <summary>Gizlilik ve aydınlatma metni. Değişen bilgiler (veri sorumlusu, iletişim, süreler) web.config'ten okunur.</summary>
    public partial class PrivacyPage : Page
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

        protected string AiRetentionDays
        {
            get { return Setting("AiUsageRetentionDays", "90"); }
        }

        protected string LogRetentionDays
        {
            get { return Setting("LogRetentionDays", "30"); }
        }

        private static string Setting(string key, string defaultValue)
        {
            string value = ConfigurationManager.AppSettings[key];
            return string.IsNullOrWhiteSpace(value) ? defaultValue : value.Trim();
        }
    }
}
