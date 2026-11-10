using System;
using System.Collections.Generic;
using System.Configuration;
using System.Net;
using System.Web;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// İsteği yapan kullanıcının gerçek IP adresi (hız sınırları ve AI kotası bunu kullanır).
    ///
    /// Site Cloudflare arkasındayken sunucuya gelen bağlantının adresi (UserHostAddress) Cloudflare'ındır; kullanıcının
    /// adresi "CF-Connecting-IP" başlığındadır. Bu başlığı herkes sahte olarak gönderebileceği için YALNIZCA bağlantı
    /// gerçekten güvenilen bir vekil sunucudan (Cloudflare'ın IP aralıklarından) geliyorsa okunur. Aksi halde bağlantının
    /// kendi adresi kullanılır.
    ///
    /// web.config: TrustedProxies = "" (geliştirme: başlık hiç okunmaz) | "cloudflare" | "cloudflare,10.0.0.0/8" ...
    /// </summary>
    public static class ClientIp
    {
        // https://www.cloudflare.com/ips/ (kurulum script'i sunucu güvenlik duvarında da aynı listeyi kullanır)
        private static readonly string[] CloudflareRanges =
        {
            "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18",
            "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17",
            "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
            "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32",
            "2a06:98c0::/29", "2c0f:f248::/32"
        };

        private static readonly List<Tuple<byte[], int>> Trusted = LoadTrustedRanges();

        /// <summary>Kullanıcının IP adresi (metin). Çözülemezse "?".</summary>
        public static string Get(HttpRequest request)
        {
            string remote = request.UserHostAddress;
            IPAddress remoteIp;
            if (!IPAddress.TryParse(remote ?? "", out remoteIp))
                return "?";

            if (IsTrusted(remoteIp))
            {
                IPAddress forwarded;
                if (IPAddress.TryParse((request.Headers["CF-Connecting-IP"] ?? "").Trim(), out forwarded))
                    return Normalize(forwarded).ToString();
            }
            return Normalize(remoteIp).ToString();
        }

        /// <summary>Bağlantı güvenilen bir vekil sunucudan mı geliyor? (Sağlık sayfası gibi yerler için.)</summary>
        public static bool IsFromTrustedProxy(HttpRequest request)
        {
            IPAddress ip;
            return IPAddress.TryParse(request.UserHostAddress ?? "", out ip) && IsTrusted(ip);
        }

        private static bool IsTrusted(IPAddress ip)
        {
            byte[] bytes = Normalize(ip).GetAddressBytes();
            foreach (Tuple<byte[], int> range in Trusted)
            {
                if (range.Item1.Length == bytes.Length && PrefixMatches(bytes, range.Item1, range.Item2))
                    return true;
            }
            return false;
        }

        private static IPAddress Normalize(IPAddress ip)
        {
            return ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4() : ip;
        }

        private static bool PrefixMatches(byte[] address, byte[] network, int prefixLength)
        {
            int fullBytes = prefixLength / 8, remainingBits = prefixLength % 8;
            for (int i = 0; i < fullBytes; i++)
                if (address[i] != network[i])
                    return false;
            if (remainingBits == 0)
                return true;
            int mask = 0xFF << (8 - remainingBits) & 0xFF;
            return (address[fullBytes] & mask) == (network[fullBytes] & mask);
        }

        private static List<Tuple<byte[], int>> LoadTrustedRanges()
        {
            var ranges = new List<Tuple<byte[], int>>();
            string setting = ConfigurationManager.AppSettings["TrustedProxies"] ?? "";
            foreach (string raw in setting.Split(new[] { ',', ';', ' ' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string item = raw.Trim();
                IEnumerable<string> cidrs = item.Equals("cloudflare", StringComparison.OrdinalIgnoreCase)
                    ? (IEnumerable<string>)CloudflareRanges
                    : new[] { item };
                foreach (string cidr in cidrs)
                {
                    string[] parts = cidr.Split('/');
                    IPAddress network;
                    if (!IPAddress.TryParse(parts[0], out network))
                        continue;
                    byte[] bytes = Normalize(network).GetAddressBytes();
                    int prefix;
                    if (parts.Length < 2 || !int.TryParse(parts[1], out prefix))
                        prefix = bytes.Length * 8;
                    ranges.Add(Tuple.Create(bytes, prefix));
                }
            }
            return ranges;
        }
    }
}
