/*
    Online Compiler - başlangıç verileri: diller ve örnek programlar.
    Tekrar çalıştırılabilir: diller Id'ye göre güncellenir/eklenir, örnekler baştan yazılır.

    Çalıştırma (LocalDB):
        sqlcmd -S "(localdb)\MSSQLLocalDB" -f 65001 -b -i Database\02_seed.sql

    Komut kuralları:
      - Workspace'in tüm dosyaları konteynerde /code altında bulunur (salt okunur); ana dosya
        /code/<DosyaAdi>'dır. Program /code klasöründe çalışır, "veri.txt" gibi göreli yollar çalışır.
      - {kaynaklar}: derleme komutunda, ana dosyayla aynı uzantılı tüm dosyalara açılır
        (/code/main.c /code/util.c ...). Her dosya ayrı argümandır; adlar beyaz listeyle doğrulanır.
      - IzinliUzantilar: workspace'te oluşturulabilecek dosya uzantıları (ilki kaynak uzantısıdır).
      - Derleme çıktısı /build klasörüne yazılmalıdır (çalıştırma adımında salt okunur).
      - Komutlar boşluklardan bölünür, kabuk (sh) kullanılmaz: '|', '&&', '>' gibi işaretler çalışmaz.
      - C/C++ 'stdbuf -o0' ile çalışır: printf çıktısı tamponda beklemeden terminale gelir
        (aksi halde 'Sayı girin: ' gibi sorular girdi verilene kadar görünmez).
*/
USE OnlineCompilerDb;
GO
SET NOCOUNT ON;

