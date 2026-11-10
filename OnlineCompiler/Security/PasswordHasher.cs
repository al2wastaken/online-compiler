using System.Security.Cryptography;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// Şifre hash'leme: PBKDF2 (HMAC-SHA256), kullanıcıya özel rastgele salt ile.
    /// Veritabanında yalnızca hash, salt ve tekrar sayısı saklanır; şifrenin kendisi asla saklanmaz.
    /// </summary>
    public static class PasswordHasher
    {
        public const int SaltSize = 16;   // bayt
        public const int HashSize = 32;   // bayt (SHA-256 çıktısı)

        /// <summary>OWASP önerisi (PBKDF2-HMAC-SHA256 için). Kullanıcı kaydında saklandığı için ileride artırılabilir.</summary>
        public const int DefaultIterations = 600000;

        public static byte[] CreateSalt()
        {
            var salt = new byte[SaltSize];
            using (var rng = RandomNumberGenerator.Create())
                rng.GetBytes(salt);
            return salt;
        }

        /// <summary>
        /// PBKDF2-HMAC-SHA256. Windows'un kendi kriptografi kütüphanesiyle (CNG, bcrypt.dll) hesaplanır:
        /// .NET Framework'ün Rfc2898DeriveBytes sınıfı yönetilen kodla çalıştığı için 600.000 tekrar ~4 sn sürer,
        /// CNG ile aynı hesap çok daha kısa sürer. Sonuç bayt bayt aynıdır (aynı standart, RFC 8018), bu yüzden
        /// eski hash'ler geçerli kalır. CNG kullanılamazsa Rfc2898DeriveBytes'a düşülür.
        /// </summary>
        public static byte[] Hash(string password, byte[] salt, int iterations)
        {
            byte[] native = NativePbkdf2.TryDerive(password, salt, iterations, HashSize);
            if (native != null)
                return native;
            using (var pbkdf2 = new Rfc2898DeriveBytes(password, salt, iterations, HashAlgorithmName.SHA256))
                return pbkdf2.GetBytes(HashSize);
        }

        /// <summary>Yalnızca karşılaştırma testi için: her zaman .NET'in yönetilen uygulamasını kullanır.</summary>
        internal static byte[] HashManaged(string password, byte[] salt, int iterations)
        {
            using (var pbkdf2 = new Rfc2898DeriveBytes(password, salt, iterations, HashAlgorithmName.SHA256))
                return pbkdf2.GetBytes(HashSize);
        }

        public static bool Verify(string password, byte[] salt, int iterations, byte[] expectedHash)
        {
            byte[] actualHash = Hash(password, salt, iterations);
            return FixedTimeEquals(actualHash, expectedHash);
        }

        /// <summary>
        /// Kullanıcı bulunamadığında da aynı sürede cevap vermek için boşuna bir hash hesaplar
        /// (yanıt süresinden "bu kullanıcı adı var mı" bilgisi sızmasın).
        /// </summary>
        public static void SimulateVerify(string password)
        {
            Hash(password ?? "", new byte[SaltSize], DefaultIterations);
        }

        /// <summary>İki diziyi, ilk farklı baytta erken çıkmadan (sabit sürede) karşılaştırır.</summary>
        private static bool FixedTimeEquals(byte[] a, byte[] b)
        {
            if (a == null || b == null || a.Length != b.Length)
                return false;
            int difference = 0;
            for (int i = 0; i < a.Length; i++)
                difference |= a[i] ^ b[i];
            return difference == 0;
        }
    }
}
