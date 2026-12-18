/**
 * Dil tanıtım sayfaları (/python, /c, /cpp ...). Derleme sırasında HTML olarak çizilir (prerender): arama motorları
 * JavaScript çalıştırmadan okuyabilsin. languageId sunucudaki seed/languages.ts ile aynıdır (kimlikler sabittir).
 * Metinler gerçek imajları anlatır: sürümler ve kütüphaneler docker/ altındaki Dockerfile'larla uyumlu tutulmalı.
 */
export interface Faq {
  q: string;
  a: string;
}

export interface LanguagePage {
  slug: string;
  languageId: number;
  /** Menülerde ve bağlantılarda görünen kısa ad. */
  label: string;
  /** Kod örneğinin dosya adı ve sözdizimi renklendirmesi. */
  fileName: string;
  highlight: 'python' | 'cpp' | 'java' | 'javascript' | 'rust' | null;
  /** <title> (60 karakter civarı) ve meta açıklama (155 karakter civarı). */
  title: string;
  description: string;
  h1: string;
  lead: string;
  features: { title: string; text: string }[];
  exampleTitle: string;
  example: string;
  faq: Faq[];
}

const COMMON_FAQ: Faq[] = [
  {
    q: 'Kullanmak için hesap açmam gerekiyor mu?',
    a: 'Hayır. Kod yazmak ve çalıştırmak için hesap gerekmez; çalışma ortamların bu tarayıcıda saklanır. Ücretsiz hesap açarsan kodun her cihazdan açılır, paylaşım bağlantısı oluşturabilirsin ve AI asistanının bütçesi büyür.',
  },
  {
    q: 'Kodum güvende mi, başkaları görebilir mi?',
    a: 'Kodun yalnızca sen bir paylaşım bağlantısı oluşturursan başkalarına görünür. Her çalıştırma ağ erişimi olmayan, kısa ömürlü ve yalıtılmış bir konteynerde yapılır; program bitince konteyner silinir.',
  },
  {
    q: 'Programım klavyeden girdi okuyabilir mi?',
    a: 'Evet. Terminal etkileşimlidir: program girdi beklerken alttaki satıra yazıp Enter\'a basarsın, girdi anında programa gider.',
  },
];