-- ---------------------------------------------------------------
-- Diller (Id'ler sabit verilir; böylece her kurulumda aynı olur)
-- ---------------------------------------------------------------
SET IDENTITY_INSERT dbo.Languages ON;

MERGE dbo.Languages AS hedef
USING (VALUES
    (1, N'Python 3.12',      N'onlinecompiler-python', N'main.py',   NULL,
        N'python /opt/runner/runner.py /code/main.py', 1,
        N'.py,.txt,.csv,.json'),
    (2, N'C (gcc)',          N'onlinecompiler-gcc',    N'main.c',
        N'gcc -O2 -std=c17 -Wall -o /build/main {kaynaklar} -lm',
        N'stdbuf -o0 /build/main', 2,
        N'.c,.h,.txt,.csv'),
    (3, N'C++ (g++)',        N'onlinecompiler-gcc',    N'main.cpp',
        N'g++ -O2 -std=c++20 -Wall -o /build/main {kaynaklar}',
        N'stdbuf -o0 /build/main', 3,
        N'.cpp,.h,.hpp,.txt,.csv'),
    (4, N'Java 25',          N'onlinecompiler-java',   N'Main.java',
        N'javac -J-Xmx256m -J-XX:+UseSerialGC -encoding UTF-8 -d /build {kaynaklar}',
        N'java -Xmx160m -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:-UsePerfData -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -cp /build Main', 4,
        N'.java,.txt,.csv'),
    (5, N'C# (.NET 10)',     N'onlinecompiler-csharp', N'Main.cs',
        N'/opt/csharp/compile.sh {kaynaklar}',
        N'dotnet /build/main.dll', 5,
        N'.cs,.txt,.csv,.json'),
    (6, N'JavaScript (Node 24)', N'onlinecompiler-node', N'main.js', NULL,
        N'node --max-old-space-size=160 /code/main.js', 6,
        N'.js,.json,.txt,.csv')
) AS kaynak (Id, Ad, DockerImage, DosyaAdi, DerleKomutu, CalistirKomutu, SiraNo, IzinliUzantilar)
ON hedef.Id = kaynak.Id
WHEN MATCHED THEN
    UPDATE SET Ad = kaynak.Ad, DockerImage = kaynak.DockerImage, DosyaAdi = kaynak.DosyaAdi,
               DerleKomutu = kaynak.DerleKomutu, CalistirKomutu = kaynak.CalistirKomutu,
               SiraNo = kaynak.SiraNo, IzinliUzantilar = kaynak.IzinliUzantilar
WHEN NOT MATCHED THEN
    INSERT (Id, Ad, DockerImage, DosyaAdi, DerleKomutu, CalistirKomutu, Aktif, SiraNo, IzinliUzantilar)
    VALUES (kaynak.Id, kaynak.Ad, kaynak.DockerImage, kaynak.DosyaAdi, kaynak.DerleKomutu, kaynak.CalistirKomutu, 1,
            kaynak.SiraNo, kaynak.IzinliUzantilar);

SET IDENTITY_INSERT dbo.Languages OFF;

DECLARE @python INT = (SELECT Id FROM dbo.Languages WHERE Ad = N'Python 3.12');
DECLARE @c      INT = (SELECT Id FROM dbo.Languages WHERE Ad = N'C (gcc)');
DECLARE @cpp    INT = (SELECT Id FROM dbo.Languages WHERE Ad = N'C++ (g++)');
DECLARE @java   INT = (SELECT Id FROM dbo.Languages WHERE Ad = N'Java 25');
DECLARE @csharp INT = (SELECT Id FROM dbo.Languages WHERE Ad = N'C# (.NET 10)');
DECLARE @js     INT = (SELECT Id FROM dbo.Languages WHERE Ad = N'JavaScript (Node 24)');

-- ---------------------------------------------------------------
-- Örnek programlar (her dilin SiraNo = 1 olan örneği, yeni workspace açılınca ana dosyaya yazılır)
-- ---------------------------------------------------------------
DELETE FROM dbo.Ornekler;

INSERT INTO dbo.Ornekler (LanguageId, SiraNo, Baslik, Stdin, Kod) VALUES
-- Python
(@python, 1, N'Merhaba Dünya', NULL,
N'print("Merhaba Dünya!")
'),
(@python, 2, N'Girdi okuma (stdin)', N'Ayşe
21',
N'ad = input("Adınız: ")
yas = int(input("Yaşınız: "))
print(f"\nMerhaba {ad}, 10 yıl sonra {yas + 10} yaşında olacaksınız.")
'),
(@python, 3, N'Matplotlib grafiği', NULL,
N'import numpy as np
import matplotlib.pyplot as plt

x = np.linspace(0, 2 * np.pi, 100)
plt.plot(x, np.sin(x), label="sin(x)")
plt.plot(x, np.cos(x), label="cos(x)")
plt.legend()
plt.title("Trigonometrik fonksiyonlar")
plt.show()
'),
(@python, 4, N'Pandas ile not hesaplama', NULL,
N'import pandas as pd

df = pd.DataFrame({
    "ogrenci": ["Ali", "Ayşe", "Can", "Deniz", "Ece"],
    "vize": [65, 80, 45, 90, 72],
    "final": [70, 85, 60, 95, 68],
})
df["ortalama"] = df["vize"] * 0.4 + df["final"] * 0.6
df["durum"] = df["ortalama"].apply(lambda x: "Geçti" if x >= 60 else "Kaldı")

print(df.to_string(index=False))
print("\nSınıf ortalaması:", round(df["ortalama"].mean(), 2))
'),
(@python, 5, N'Seaborn histogram', NULL,
N'import numpy as np
import seaborn as sns
import matplotlib.pyplot as plt

veri = np.random.default_rng(42).normal(loc=70, scale=10, size=500)
sns.histplot(veri, kde=True)
plt.title("Normal dağılım (ortalama 70, std 10)")
plt.xlabel("Puan")
plt.show()

print("Ortalama:", veri.mean().round(2))
'),

-- C
(@c, 1, N'Merhaba Dünya', NULL,
N'#include <stdio.h>

int main(void)
{
    printf("Merhaba Dünya!\n");
    return 0;
}
'),
(@c, 2, N'İki sayıyı toplama (stdin)', N'12 30',
N'#include <stdio.h>

int main(void)
{
    int a, b;
    if (scanf("%d %d", &a, &b) != 2)
    {
        fprintf(stderr, "Lütfen iki sayı girin.\n");
        return 1;
    }
    printf("%d + %d = %d\n", a, b, a + b);
    return 0;
}
'),

-- C++
(@cpp, 1, N'Merhaba Dünya', NULL,
N'#include <iostream>

int main()
{
    std::cout << "Merhaba Dünya!" << std::endl;
    return 0;
}
'),
(@cpp, 2, N'Sayıları sıralama (stdin)', N'5 3 9 1 7',
N'#include <algorithm>
#include <iostream>
#include <vector>

int main()
{
    std::vector<int> sayilar;
    int x;
    while (std::cin >> x)
        sayilar.push_back(x);

    std::sort(sayilar.begin(), sayilar.end());

    std::cout << "Sıralı: ";
    for (int s : sayilar)
        std::cout << s << '' '';
    std::cout << ''\n'';
    return 0;
}
'),

-- Java
(@java, 1, N'Merhaba Dünya', NULL,
N'public class Main {
    public static void main(String[] args) {
        System.out.println("Merhaba Dünya!");
    }
}
'),
(@java, 2, N'Scanner ile girdi (stdin)', N'Mehmet
3',
N'import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        String ad = sc.nextLine();
        int n = sc.nextInt();
        for (int i = 1; i <= n; i++) {
            System.out.println(i + ". Merhaba " + ad);
        }
    }
}
'),

-- C#
(@csharp, 1, N'Merhaba Dünya', NULL,
N'using System;

class Program
{
    static void Main()
    {
        Console.WriteLine("Merhaba Dünya!");
    }
}
'),
(@csharp, 2, N'LINQ ile istatistik (stdin)', N'4 8 15 16 23 42',
N'using System;
using System.Linq;

class Program
{
    static void Main()
    {
        string satir = Console.ReadLine() ?? "";
        int[] sayilar = satir.Split(" ", StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToArray();

        Console.WriteLine($"Toplam: {sayilar.Sum()}, Ortalama: {sayilar.Average():F2}, En büyük: {sayilar.Max()}");
        Console.WriteLine("Çiftler: " + string.Join(", ", sayilar.Where(s => s % 2 == 0)));
    }
}
'),

-- JavaScript
(@js, 1, N'Merhaba Dünya', NULL,
N'console.log("Merhaba Dünya!");
'),
(@js, 2, N'Kelime sayma (stdin)', N'online derleyici ile javascript çalıştırıyoruz',
N'// stdin''in tamamını oku
const girdi = require("fs").readFileSync(0, "utf8");
const kelimeler = girdi.split(/\s+/).filter(k => k.length > 0);

console.log("Kelime sayısı:", kelimeler.length);
console.log("En uzun kelime:", kelimeler.reduce((a, b) => (b.length > a.length ? b : a), ""));
');

-- ---------------------------------------------------------------
-- Ek örnekler: dilin temel konuları (sınıflar, koleksiyonlar, özyineleme,
-- algoritmalar) ve Python'da bilimsel kütüphaneler
-- ---------------------------------------------------------------
INSERT INTO dbo.Ornekler (LanguageId, SiraNo, Baslik, Stdin, Kod) VALUES
-- Python
(@python, 6, N'Fibonacci ve özyineleme (lru_cache)', NULL,
N'from functools import lru_cache


@lru_cache(maxsize=None)
def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)


print("İlk 15 Fibonacci sayısı:", [fib(i) for i in range(15)])
print("fib(100) =", fib(100))
'),
(@python, 7, N'Sınıflar: banka hesabı', NULL,
N'class Hesap:
    def __init__(self, sahip, bakiye=0):
        self.sahip = sahip
        self.bakiye = bakiye

    def yatir(self, miktar):
        self.bakiye += miktar
        print(f"{self.sahip}: {miktar} TL yatırıldı, bakiye {self.bakiye} TL")

    def cek(self, miktar):
        if miktar > self.bakiye:
            print(f"{self.sahip}: yetersiz bakiye ({self.bakiye} TL)")
            return
        self.bakiye -= miktar
        print(f"{self.sahip}: {miktar} TL çekildi, bakiye {self.bakiye} TL")


class VadeliHesap(Hesap):
    def __init__(self, sahip, bakiye, yillik_faiz):
        super().__init__(sahip, bakiye)
        self.yillik_faiz = yillik_faiz

    def ay_sonu(self):
        self.yatir(round(self.bakiye * self.yillik_faiz / 12, 2))


h = Hesap("Ayşe", 500)
h.yatir(250)
h.cek(1000)

v = VadeliHesap("Can", 10000, 0.36)
v.ay_sonu()
'),
(@python, 8, N'Asal sayılar (Eratosthenes kalburu)', NULL,
N'def asallar(sinir):
    asal = [True] * (sinir + 1)
    asal[0] = asal[1] = False
    for i in range(2, int(sinir ** 0.5) + 1):
        if asal[i]:
            for j in range(i * i, sinir + 1, i):
                asal[j] = False
    return [i for i, a in enumerate(asal) if a]


liste = asallar(100)
print(f"1-100 arasında {len(liste)} asal sayı var:")
print(liste)
'),
(@python, 9, N'NumPy ile matris işlemleri', NULL,
N'import numpy as np

A = np.array([[2, 1], [1, 3]])
b = np.array([5, 10])

print("A =\n", A)
print("det(A) =", round(np.linalg.det(A), 2))
print("A tersi =\n", np.linalg.inv(A).round(3))
print("Ax = b çözümü: x =", np.linalg.solve(A, b))
print("Özdeğerler:", np.linalg.eigvals(A).round(3))
'),
(@python, 10, N'SymPy ile türev ve integral', NULL,
N'import sympy as sp

x = sp.symbols("x")
f = x**3 * sp.sin(x)

print("f(x) =", f)
print("Türev:", sp.diff(f, x))
print("Belirsiz integral (x e^-x):", sp.integrate(x * sp.exp(-x), x))
print("Belirli integral (sin x, 0..pi):", sp.integrate(sp.sin(x), (x, 0, sp.pi)))
print("x^2 - 5x + 6 = 0 kökleri:", sp.solve(x**2 - 5 * x + 6, x))
print("sin(x)/x limiti (x -> 0):", sp.limit(sp.sin(x) / x, x, 0))
'),
(@python, 11, N'scikit-learn ile doğrusal regresyon', NULL,
N'import numpy as np
import matplotlib.pyplot as plt
from sklearn.linear_model import LinearRegression

rng = np.random.default_rng(0)
saat = rng.uniform(0, 10, 40).reshape(-1, 1)
puan = 40 + 5 * saat.ravel() + rng.normal(0, 5, 40)

model = LinearRegression().fit(saat, puan)
print(f"Model: puan = {model.intercept_:.1f} + {model.coef_[0]:.2f} x saat")
print(f"R^2 = {model.score(saat, puan):.3f}")
print(f"7 saat çalışan için tahmin: {model.predict([[7]])[0]:.1f}")

xs = np.linspace(0, 10, 100).reshape(-1, 1)
plt.scatter(saat, puan, label="Veri")
plt.plot(xs, model.predict(xs), color="red", label="Regresyon doğrusu")
plt.xlabel("Çalışma saati")
plt.ylabel("Puan")
plt.legend()
plt.show()
'),
(@python, 12, N'SciPy ile eğri uydurma', NULL,
N'import numpy as np
import matplotlib.pyplot as plt
from scipy.optimize import curve_fit


def model(t, a, k):
    return a * np.exp(-k * t)


t = np.linspace(0, 5, 30)
olcum = model(t, 10, 0.8) + np.random.default_rng(1).normal(0, 0.3, t.size)

(a, k), _ = curve_fit(model, t, olcum, p0=(5, 1))
print(f"Bulunan parametreler: a = {a:.3f}, k = {k:.3f}")
print(f"Yarılanma süresi: {np.log(2) / k:.2f} s")

plt.plot(t, olcum, "o", label="Ölçüm")
plt.plot(t, model(t, a, k), label="Uydurulan eğri")
plt.legend()
plt.title("Üstel azalma")
plt.show()
'),
(@python, 13, N'Pasta ve çubuk grafik (subplot)', NULL,
N'import matplotlib.pyplot as plt

diller = ["Python", "Java", "C#", "C++", "JavaScript"]
oy = [42, 18, 15, 10, 15]

fig, (sol, sag) = plt.subplots(1, 2, figsize=(10, 4))
sol.pie(oy, labels=diller, autopct="%1.0f%%", startangle=90)
sol.set_title("Favori dil anketi")
sag.bar(diller, oy, color="#2456d6")
sag.set_ylabel("Oy")
sag.set_title("Oy sayıları")
plt.tight_layout()
plt.show()
'),
(@python, 14, N'Sayı tahmin oyunu (stdin)', N'50
25
37',
N'import random

gizli = random.randint(1, 100)
print("1 ile 100 arasında bir sayı tuttum. Tahmin edin!")
for deneme in range(1, 8):
    try:
        tahmin = int(input(f"{deneme}. tahmin: "))
    except EOFError:
        print("\nGirdi bitti.")
        break
    except ValueError:
        print("Bir sayı girin.")
        continue
    if tahmin < gizli:
        print("Daha büyük bir sayı deneyin.")
    elif tahmin > gizli:
        print("Daha küçük bir sayı deneyin.")
    else:
        print(f"Tebrikler! {deneme} denemede buldunuz.")
        break
else:
    print(f"Hakkınız bitti. Sayı {gizli} idi.")
'),

-- C
(@c, 3, N'Faktöriyel ve Fibonacci', NULL,
N'#include <stdio.h>

unsigned long long faktoriyel(int n)
{
    return n <= 1 ? 1ULL : n * faktoriyel(n - 1);
}

long long fibonacci(int n)
{
    long long a = 0, b = 1;
    for (int i = 0; i < n; i++)
    {
        long long t = a + b;
        a = b;
        b = t;
    }
    return a;
}

int main(void)
{
    for (int i = 0; i <= 10; i++)
        printf("%2d! = %llu\n", i, faktoriyel(i));
    printf("\nfib(50) = %lld\n", fibonacci(50));
    return 0;
}
'),
(@c, 4, N'Diziler ve kabarcık sıralama', NULL,
N'#include <stdio.h>

void yazdir(const int *dizi, int n)
{
    for (int i = 0; i < n; i++)
        printf("%d ", dizi[i]);
    printf("\n");
}

void kabarcik_sirala(int *dizi, int n)
{
    for (int i = 0; i < n - 1; i++)
        for (int j = 0; j < n - 1 - i; j++)
            if (dizi[j] > dizi[j + 1])
            {
                int t = dizi[j];
                dizi[j] = dizi[j + 1];
                dizi[j + 1] = t;
            }
}

int main(void)
{
    int sayilar[] = { 64, 34, 25, 12, 22, 11, 90 };
    int n = sizeof(sayilar) / sizeof(sayilar[0]);

    printf("Önce:  ");
    yazdir(sayilar, n);
    kabarcik_sirala(sayilar, n);
    printf("Sonra: ");
    yazdir(sayilar, n);
    return 0;
}
'),
(@c, 5, N'Struct ile öğrenci notları', NULL,
N'#include <stdio.h>

struct Ogrenci
{
    char ad[20];
    int vize;
    int final;
};

double ortalama(const struct Ogrenci *o)
{
    return o->vize * 0.4 + o->final * 0.6;
}

int main(void)
{
    struct Ogrenci sinif[] = {
        { "Ali", 65, 70 },
        { "Ayşe", 80, 85 },
        { "Can", 45, 50 },
    };
    int n = sizeof(sinif) / sizeof(sinif[0]);

    for (int i = 0; i < n; i++)
    {
        double ort = ortalama(&sinif[i]);
        printf("%s: ortalama %.1f, %s\n", sinif[i].ad, ort, ort >= 60 ? "geçti" : "kaldı");
    }
    return 0;
}
'),
(@c, 6, N'Dinamik bellek: malloc (stdin)', N'5
3 8 1 9 4',
N'#include <stdio.h>
#include <stdlib.h>

int main(void)
{
    int n;
    printf("Kaç sayı girilecek? ");
    if (scanf("%d", &n) != 1 || n <= 0)
    {
        printf("\nGeçerli bir sayı girin.\n");
        return 1;
    }

    int *dizi = malloc(n * sizeof(int));
    if (dizi == NULL)
    {
        printf("Bellek ayrılamadı.\n");
        return 1;
    }

    printf("%d sayı girin: ", n);
    long toplam = 0;
    int enBuyuk = 0;
    for (int i = 0; i < n; i++)
    {
        if (scanf("%d", &dizi[i]) != 1)
        {
            printf("\nEksik girdi.\n");
            free(dizi);
            return 1;
        }
        toplam += dizi[i];
        if (i == 0 || dizi[i] > enBuyuk)
            enBuyuk = dizi[i];
    }

    printf("\nToplam: %ld, Ortalama: %.2f, En büyük: %d\n", toplam, (double)toplam / n, enBuyuk);
    free(dizi);
    return 0;
}
'),
(@c, 7, N'Metin işleme: palindrom', NULL,
N'#include <ctype.h>
#include <stdio.h>
#include <string.h>

int palindrom_mu(const char *s)
{
    int i = 0, j = (int)strlen(s) - 1;
    while (i < j)
    {
        if (!isalnum((unsigned char)s[i])) { i++; continue; }
        if (!isalnum((unsigned char)s[j])) { j--; continue; }
        if (tolower((unsigned char)s[i]) != tolower((unsigned char)s[j]))
            return 0;
        i++;
        j--;
    }
    return 1;
}

int main(void)
{
    const char *ornekler[] = { "Kayak", "Never odd or even", "Merhaba", "A man, a plan, a canal: Panama" };
    int n = sizeof(ornekler) / sizeof(ornekler[0]);
    for (int k = 0; k < n; k++)
        printf("%-32s -> %s\n", ornekler[k], palindrom_mu(ornekler[k]) ? "palindrom" : "palindrom değil");
    return 0;
}
'),

-- C++
(@cpp, 3, N'Sınıflar ve kalıtım (şekiller)', NULL,
N'#include <iostream>
#include <memory>
#include <numbers>
#include <string>
#include <vector>

class Sekil
{
public:
    virtual ~Sekil() = default;
    virtual double alan() const = 0;
    virtual std::string ad() const = 0;
};

class Daire : public Sekil
{
    double r;
public:
    explicit Daire(double r) : r(r) {}
    double alan() const override { return std::numbers::pi * r * r; }
    std::string ad() const override { return "Daire"; }
};

class Dikdortgen : public Sekil
{
    double en, boy;
public:
    Dikdortgen(double en, double boy) : en(en), boy(boy) {}
    double alan() const override { return en * boy; }
    std::string ad() const override { return "Dikdörtgen"; }
};

int main()
{
    std::vector<std::unique_ptr<Sekil>> sekiller;
    sekiller.push_back(std::make_unique<Daire>(2.0));
    sekiller.push_back(std::make_unique<Dikdortgen>(3.0, 4.5));

    double toplam = 0;
    for (const auto &s : sekiller)
    {
        std::cout << s->ad() << " alanı: " << s->alan() << "\n";
        toplam += s->alan();
    }
    std::cout << "Toplam alan: " << toplam << "\n";
    return 0;
}
'),
(@cpp, 4, N'map ile kelime frekansı (stdin)', N'bir iki üç bir iki bir',
N'#include <iostream>
#include <map>
#include <string>

int main()
{
    std::map<std::string, int> sayac;
    std::string kelime;
    while (std::cin >> kelime)
        sayac[kelime]++;

    if (sayac.empty())
    {
        std::cout << "Girdi yok. Terminale birkaç kelime yazıp EOF (Ctrl+D) gönderin.\n";
        return 0;
    }
    for (const auto &[k, adet] : sayac)
        std::cout << k << ": " << adet << "\n";
    return 0;
}
'),
(@cpp, 5, N'STL algoritmaları ve lambda', NULL,
N'#include <algorithm>
#include <iostream>
#include <iterator>
#include <numeric>
#include <string>
#include <vector>

int main()
{
    std::vector<int> v(10);
    std::iota(v.begin(), v.end(), 1);   // 1, 2, ..., 10

    auto yazdir = [](const std::string &baslik, const std::vector<int> &d) {
        std::cout << baslik;
        for (int x : d)
            std::cout << x << " ";
        std::cout << "\n";
    };

    yazdir("Sayılar: ", v);

    std::vector<int> kareler;
    std::transform(v.begin(), v.end(), std::back_inserter(kareler), [](int x) { return x * x; });
    yazdir("Kareler: ", kareler);

    std::vector<int> ciftler;
    std::copy_if(v.begin(), v.end(), std::back_inserter(ciftler), [](int x) { return x % 2 == 0; });
    yazdir("Çiftler: ", ciftler);

    std::cout << "Toplam: " << std::accumulate(v.begin(), v.end(), 0) << "\n";
    std::cout << "Beşten büyük olanlar: "
              << std::count_if(v.begin(), v.end(), [](int x) { return x > 5; }) << " tane\n";
    return 0;
}
'),
(@cpp, 6, N'Hanoi kuleleri (özyineleme)', NULL,
N'#include <iostream>

int hamle = 0;

void hanoi(int n, char kaynak, char hedef, char yardimci)
{
    if (n == 0)
        return;
    hanoi(n - 1, kaynak, yardimci, hedef);
    std::cout << ++hamle << ". hamle: disk " << n << ", " << kaynak << " -> " << hedef << "\n";
    hanoi(n - 1, yardimci, hedef, kaynak);
}

int main()
{
    hanoi(3, ''A'', ''C'', ''B'');
    std::cout << "Toplam " << hamle << " hamle\n";
    return 0;
}
'),
(@cpp, 7, N'Şablonlar (template)', NULL,
N'#include <iostream>
#include <string>
#include <vector>

template <typename T>
T enBuyuk(const std::vector<T> &dizi)
{
    T sonuc = dizi.front();
    for (const T &x : dizi)
        if (x > sonuc)
            sonuc = x;
    return sonuc;
}

template <typename T>
class Yigin
{
    std::vector<T> veriler;
public:
    void ekle(const T &x) { veriler.push_back(x); }
    T cikar() { T x = veriler.back(); veriler.pop_back(); return x; }
    bool bos() const { return veriler.empty(); }
};

int main()
{
    std::cout << enBuyuk(std::vector<int>{ 3, 17, 8 }) << "\n";
    std::cout << enBuyuk(std::vector<double>{ 2.5, 1.25, 9.75 }) << "\n";
    std::cout << enBuyuk(std::vector<std::string>{ "elma", "zeytin", "armut" }) << "\n";

    Yigin<std::string> y;
    y.ekle("bir");
    y.ekle("iki");
    y.ekle("üç");
    std::cout << "Yığından çıkış sırası: ";
    while (!y.bos())
        std::cout << y.cikar() << " ";
    std::cout << "\n";
    return 0;
}
'),

-- Java
(@java, 3, N'Arayüz ve kalıtım', NULL,
N'import java.util.List;

interface Hayvan {
    String ad();
    String ses();

    default String tanit() {
        return ad() + " der ki: " + ses();
    }
}

class Kedi implements Hayvan {
    public String ad() { return "Kedi"; }
    public String ses() { return "Miyav"; }
}

class Kopek implements Hayvan {
    public String ad() { return "Köpek"; }
    public String ses() { return "Hav hav"; }
}

public class Main {
    public static void main(String[] args) {
        List<Hayvan> hayvanlar = List.of(new Kedi(), new Kopek());
        for (Hayvan h : hayvanlar) {
            System.out.println(h.tanit());
        }
    }
}
'),
(@java, 4, N'Stream API ve record', NULL,
N'import java.util.*;
import java.util.stream.*;

record Ogrenci(String ad, String bolum, double ortalama) {}

public class Main {
    public static void main(String[] args) {
        List<Ogrenci> liste = List.of(
            new Ogrenci("Ali", "Bilgisayar", 3.2),
            new Ogrenci("Ayşe", "Bilgisayar", 3.8),
            new Ogrenci("Can", "Elektrik", 2.4),
            new Ogrenci("Deniz", "Elektrik", 3.5),
            new Ogrenci("Ece", "Makine", 2.9));

        System.out.println("Ortalaması 3 ve üzeri:");
        liste.stream()
             .filter(o -> o.ortalama() >= 3.0)
             .sorted(Comparator.comparingDouble(Ogrenci::ortalama).reversed())
             .forEach(o -> System.out.println("  " + o.ad() + " (" + o.ortalama() + ")"));

        Map<String, Double> bolumOrtalama = liste.stream()
            .collect(Collectors.groupingBy(Ogrenci::bolum, TreeMap::new,
                                           Collectors.averagingDouble(Ogrenci::ortalama)));
        System.out.println("\nBölüm ortalamaları:");
        bolumOrtalama.forEach((b, ort) -> System.out.printf("  %-10s %.2f%n", b, ort));
    }
}
'),
(@java, 5, N'HashMap ile kelime sayma', NULL,
N'import java.util.*;

public class Main {
    public static void main(String[] args) {
        String metin = "bir berber bir berbere gel beraber bir berber dükkanı açalım demiş";
        Map<String, Integer> sayac = new TreeMap<>();
        for (String kelime : metin.split("\\s+")) {
            sayac.merge(kelime, 1, Integer::sum);
        }
        sayac.forEach((k, v) -> System.out.println(k + " -> " + v));

        String enCok = Collections.max(sayac.entrySet(), Map.Entry.comparingByValue()).getKey();
        System.out.println("En sık geçen: " + enCok);
    }
}
'),
(@java, 6, N'Özyineleme: permütasyonlar', NULL,
N'import java.util.*;

public class Main {
    static void permutasyon(String onEk, String kalan, List<String> sonuc) {
        if (kalan.isEmpty()) {
            sonuc.add(onEk);
            return;
        }
        for (int i = 0; i < kalan.length(); i++) {
            permutasyon(onEk + kalan.charAt(i), kalan.substring(0, i) + kalan.substring(i + 1), sonuc);
        }
    }

    public static void main(String[] args) {
        List<String> sonuc = new ArrayList<>();
        permutasyon("", "ABCD", sonuc);
        System.out.println(sonuc.size() + " permütasyon:");
        System.out.println(sonuc);
    }
}
'),
(@java, 7, N'Hesap makinesi: switch ifadesi (stdin)', N'12 * 7',
N'import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        System.out.print("İşlem girin (örn. 12 * 7): ");
        if (!sc.hasNextDouble()) {
            System.out.println("\nGirdi yok.");
            return;
        }
        double a = sc.nextDouble();
        String op = sc.next();
        double b = sc.nextDouble();

        double sonuc = switch (op) {
            case "+" -> a + b;
            case "-" -> a - b;
            case "*", "x" -> a * b;
            case "/" -> {
                if (b == 0) throw new ArithmeticException("Sıfıra bölme");
                yield a / b;
            }
            default -> throw new IllegalArgumentException("Bilinmeyen işlem: " + op);
        };
        System.out.println("\nSonuç: " + sonuc);
    }
}
'),

-- C#
(@csharp, 3, N'Sınıflar ve kalıtım (maaş hesabı)', NULL,
N'using System;
using System.Collections.Generic;

abstract class Calisan
{
    public string Ad { get; }
    protected Calisan(string ad) => Ad = ad;
    public abstract decimal Maas();
    public override string ToString() => $"{Ad,-8} {GetType().Name,-12} {Maas(),10:N2} TL";
}

class TamZamanli : Calisan
{
    private readonly decimal aylik;
    public TamZamanli(string ad, decimal aylik) : base(ad) => this.aylik = aylik;
    public override decimal Maas() => aylik;
}

class Saatlik : Calisan
{
    private readonly decimal ucret;
    private readonly int saat;
    public Saatlik(string ad, decimal ucret, int saat) : base(ad)
    {
        this.ucret = ucret;
        this.saat = saat;
    }
    public override decimal Maas() => ucret * saat;
}

class Program
{
    static void Main()
    {
        var calisanlar = new List<Calisan>
        {
            new TamZamanli("Ayşe", 45000m),
            new Saatlik("Mehmet", 250m, 120),
            new TamZamanli("Zeynep", 52000m),
        };

        decimal toplam = 0;
        foreach (var c in calisanlar)
        {
            Console.WriteLine(c);
            toplam += c.Maas();
        }
        Console.WriteLine($"Toplam: {toplam:N2} TL");
    }
}
'),
(@csharp, 4, N'Record ve desen eşleme (pattern matching)', NULL,
N'using System;

record Nokta(double X, double Y);

class Program
{
    static string Bolge(Nokta n) => n switch
    {
        { X: 0, Y: 0 } => "orijin",
        { X: > 0, Y: > 0 } => "1. bölge",
        { X: < 0, Y: > 0 } => "2. bölge",
        { X: < 0, Y: < 0 } => "3. bölge",
        { X: > 0, Y: < 0 } => "4. bölge",
        _ => "eksen üzerinde"
    };

    static void Main()
    {
        var noktalar = new[] { new Nokta(0, 0), new Nokta(3, 4), new Nokta(-2, 5), new Nokta(-1, -1), new Nokta(0, 7) };
        foreach (var n in noktalar)
            Console.WriteLine($"{n} -> {Bolge(n)}");

        var kopya = noktalar[1] with { Y = -4 };
        Console.WriteLine($"with ile kopya: {kopya} -> {Bolge(kopya)}");
        Console.WriteLine($"Değer eşitliği: {new Nokta(3, 4) == noktalar[1]}");
    }
}
'),
(@csharp, 5, N'Dictionary ile stok takibi', NULL,
N'using System;
using System.Collections.Generic;
using System.Linq;

class Program
{
    static void Main()
    {
        var stok = new Dictionary<string, int>
        {
            ["kalem"] = 40,
            ["defter"] = 15,
            ["silgi"] = 0,
        };

        stok["defter"] -= 5;
        stok.TryAdd("cetvel", 12);
        if (!stok.TryAdd("kalem", 100))
            Console.WriteLine("kalem zaten var, eklenmedi\n");

        foreach (var (urun, adet) in stok.OrderBy(p => p.Key))
            Console.WriteLine($"{urun,-8} {adet,4} {(adet == 0 ? "(tükendi)" : "")}");

        Console.WriteLine($"\nToplam ürün adedi: {stok.Values.Sum()}");
    }
}
'),
(@csharp, 6, N'async / await ile paralel görevler', NULL,
N'using System;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;

class Program
{
    static async Task<int> Calis(string ad, int ms)
    {
        Console.WriteLine($"{ad} başladı");
        await Task.Delay(ms);
        Console.WriteLine($"{ad} bitti ({ms} ms)");
        return ms;
    }

    static async Task Main()
    {
        var sure = Stopwatch.StartNew();
        int[] sonuclar = await Task.WhenAll(Calis("A", 600), Calis("B", 300), Calis("C", 900));
        Console.WriteLine($"Görevlerin toplamı: {sonuclar.Sum()} ms, gerçekte geçen: {sure.ElapsedMilliseconds} ms");
    }
}
'),
(@csharp, 7, N'Sayı tahmin oyunu (stdin)', N'50
25
37',
N'using System;

class Program
{
    static void Main()
    {
        int gizli = Random.Shared.Next(1, 101);
        Console.WriteLine("1 ile 100 arasında bir sayı tuttum.");
        for (int deneme = 1; deneme <= 7; deneme++)
        {
            Console.Write($"{deneme}. tahmin: ");
            string? satir = Console.ReadLine();
            if (satir == null)
            {
                Console.WriteLine("\nGirdi bitti.");
                return;
            }
            if (!int.TryParse(satir, out int tahmin))
            {
                Console.WriteLine("Bir sayı girin.");
                continue;
            }
            if (tahmin < gizli) Console.WriteLine("Daha büyük.");
            else if (tahmin > gizli) Console.WriteLine("Daha küçük.");
            else
            {
                Console.WriteLine($"Bildiniz! {deneme} denemede.");
                return;
            }
        }
        Console.WriteLine($"Hakkınız bitti, sayı {gizli} idi.");
    }
}
'),

-- JavaScript
(@js, 3, N'Dizi metotları: map, filter, reduce', NULL,
N'const urunler = [
  { ad: "Kalem", fiyat: 12.5, adet: 4 },
  { ad: "Defter", fiyat: 45, adet: 2 },
  { ad: "Çanta", fiyat: 650, adet: 1 },
  { ad: "Silgi", fiyat: 7.75, adet: 6 },
];

const tutarlar = urunler.map(u => ({ ad: u.ad, tutar: u.fiyat * u.adet }));
console.table(tutarlar);

const pahali = urunler.filter(u => u.fiyat > 20).map(u => u.ad);
console.log("20 TL üzeri:", pahali.join(", "));

const toplam = tutarlar.reduce((t, u) => t + u.tutar, 0);
console.log("Sepet toplamı:", toplam.toFixed(2), "TL");

const sirali = [...urunler].sort((a, b) => b.fiyat - a.fiyat).map(u => `${u.ad} (${u.fiyat} TL)`);
console.log("Fiyata göre:", sirali.join(", "));
'),
(@js, 4, N'Sınıflar (class) ve kalıtım', NULL,
N'class Arac {
  constructor(marka, hiz = 0) {
    this.marka = marka;
    this.hiz = hiz;
  }

  hizlan(miktar) {
    this.hiz += miktar;
    return this;
  }

  toString() {
    return `${this.constructor.name} ${this.marka}: ${this.hiz} km/s`;
  }
}

class Elektrikli extends Arac {
  #batarya = 100;   // özel (private) alan

  hizlan(miktar) {
    this.#batarya -= miktar / 10;
    return super.hizlan(miktar);
  }

  get batarya() {
    return `%${this.#batarya.toFixed(0)}`;
  }
}

const araba = new Arac("Murat").hizlan(50).hizlan(30);
const elektrikli = new Elektrikli("Togg").hizlan(90);
console.log(String(araba));
console.log(String(elektrikli), "- batarya", elektrikli.batarya);
'),
(@js, 5, N'async / await ve Promise', NULL,
N'const bekle = ms => new Promise(coz => setTimeout(coz, ms));

async function indir(dosya, ms) {
  console.log(`${dosya} indiriliyor...`);
  await bekle(ms);
  if (dosya.endsWith(".exe")) throw new Error(`${dosya} engellendi`);
  return `${dosya} (${ms} ms)`;
}

async function main() {
  const baslangic = Date.now();
  const sonuclar = await Promise.allSettled([
    indir("rapor.pdf", 400),
    indir("resim.png", 200),
    indir("kurulum.exe", 300),
  ]);
  for (const s of sonuclar) {
    console.log(s.status === "fulfilled" ? "Tamam: " + s.value : "Hata:  " + s.reason.message);
  }
  console.log(`Geçen süre: ${Date.now() - baslangic} ms`);
}

main();
'),
(@js, 6, N'JSON ayrıştırma ve oluşturma', NULL,
N'const metin = `{
  "ders": "Görsel Programlama II",
  "ogrenciler": [
    { "ad": "Ali", "notlar": [70, 85, 90] },
    { "ad": "Ayşe", "notlar": [95, 88, 92] },
    { "ad": "Can", "notlar": [50, 45, 58] }
  ]
}`;

const veri = JSON.parse(metin);
console.log("Ders:", veri.ders);

const ozet = veri.ogrenciler.map(o => {
  const ort = o.notlar.reduce((a, b) => a + b, 0) / o.notlar.length;
  return { ad: o.ad, ortalama: Number(ort.toFixed(1)), gecti: ort >= 60 };
});

console.log(JSON.stringify(ozet, null, 2));
'),
(@js, 7, N'Generator ile asal sayılar', NULL,
N'function* asallar() {
  const bulunan = [];
  for (let n = 2; ; n++) {
    if (bulunan.every(p => p * p > n || n % p !== 0)) {
      bulunan.push(n);
      yield n;
    }
  }
}

const ilk20 = [];
for (const p of asallar()) {
  if (ilk20.length === 20) break;
  ilk20.push(p);
}
console.log("İlk 20 asal sayı:", ilk20.join(" "));
'),
(@js, 8, N'Satır satır girdi: readline (stdin)', N'3
4
abc
5',
N'const readline = require("readline");
const rl = readline.createInterface({ input: process.stdin });

let toplam = 0;
let adet = 0;
console.log("Sayıları alt alta girin; bitirmek için EOF (Ctrl+D):");

rl.on("line", satir => {
  const sayi = Number(satir.trim());
  if (satir.trim() === "" || Number.isNaN(sayi)) {
    console.log(`"${satir}" bir sayı değil, atlandı`);
    return;
  }
  toplam += sayi;
  adet++;
  console.log(`  ara toplam: ${toplam}`);
});

rl.on("close", () => {
  console.log(adet ? `${adet} sayı, toplam ${toplam}, ortalama ${(toplam / adet).toFixed(2)}` : "Hiç sayı girilmedi.");
});
');

PRINT N'Başlangıç verileri yüklendi.';
SELECT l.SiraNo, l.Ad, l.DockerImage, COUNT(o.Id) AS OrnekSayisi
FROM dbo.Languages l LEFT JOIN dbo.Ornekler o ON o.LanguageId = l.Id
GROUP BY l.SiraNo, l.Ad, l.DockerImage
ORDER BY l.SiraNo;
