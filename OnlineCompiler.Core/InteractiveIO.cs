using System;
using System.Collections.Concurrent;
using System.Text;

namespace OnlineCompiler.Core
{
    /// <summary>
    /// Etkileşimli (terminal) çalıştırmada çalışan programla web arayüzü arasındaki köprü.
    ///
    /// - Program çıktısı geldikçe <see cref="StdoutReceived"/> / <see cref="StderrReceived"/> çağrılır.
    /// - Kullanıcının yazdıkları <see cref="SendInput"/> ile programın stdin'ine gönderilir.
    /// - <see cref="CloseInput"/> stdin'i kapatır (EOF, Ctrl+D); <see cref="RequestStop"/> konteyneri durdurur.
    ///
    /// Geri çağrılar arka plan iş parçacıklarından gelir; aynı anda çağrılabilecekleri unutulmamalıdır.
    /// </summary>
    public class InteractiveIO
    {
        private readonly BlockingCollection<string> _input = new BlockingCollection<string>();
        private readonly StringBuilder _inputLog = new StringBuilder();
        private volatile bool _stopRequested;

        /// <summary>Kullanıcının toplamda gönderebileceği en fazla girdi (karakter).</summary>
        public int MaxInputChars { get; set; } = 64 * 1024;

        /// <summary>Programın stdout'undan gelen metin parçası.</summary>
        public Action<string> StdoutReceived { get; set; }

        /// <summary>Programın stderr'inden gelen metin parçası.</summary>
        public Action<string> StderrReceived { get; set; }

        /// <summary>Durum değişti ("Sırada bekleniyor", "Derleniyor", "Çalışıyor").</summary>
        public Action<string> StatusChanged { get; set; }

        /// <summary>Derleme bitti: (derleyici çıktısı, başarısız mı). Program çalışmaya başlamadan önce gelir.</summary>
        public Action<string, bool> CompileFinished { get; set; }

        public bool StopRequested
        {
            get { return _stopRequested; }
        }

        /// <summary>Şimdiye kadar gönderilen tüm girdi (geçmişe kaydetmek için).</summary>
        public string InputLog
        {
            get { lock (_inputLog) return _inputLog.ToString(); }
        }

        /// <summary>Metni programın stdin'ine gönderir. Girdi sınırı aşılırsa veya stdin kapalıysa false.</summary>
        public bool SendInput(string text)
        {
            if (string.IsNullOrEmpty(text) || _input.IsAddingCompleted)
                return false;
            lock (_inputLog)
            {
                if (_inputLog.Length + text.Length > MaxInputChars)
                    return false;
                _inputLog.Append(text);
            }
            try
            {
                _input.Add(text);
                return true;
            }
            catch (InvalidOperationException)
            {
                return false;   // tam bu sırada stdin kapatıldı
            }
        }

        /// <summary>stdin'i kapatır: program daha fazla girdi okumaya çalışırsa EOF alır.</summary>
        public void CloseInput()
        {
            if (!_input.IsAddingCompleted)
            {
                try { _input.CompleteAdding(); } catch (ObjectDisposedException) { }
            }
        }

        /// <summary>Programı durdurur (Durdur düğmesi veya bağlantının kopması).</summary>
        public void RequestStop()
        {
            _stopRequested = true;
            CloseInput();
        }

        internal BlockingCollection<string> InputQueue
        {
            get { return _input; }
        }

        // Geri çağrılardaki bir hata (ör. kopmuş bağlantı) kod çalıştırmayı bozmasın
        internal void RaiseStdout(string text) { Safe(() => { if (StdoutReceived != null) StdoutReceived(text); }); }
        internal void RaiseStderr(string text) { Safe(() => { if (StderrReceived != null) StderrReceived(text); }); }
        internal void RaiseStatus(string text) { Safe(() => { if (StatusChanged != null) StatusChanged(text); }); }
        internal void RaiseCompileFinished(string output, bool failed) { Safe(() => { if (CompileFinished != null) CompileFinished(output, failed); }); }

        private static void Safe(Action action)
        {
            try { action(); }
            catch (Exception) { }
        }
    }
}
