using System;
using System.Configuration;
using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using System.Text;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// SMTP ile e-posta gönderimi (System.Net.Mail.SmtpClient; ek kütüphane yok).
    ///
    /// Ayarlar Secrets.config'ten okunur (sunucuda kurulum script'i yazar):
    ///   SmtpHost, SmtpPort (varsayılan 587), SmtpUser, SmtpPassword, SmtpFrom ("Ad &lt;adres&gt;" veya yalnızca adres),
    ///   SmtpEnableSsl (varsayılan true).
    /// SmtpClient yalnızca STARTTLS'i bilir (genelde 587 numaralı port); doğrudan SSL isteyen 465 numaralı port çalışmaz.
    /// SmtpHost veya SmtpFrom boşsa gönderim kapalıdır (Configured = false).
    /// </summary>
    public static class Mailer
    {
        private const int TimeoutMilliseconds = 15000;
        private const string DefaultDisplayName = "Online Compiler";

        public static bool Configured
        {
            get { return Setting("SmtpHost") != null && Setting("SmtpFrom") != null; }
        }

        /// <summary>Düz metin e-posta gönderir. Hata olursa (SmtpException vb.) çağırana fırlatır.</summary>
        public static void Send(string to, string subject, string body)
        {
            int port;
            if (!int.TryParse(Setting("SmtpPort"), out port) || port <= 0)
                port = 587;
            bool enableSsl = Setting("SmtpEnableSsl") == null || Setting("SmtpEnableSsl").ToLowerInvariant() != "false";

            var from = new MailAddress(Setting("SmtpFrom"));
            // Gönderen adı yoksa (yalnızca "info@ornek.com" girildiyse) site adı kullanılır; adsız gönderen spam puanını artırır
            if (string.IsNullOrWhiteSpace(from.DisplayName))
                from = new MailAddress(from.Address, DefaultDisplayName);

            using (var message = new MailMessage(from, new MailAddress(to)))
            using (var client = new SmtpClient(Setting("SmtpHost"), port))
            {
                // SmtpClient Message-ID başlığı eklemez; Gmail bu başlığı olmayan postaları reddeder (RFC 5322).
                // Kimlik: rastgele GUID + gönderen adresin alan adı (ör. <3f2a...@al2.dev>).
                message.Headers.Add("Message-ID", "<" + Guid.NewGuid().ToString("N") + "@" + from.Host + ">");
                // Otomatik gönderilmiş posta (RFC 3834): alıcı sunucular otomatik cevap (izin, tatil) göndermez
                message.Headers.Add("Auto-Submitted", "auto-generated");
                message.Subject = subject;
                message.Body = body;
                message.IsBodyHtml = false;
                message.SubjectEncoding = Encoding.UTF8;
                message.BodyEncoding = Encoding.UTF8;
                // Varsayılan base64 yerine quoted-printable: metin okunabilir kalır; bazı spam filtreleri base64 kodlu
                // düz metni şüpheli sayar
                message.BodyTransferEncoding = TransferEncoding.QuotedPrintable;

                client.EnableSsl = enableSsl;
                client.DeliveryMethod = SmtpDeliveryMethod.Network;
                client.Timeout = TimeoutMilliseconds;
                string user = Setting("SmtpUser");
                if (user != null)
                {
                    client.UseDefaultCredentials = false;
                    client.Credentials = new NetworkCredential(user, ConfigurationManager.AppSettings["SmtpPassword"] ?? "");
                }
                client.Send(message);
            }
        }

        private static string Setting(string key)
        {
            string value = ConfigurationManager.AppSettings[key];
            return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
        }
    }
}
