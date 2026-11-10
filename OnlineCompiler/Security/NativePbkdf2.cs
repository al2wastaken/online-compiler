using System;
using System.Runtime.InteropServices;
using System.Text;

namespace OnlineCompiler.Security
{
    /// <summary>
    /// Windows CNG (bcrypt.dll) ile PBKDF2-HMAC-SHA256. PasswordHasher kullanır.
    /// Şifre, Rfc2898DeriveBytes'ın yaptığı gibi BOM'suz UTF-8 baytlarına çevrilir; böylece iki yöntem aynı sonucu verir.
    /// </summary>
    internal static class NativePbkdf2
    {
        private const int BCRYPT_ALG_HANDLE_HMAC_FLAG = 0x00000008;

        [DllImport("bcrypt.dll", CharSet = CharSet.Unicode)]
        private static extern int BCryptOpenAlgorithmProvider(out IntPtr algorithm, string algorithmId, string implementation, int flags);

        [DllImport("bcrypt.dll")]
        private static extern int BCryptCloseAlgorithmProvider(IntPtr algorithm, int flags);

        [DllImport("bcrypt.dll")]
        private static extern int BCryptDeriveKeyPBKDF2(IntPtr prf, byte[] password, int passwordLength, byte[] salt, int saltLength,
            ulong iterations, byte[] derivedKey, int derivedKeyLength, int flags);

        /// <summary>Türetilmiş anahtarı döndürür; CNG kullanılamazsa null (çağıran yönetilen koda düşer).</summary>
        public static byte[] TryDerive(string password, byte[] salt, int iterations, int length)
        {
            IntPtr algorithm = IntPtr.Zero;
            try
            {
                if (BCryptOpenAlgorithmProvider(out algorithm, "SHA256", null, BCRYPT_ALG_HANDLE_HMAC_FLAG) != 0)
                    return null;
                byte[] passwordBytes = new UTF8Encoding(false).GetBytes(password ?? "");
                var key = new byte[length];
                int status = BCryptDeriveKeyPBKDF2(algorithm, passwordBytes, passwordBytes.Length, salt, salt.Length,
                    (ulong)iterations, key, key.Length, 0);
                Array.Clear(passwordBytes, 0, passwordBytes.Length);   // şifre baytları bellekte kalmasın
                return status == 0 ? key : null;
            }
            catch (DllNotFoundException) { return null; }
            catch (EntryPointNotFoundException) { return null; }
            finally
            {
                if (algorithm != IntPtr.Zero)
                    BCryptCloseAlgorithmProvider(algorithm, 0);
            }
        }
    }
}
