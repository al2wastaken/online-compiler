using System;
using System.Collections.Generic;
using System.Linq;

namespace OnlineCompiler.Core
{
    /// <summary>
    /// Basit "kayan pencere" hız sınırlayıcı: bir anahtar (kullanıcı/IP) için
    /// belirli bir süre içinde en fazla N isteğe izin verir. Bellekte tutulur.
    /// </summary>
    public class RateLimiter
    {
        private readonly int _maxRequests;
        private readonly TimeSpan _window;
        private readonly Dictionary<string, Queue<DateTime>> _history = new Dictionary<string, Queue<DateTime>>();
        private readonly object _lock = new object();

        public RateLimiter(int maxRequests, TimeSpan window)
        {
            _maxRequests = maxRequests;
            _window = window;
        }

        /// <summary>İzin varsa isteği kaydedip true döner; yoksa ne kadar beklenmesi gerektiğini verir.</summary>
        public bool TryAcquire(string key, out TimeSpan retryAfter)
        {
            DateTime now = DateTime.UtcNow;
            retryAfter = TimeSpan.Zero;

            lock (_lock)
            {
                Queue<DateTime> times;
                if (!_history.TryGetValue(key, out times))
                {
                    times = new Queue<DateTime>();
                    _history[key] = times;
                }

                // Pencerenin dışında kalan eski istekleri at
                while (times.Count > 0 && now - times.Peek() >= _window)
                    times.Dequeue();

                if (times.Count >= _maxRequests)
                {
                    retryAfter = _window - (now - times.Peek());
                    return false;
                }

                times.Enqueue(now);

                // Sözlük sınırsız büyümesin: ara sıra boş kayıtları temizle
                if (_history.Count > 1000)
                    RemoveIdleKeys(now);
                return true;
            }
        }

        /// <summary>
        /// Kaydetmeden kontrol eder: sınır dolmuşsa true ve beklenecek süre. Yalnızca başarısız denemelerin
        /// sayıldığı durumlar içindir (önce IsLimited, deneme başarısız olursa Record).
        /// </summary>
        public bool IsLimited(string key, out TimeSpan retryAfter)
        {
            DateTime now = DateTime.UtcNow;
            retryAfter = TimeSpan.Zero;
            lock (_lock)
            {
                Queue<DateTime> times;
                if (!_history.TryGetValue(key, out times))
                    return false;
                while (times.Count > 0 && now - times.Peek() >= _window)
                    times.Dequeue();
                if (times.Count < _maxRequests)
                    return false;
                retryAfter = _window - (now - times.Peek());
                return true;
            }
        }

        /// <summary>Bir denemeyi kaydeder (sınır dolu olsa bile).</summary>
        public void Record(string key)
        {
            DateTime now = DateTime.UtcNow;
            lock (_lock)
            {
                Queue<DateTime> times;
                if (!_history.TryGetValue(key, out times))
                {
                    times = new Queue<DateTime>();
                    _history[key] = times;
                }
                times.Enqueue(now);
                if (_history.Count > 1000)
                    RemoveIdleKeys(now);
            }
        }

        /// <summary>Anahtarın geçmişini siler (ör. başarılı girişten sonra hatalı deneme sayacı sıfırlanır).</summary>
        public void Reset(string key)
        {
            lock (_lock)
                _history.Remove(key);
        }

        private void RemoveIdleKeys(DateTime now)
        {
            var idle = new List<string>();
            foreach (var pair in _history)
                if (pair.Value.Count == 0 || now - pair.Value.Last() >= _window)
                    idle.Add(pair.Key);
            foreach (string key in idle)
                _history.Remove(key);
        }
    }
}