export const LANGUAGE_PAGES: LanguagePage[] = [
  {
    slug: 'python',
    languageId: 1,
    label: 'Python',
    fileName: 'main.py',
    highlight: 'python',
    title: 'Online Python Derleyici: NumPy, Pandas, Matplotlib | Online Compiler',
    description:
      'Tarayıcıda Python 3.12 yaz ve çalıştır. NumPy, Pandas, Matplotlib, SciPy ve scikit-learn kurulu; grafikler terminalin yanında görünür. Ücretsiz, kurulum yok.',
    h1: 'Online Python derleyici',
    lead:
      'Python 3.12 kodunu tarayıcında yaz, tek tıkla çalıştır. Bilimsel kütüphaneler hazır kurulu: veri analizi, grafik ve makine öğrenmesi ödevlerini kurulum yapmadan çalıştırabilirsin.',
    features: [
      {
        title: 'Bilimsel kütüphaneler kurulu',
        text: 'NumPy, Pandas, Matplotlib, Seaborn, SciPy, scikit-learn, SymPy, statsmodels, Pillow, openpyxl, NetworkX, Rich ve Beautiful Soup hazır gelir; pip install gerekmez.',
      },
      {
        title: 'Grafikler ekranda',
        text: 'plt.show() ile çizdiğin Matplotlib ve Seaborn grafikleri çalıştırmanın ardından hemen görünür; büyütüp PNG olarak indirebilirsin.',
      },
      {
        title: 'Çok dosyalı projeler',
        text: 'main.py yanına kendi modüllerini, CSV veya metin dosyalarını ekle; import ve open() bildiğin gibi çalışır. Programın yazdığı dosyaları da çalışma ortamına alabilirsin.',
      },
      {
        title: 'Türkçe AI asistanı',
        text: 'Hatanı açıklatabilir, kodunu düzelttirebilirsin. Asistan önerdiği değişikliği çalıştırıp dener, sen "Uygula" demeden kodun değişmez.',
      },
    ],
    exampleTitle: 'Örnek: NumPy ve Matplotlib ile grafik',
    example: `import numpy as np
import matplotlib.pyplot as plt

x = np.linspace(0, 2 * np.pi, 200)
plt.plot(x, np.sin(x), label="sin(x)")
plt.plot(x, np.cos(x), label="cos(x)")
plt.title("Trigonometrik fonksiyonlar")
plt.legend()
plt.show()

print("sin(30°) =", np.sin(np.pi / 6).round(4))
`,
    faq: [
      {
        q: 'Hangi Python sürümü kullanılıyor?',
        a: 'Python 3.12. Standart kütüphanenin tamamı ve yukarıdaki bilimsel paketler kurulu gelir.',
      },
      {
        q: 'pip ile yeni paket kurabilir miyim?',
        a: 'Hayır. Güvenlik için çalıştırma ortamının internet erişimi yoktur; yalnızca önceden kurulu paketler kullanılabilir.',
      },
      ...COMMON_FAQ,
    ],
  },
  {
    slug: 'c',
    languageId: 2,
    label: 'C',
    fileName: 'main.c',
    highlight: 'cpp',
    title: 'Online C Derleyici: GCC ile C kodu çalıştır | Online Compiler',
    description:
      'C kodunu tarayıcıda GCC ile derle ve çalıştır. C17 standardı, matematik kütüphanesi, scanf ile etkileşimli girdi ve çok dosyalı projeler. Ücretsiz, kurulum yok.',
    h1: 'Online C derleyici',
    lead:
      'C kodunu tarayıcında yaz, GCC ile derleyip çalıştır. Derleme hataları ve uyarılar satır numarasıyla gösterilir; programın scanf ile girdi beklerse terminale yazman yeterli.',
    features: [
      {
        title: 'GCC ve C17',
        text: 'Kod -std=c17 -Wall -O2 ile derlenir ve math.h için -lm bağlanır. Uyarılar da gösterildiği için hataları erken yakalarsın.',
      },
      {
        title: 'Çok dosyalı projeler',
        text: 'main.c yanına .c ve .h dosyaları ekle; hepsi birlikte derlenir. Zip olarak indirirken Makefile da eklenir.',
      },
      {
        title: 'Etkileşimli terminal',
        text: 'scanf, getchar ve fgets girdiyi terminalden anında alır; printf çıktısı beklemeden ekrana düşer.',
      },
      {
        title: 'Hata ayıklamada AI desteği',
        text: 'Segmentation fault, bellek ya da derleme hatasını Türkçe açıklatabilir, düzeltme önerisini deneyip uygulayabilirsin.',
      },
    ],
    exampleTitle: 'Örnek: dizinin ortalaması',
    example: `#include <stdio.h>

int main(void) {
    int n;
    printf("Kac sayi? ");
    if (scanf("%d", &n) != 1 || n <= 0) return 1;

    double toplam = 0, x;
    for (int i = 0; i < n; i++) {
        scanf("%lf", &x);
        toplam += x;
    }
    printf("Ortalama: %.2f\\n", toplam / n);
    return 0;
}
`,
    faq: [
      { q: 'Hangi derleyici kullanılıyor?', a: 'GCC. Kod C17 standardıyla, -Wall ve -O2 seçenekleriyle derlenir; matematik kütüphanesi (-lm) bağlıdır.' },
      ...COMMON_FAQ,
    ],
  },
  {
    slug: 'cpp',
    languageId: 3,
    label: 'C++',
    fileName: 'main.cpp',
    highlight: 'cpp',
    title: 'Online C++ Derleyici: g++ ve C++20 | Online Compiler',
    description:
      'C++ kodunu tarayıcıda g++ ile C++20 standardında derle ve çalıştır. STL, cin ile etkileşimli girdi, çok dosyalı projeler ve Türkçe AI asistanı. Ücretsiz.',
    h1: 'Online C++ derleyici',
    lead:
      'C++ kodunu tarayıcında yaz, g++ ile C++20 standardında derleyip çalıştır. STL\'in tamamı kullanılabilir; algoritma ve veri yapısı ödevlerini kurulum yapmadan dene.',
    features: [
      { title: 'g++ ve C++20', text: 'Kod -std=c++20 -Wall -O2 ile derlenir: ranges, lambda, auto, structured binding ve STL kapsayıcıları hazır.' },
      { title: 'Çok dosyalı projeler', text: 'Sınıflarını .h / .hpp ve .cpp dosyalarına ayır; hepsi birlikte derlenir. Zip indirirken Makefile eklenir.' },
      { title: 'Etkileşimli terminal', text: 'cin ve getline girdiyi terminalden anında okur; yarışma ve ödev sorularını örnek girdilerle deneyebilirsin.' },
      { title: 'Türkçe AI asistanı', text: 'Uzun derleme hatalarını sadeleştirip açıklar, düzeltmeyi deneyerek önerir.' },
    ],
    exampleTitle: 'Örnek: kelime frekansı (map)',
    example: `#include <iostream>
#include <map>
#include <sstream>
#include <string>

int main() {
    std::istringstream metin("elma armut elma kiraz armut elma");
    std::map<std::string, int> sayac;
    std::string kelime;
    while (metin >> kelime) sayac[kelime]++;

    for (const auto& [k, adet] : sayac)
        std::cout << k << ": " << adet << '\\n';
}
`,
    faq: [
      { q: 'Hangi C++ standardı destekleniyor?', a: 'Kod g++ ile C++20 standardında (-std=c++20) derlenir.' },
      {
        q: 'Dış kütüphane kullanabilir miyim?',
        a: 'STL\'in yanında nlohmann/json (#include <nlohmann/json.hpp>) ve {fmt} (#include <fmt/core.h>) hazır kurulu gelir. Başka kütüphane kurulamaz; çalıştırma ortamında internet yoktur.',
      },
      ...COMMON_FAQ,
    ],
  },
  {
    slug: 'java',
    languageId: 4,
    label: 'Java',
    fileName: 'Main.java',
    highlight: 'java',
    title: 'Online Java Derleyici: Java 25 ile kod çalıştır | Online Compiler',
    description:
      'Java kodunu tarayıcıda Java 25 ile derle ve çalıştır. Scanner ile girdi, birden fazla sınıf dosyası, record ve pattern matching desteği. Ücretsiz, kurulum yok.',
    h1: 'Online Java derleyici',
    lead:
      'Java kodunu tarayıcında yaz, Java 25 ile derleyip çalıştır. JDK kurmadan nesne yönelimli programlama ödevlerini dene; birden fazla sınıfı ayrı dosyalarda tutabilirsin.',
    features: [
      { title: 'Java 25', text: 'Güncel dil özellikleri hazır: record, switch ifadeleri, pattern matching, text block ve Stream API.' },
      { title: 'Birden fazla sınıf', text: 'Her sınıfı kendi .java dosyasına koy; hepsi birlikte derlenir. Zip indirirken pom.xml ve build.gradle eklenir.' },
      { title: 'Scanner ile girdi', text: 'Scanner ve BufferedReader girdiyi terminalden anında okur.' },
      { title: 'Türkçe AI asistanı', text: 'Derleme hatalarını ve istisnaları açıklar, düzeltmeyi deneyip önerir.' },
    ],
    exampleTitle: 'Örnek: record ve Stream API',
    example: `import java.util.List;

public class Main {
    record Ogrenci(String ad, int not) {}

    public static void main(String[] args) {
        List<Ogrenci> liste = List.of(
            new Ogrenci("Ayşe", 85),
            new Ogrenci("Mehmet", 72),
            new Ogrenci("Zeynep", 94));

        double ortalama = liste.stream().mapToInt(Ogrenci::not).average().orElse(0);
        System.out.printf("Ortalama: %.1f%n", ortalama);
        liste.stream().filter(o -> o.not() >= 80).forEach(o -> System.out.println(o.ad()));
    }
}
`,
    faq: [
      { q: 'Ana sınıfın adı ne olmalı?', a: 'Program Main.java dosyasındaki Main sınıfının main metodundan başlar. Diğer sınıfları ayrı dosyalara koyabilirsin.' },
      {
        q: 'Maven kütüphaneleri kullanılabilir mi?',
        a: 'Maven yok, ama en çok kullanılan kütüphaneler hazır: Gson, Jackson, Apache Commons (Lang3, Math3, IO), Guava ve JUnit 6. import yazman yeterli. Zip indirirsen kullandıkların pom.xml ve build.gradle\'a eklenir.',
      },
      ...COMMON_FAQ,
    ],
  },
  {
    slug: 'csharp',
    languageId: 5,
    label: 'C#',
    fileName: 'Main.cs',
    highlight: null,
    title: 'Online C# Derleyici: .NET 10 ile kod çalıştır | Online Compiler',
    description:
      'C# kodunu tarayıcıda .NET 10 ile derle ve çalıştır. LINQ, async/await, record ve Console.ReadLine ile etkileşimli girdi. Visual Studio kurmadan, ücretsiz.',
    h1: 'Online C# derleyici',
    lead:
      'C# kodunu tarayıcında yaz, .NET 10 ile derleyip çalıştır. Visual Studio kurmadan konsol uygulamalarını, LINQ sorgularını ve async kodu dene.',
    features: [
      { title: '.NET 10', text: 'Güncel C# özellikleri: record, pattern matching, LINQ, async/await ve koleksiyon ifadeleri.' },
      { title: 'Birden fazla dosya', text: 'Sınıflarını ayrı .cs dosyalarına koy; hepsi birlikte derlenir. Zip indirirken .csproj eklenir, Visual Studio\'da açabilirsin.' },
      { title: 'Etkileşimli girdi', text: 'Console.ReadLine girdiyi terminalden anında okur.' },
      { title: 'Türkçe AI asistanı', text: 'Derleme hatalarını açıklar, kodu düzeltip çalıştırarak önerir.' },
    ],
    exampleTitle: 'Örnek: LINQ ile istatistik',
    example: `using System;
using System.Linq;

var notlar = new[] { 78, 92, 65, 88, 71 };

Console.WriteLine($"Ortalama: {notlar.Average():F1}");
Console.WriteLine($"En yüksek: {notlar.Max()}");
Console.WriteLine("Geçenler: " + string.Join(", ", notlar.Where(n => n >= 70)));
`,
    faq: [
      { q: 'Main metodu yazmak zorunda mıyım?', a: 'Hayır. Üst düzey ifadeler (top-level statements) desteklenir; istersen klasik static void Main de yazabilirsin.' },
      {
        q: 'NuGet paketleri kullanılabilir mi?',
        a: 'Newtonsoft.Json ve MathNet.Numerics hazır gelir; using yazman yeterli. Başka paket kurulamaz. Zip indirirsen kullandıkların .csproj dosyasına eklenir.',
      },
      ...COMMON_FAQ,
    ],
  },
  {
    slug: 'javascript',
    languageId: 6,
    label: 'JavaScript',
    fileName: 'main.js',
    highlight: 'javascript',
    title: 'Online JavaScript Çalıştırıcı: Node.js 24 | Online Compiler',
    description:
      'JavaScript kodunu tarayıcıda Node.js 24 ile çalıştır. async/await, sınıflar, modüller ve readline ile etkileşimli girdi. Kurulum yok, ücretsiz.',
    h1: 'Online JavaScript çalıştırıcı (Node.js)',
    lead:
      'JavaScript kodunu Node.js 24 ile çalıştır. Konsol programlarını, algoritmaları ve async kodu tarayıcının sınırlamaları olmadan, gerçek bir Node ortamında dene.',
    features: [
      { title: 'Node.js 24', text: 'Güncel JavaScript: async/await, sınıflar, generator, optional chaining ve Node\'un yerleşik modülleri.' },
      { title: 'Çok dosyalı projeler', text: 'Kodunu modüllere ayır, require ile içeri al. Zip indirirken package.json eklenir.' },
      { title: 'Etkileşimli girdi', text: 'readline modülüyle girdiyi terminalden satır satır okuyabilirsin.' },
      { title: 'Türkçe AI asistanı', text: 'Hataları açıklar, kodu düzeltip çalıştırarak önerir.' },
    ],
    exampleTitle: 'Örnek: dizi metotları',
    example: `const urunler = [
  { ad: "Kalem", fiyat: 12 },
  { ad: "Defter", fiyat: 45 },
  { ad: "Silgi", fiyat: 8 },
];

const toplam = urunler.reduce((t, u) => t + u.fiyat, 0);
const ucuzlar = urunler.filter((u) => u.fiyat < 20).map((u) => u.ad);

console.log("Toplam:", toplam);
console.log("20 TL altı:", ucuzlar.join(", "));
`,
    faq: [
      { q: 'Tarayıcı API\'leri (document, window) çalışır mı?', a: 'Hayır. Kod tarayıcıda değil, sunucuda Node.js ile çalışır; DOM yoktur. Konsol programları için uygundur.' },
      {
        q: 'npm paketleri kullanılabilir mi?',
        a: 'lodash, dayjs ve mathjs hazır kurulu; require veya import ile kullanabilirsin. npm install yapılamaz. Zip indirirsen kullandıkların package.json\'a eklenir.',
      },
      ...COMMON_FAQ,
    ],
  },
  {
    slug: 'rust',
    languageId: 7,
    label: 'Rust',
    fileName: 'main.rs',
    highlight: 'rust',
    title: 'Online Rust Derleyici: rustc ile kod çalıştır | Online Compiler',
    description:
      'Rust kodunu tarayıcıda rustc ile (2024 edition) derle ve çalıştır. Derleyici hataları, stdin ile girdi ve Türkçe AI asistanı. Kurulum yok, ücretsiz.',
    h1: 'Online Rust derleyici',
    lead:
      'Rust kodunu tarayıcında yaz, rustc ile 2024 edition olarak derleyip çalıştır. Sahiplik ve ödünç alma kurallarını, derleyicinin açıklayıcı hatalarıyla kurulum yapmadan öğren.',
    features: [
      { title: 'rustc, 2024 edition', text: 'Kod optimizasyonla (-O) derlenir; derleyici uyarıları ve hataları olduğu gibi gösterilir.' },
      { title: 'Etkileşimli girdi', text: 'std::io::stdin ile girdiyi terminalden okuyabilirsin.' },
      { title: 'Hazır crate\'ler', text: 'Standart kütüphanenin yanında rand, serde (derive ile), serde_json, regex ve itertools önceden derlenmiş gelir; use yazman yeterli.' },
      { title: 'Türkçe AI asistanı', text: 'Borrow checker hatalarını Türkçe açıklar, düzeltmeyi deneyerek önerir.' },
    ],
    exampleTitle: 'Örnek: iterator ile asal sayılar',
    example: `fn asal_mi(n: u32) -> bool {
    n >= 2 && (2..).take_while(|i| i * i <= n).all(|i| n % i != 0)
}

fn main() {
    let asallar: Vec<u32> = (1..=50).filter(|&n| asal_mi(n)).collect();
    println!("{} asal sayı: {:?}", asallar.len(), asallar);
}
`,
    faq: [
      {
        q: 'Cargo ve dış crate\'ler kullanılabilir mi?',
        a: 'Cargo yok; kod doğrudan rustc ile derlenir ve çalıştırma ortamında internet yoktur. Buna karşılık rand, serde, serde_json, regex ve itertools hazır gelir. Zip indirirsen kullandıkların Cargo.toml\'a eklenir.',
      },
      ...COMMON_FAQ,
    ],
  },
];

export function languagePage(slug: string): LanguagePage | undefined {
  return LANGUAGE_PAGES.find((p) => p.slug === slug);
}

export function languagePageById(languageId: number): LanguagePage | undefined {
  return LANGUAGE_PAGES.find((p) => p.languageId === languageId);
}
