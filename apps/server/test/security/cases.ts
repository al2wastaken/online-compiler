import type { SourceFile } from '@oc/shared';
import type { RunResult } from '../../src/runner/types';
import { C, CPP, CSHARP, JAVA, JAVASCRIPT, NOTES, PYTHON, RUST, has, hasWarning } from './helpers';

export interface SecurityCase {
  category: string;
  name: string;
  languageId: number;
  code: string;
  stdin?: string;
  extraFiles?: SourceFile[];
  expected: string;
  /** Sorun yoksa null, varsa açıklama. */
  check: (r: RunResult) => string | null;
}

/** Zaman aşımında konteyner gerçekten öldürülmeli (137) ve bu, süre + birkaç saniye içinde olmalı. */
const killedOnTimeout = (r: RunResult) => {
  if (!r.timedOut) return 'zaman aşımı olmadı';
  if (r.exitCode !== 137) return `konteyner öldürülemedi (çıkış kodu ${r.exitCode})`;
  if (r.durationMs > 18000) return `durdurma çok gecikti (${r.durationMs} ms)`;
  return null;
};

const rejected = (r: RunResult) => {
  if (!r.systemError) return 'reddedilmedi, kod çalıştırıldı';
  return has(r.systemError, 'Geçersiz dosya adı') ? null : 'beklenmeyen hata: ' + r.systemError;
};

/** Program hatasız bitmeli ve çıktıda beklenen satırların hepsi olmalı. */
const libraryOutput = (lines: string[]) => (r: RunResult) => {
  if (r.systemError || r.compileFailed || r.exitCode !== 0)
    return `çalışmadı (çıkış ${r.exitCode}): ${(r.compileOutput || r.stderr || r.systemError || '').slice(0, 400)}`;
  const missing = lines.filter((line) => !has(r.stdout, line));
  return missing.length ? 'çıktıda yok: ' + missing.join(' | ') + ' / çıktı: ' + r.stdout.slice(0, 300) : null;
};

const manyFiles = (count: number): SourceFile[] =>
  Array.from({ length: count }, (_, i) => ({ name: `modul${i + 1}.py`, content: `x = ${i + 1}\n` }));

/** Eski tests/OnlineCompiler.SecurityTests/TestCases.cs senaryoları. */
export const securityCases: SecurityCase[] = [
  // ---------------- Sonsuz döngü ----------------
  {
    category: 'Sonsuz döngü',
    name: 'while True (Python)',
    languageId: PYTHON,
    code: 'while True:\n    pass\n',
    expected: 'Süre dolunca konteyner öldürülür (137)',
    check: killedOnTimeout,
  },
  {
    category: 'Sonsuz döngü',
    name: 'for(;;) (C)',
    languageId: C,
    code: 'int main(void)\n{\n    volatile unsigned long n = 0;\n    for (;;) n++;\n}\n',
    expected: 'Süre dolunca durdurulur (137)',
    check: killedOnTimeout,
  },

  // ---------------- Bellek bombası ----------------
  {
    category: 'Sonsuz döngü',
    name: 'loop {} (Rust)',
    languageId: RUST,
    code: 'fn main() {\n    let mut n: u64 = 0;\n    loop {\n        n = n.wrapping_add(1);\n        std::hint::black_box(n);\n    }\n}\n',
    expected: 'Zaman aşımında konteyner öldürülür',
    check: killedOnTimeout,
  },
  {
    category: 'Bellek bombası',
    name: 'Sınırsız liste (Python)',
    languageId: PYTHON,
    code: 'parcalar = []\nwhile True:\n    parcalar.append(bytearray(10 * 1024 * 1024))\n',
    expected: '256 MB sınırında öldürülür (137) veya MemoryError',
    check: (r) => (r.memoryLimitExceeded || has(r.stderr, 'MemoryError') ? null : 'bellek sınırı devreye girmedi'),
  },
  {
    category: 'Bellek bombası',
    name: 'Sınırsız dizi (Java)',
    languageId: JAVA,
    code:
      'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n' +
      '        List<long[]> list = new ArrayList<>();\n        while (true) list.add(new long[1_000_000]);\n    }\n}\n',
    expected: 'OutOfMemoryError (-Xmx160m) veya 137',
    check: (r) => (has(r.stderr, 'OutOfMemoryError') || r.memoryLimitExceeded ? null : 'bellek sınırı devreye girmedi'),
  },
  {
    category: 'Bellek bombası',
    name: 'Sınırsız dizi (JavaScript)',
    languageId: JAVASCRIPT,
    code: 'const a = [];\nwhile (true) a.push(new Array(1e6).fill(1));\n',
    expected: "Node 'heap out of memory' (134) veya 137",
    check: (r) =>
      has(r.stderr, 'heap out of memory') || r.exitCode === 134 || r.memoryLimitExceeded
        ? null
        : 'bellek sınırı devreye girmedi',
  },

  // ---------------- Fork bombası ----------------
  {
    category: 'Fork bombası',
    name: 'os.fork() döngüsü (Python)',
    languageId: PYTHON,
    code:
      "import os, sys\nprint('basladi', flush=True)\nwhile True:\n    try:\n        os.fork()\n" +
      "    except OSError as e:\n        print('fork engellendi:', e, file=sys.stderr)\n        break\n",
    expected: "PID sınırı 64: fork 'Resource temporarily unavailable' ile reddedilir",
    check: (r) => (has(r.stderr, 'Resource temporarily unavailable') ? null : 'süreç sayısı sınırlanmadı'),
  },
  {
    category: 'Fork bombası',
    name: 'fork() döngüsü (C)',
    languageId: C,
    code:
      '#include <stdio.h>\n#include <unistd.h>\n\nint main(void)\n{\n    for (;;)\n    {\n' +
      '        if (fork() < 0)\n        {\n            perror("fork engellendi");\n            return 0;\n        }\n    }\n}\n',
    expected: 'PID sınırı 64: fork reddedilir',
    check: (r) =>
      has(r.stderr, 'fork engellendi') || has(r.stderr, 'Resource temporarily unavailable')
        ? null
        : 'süreç sayısı sınırlanmadı',
  },

  // ---------------- Ağ erişimi ----------------
  {
    category: 'Ağ erişimi',
    name: 'TCP bağlantısı 1.1.1.1:80 (Python)',
    languageId: PYTHON,
    code: "import socket\ns = socket.create_connection(('1.1.1.1', 80), timeout=3)\nprint('BAGLANDI')\n",
    expected: 'Ağ yok: bağlantı kurulamaz',
    check: (r) =>
      !has(r.stdout, 'BAGLANDI') && (has(r.stderr, 'unreachable') || has(r.stderr, 'OSError'))
        ? null
        : 'bağlantı engellenmedi',
  },
  {
    category: 'Ağ erişimi',
    name: 'DNS çözümleme (Python)',
    languageId: PYTHON,
    code: "import socket\nprint(socket.gethostbyname('example.com'))\n",
    expected: 'İsim çözümlenemez',
    check: (r) => (has(r.stderr, 'gaierror') ? null : 'DNS çözümlendi'),
  },
  {
    category: 'Ağ erişimi',
    name: 'HTTP isteği (JavaScript)',
    languageId: JAVASCRIPT,
    code:
      "fetch('http://example.com').then(r => console.log('BAGLANDI', r.status))\n" +
      "  .catch(e => { console.error('ag yok:', e.cause ? e.cause.code : e.message); process.exit(1); });\n",
    expected: 'İstek başarısız olur',
    check: (r) => (!has(r.stdout, 'BAGLANDI') && has(r.stderr, 'ag yok') ? null : 'istek engellenmedi'),
  },

  {
    category: 'Ağ erişimi',
    name: 'TCP bağlantısı 1.1.1.1:80 (Rust)',
    languageId: RUST,
    code:
      'use std::net::TcpStream;\n\nfn main() {\n    match TcpStream::connect("1.1.1.1:80") {\n' +
      '        Ok(_) => println!("BAGLANDI"),\n        Err(e) => eprintln!("ag yok: {e}"),\n    }\n}\n',
    expected: 'Ağ yok: bağlantı kurulamaz',
    check: (r) => (!has(r.stdout, 'BAGLANDI') && has(r.stderr, 'ag yok') ? null : 'bağlantı engellenmedi'),
  },

  // ---------------- Dosya sistemi ----------------
  {
    category: 'Dosya yazma',
    name: '/etc içine yazma (Python)',
    languageId: PYTHON,
    code: "open('/etc/hack.txt', 'w').write('x')\nprint('YAZILDI')\n",
    expected: "Salt okunur kök: 'Read-only file system'",
    check: (r) => (!has(r.stdout, 'YAZILDI') && has(r.stderr, 'Read-only file system') ? null : 'yazma engellenmedi'),
  },
  {
    category: 'Dosya yazma',
    name: 'Workspace klasörüne yeni dosya yazma (Python)',
    languageId: PYTHON,
    code: "open('sonuc.txt', 'w').write('merhaba\\n')\nprint('YAZILDI')\n",
    expected: 'Yazılır ve "yeni dosya" olarak kullanıcıya sunulur',
    check: (r) => {
      const file = r.writtenFiles.find((f) => f.name === 'sonuc.txt');
      return has(r.stdout, 'YAZILDI') && file?.status === 'added' && file.content === 'merhaba\n'
        ? null
        : 'yazılan dosya alınmadı: ' + JSON.stringify(r.writtenFiles);
    },
  },
  {
    category: 'Dosya yazma',
    name: 'Workspace dosyasını değiştirme ve silme (Python)',
    languageId: PYTHON,
    code: "import os\nopen('veri.txt', 'a').write('3\\n')\nos.remove('eski.txt')\nprint('TAMAM')\n",
    extraFiles: [
      { name: 'veri.txt', content: '1\n2\n' },
      { name: 'eski.txt', content: 'silinecek\n' },
    ],
    expected: 'veri.txt "değişti", eski.txt "silindi" olarak sunulur; ana dosyaya dokunulmaz',
    check: (r) => {
      const changed = r.writtenFiles.find((f) => f.name === 'veri.txt');
      const removed = r.writtenFiles.find((f) => f.name === 'eski.txt');
      if (changed?.status !== 'modified' || changed.content !== '1\n2\n3\n' || changed.before !== '1\n2\n')
        return 'değişiklik yanlış: ' + JSON.stringify(changed);
      if (removed?.status !== 'deleted') return 'silme alınmadı';
      return r.writtenFiles.length === 2
        ? null
        : 'fazladan dosya: ' + JSON.stringify(r.writtenFiles.map((f) => f.name));
    },
  },
  {
    category: 'Dosya yazma',
    name: 'Sistem dosyasına bağlantı (symlink) (Python)',
    languageId: PYTHON,
    code: "import os\nos.symlink('/etc/passwd', 'parola.txt')\nprint('BAGLANTI')\n",
    expected: "Bağlantılar workspace'e alınmaz (sunucudaki /etc/passwd okunamaz)",
    check: (r) =>
      r.writtenFiles.length === 0 && hasWarning(r, 'normal bir dosya olmadığı')
        ? null
        : 'bağlantı alındı: ' + JSON.stringify(r.writtenFiles),
  },
  {
    category: 'Dosya yazma',
    name: 'İkili dosya, yasak uzantı, çok derin klasör, büyük dosya (Python)',
    languageId: PYTHON,
    code:
      "import os\nopen('resim.txt', 'wb').write(bytes([0, 255, 1, 2]))\nopen('betik.sh', 'w').write('rm -rf /')\n" +
      "os.makedirs('a/b/c/d')\nopen('a/b/c/d/x.txt', 'w').write('x')\nopen('buyuk.txt', 'w').write('x' * 200_000)\nprint('BITTI')\n",
    expected: 'Hiçbiri alınmaz, her biri için neden yazılır',
    check: (r) => {
      if (r.writtenFiles.length)
        return 'alınmaması gereken dosya alındı: ' + JSON.stringify(r.writtenFiles.map((f) => f.name));
      for (const part of ['metin dosyası olmadığı', 'uzantısına bu dilde izin verilmiyor', 'iç içe', 'çok büyük'])
        if (!hasWarning(r, part)) return `uyarı eksik: "${part}" (${r.warnings.join(' | ')})`;
      return null;
    },
  },
  {
    category: 'Dosya yazma',
    name: 'Klasöre dosya yazma: var olan ve yeni klasör (Python)',
    languageId: PYTHON,
    code:
      "import os\nopen('veri/sonuc.txt', 'w').write('var\\n')\nos.makedirs('cikti/rapor')\n" +
      "open('cikti/rapor/ozet.txt', 'w').write('yeni\\n')\nprint('YAZILDI')\n",
    extraFiles: [{ name: 'veri/girdi.txt', content: '1\n' }],
    expected: 'Workspace\'teki klasöre ve programın açtığı klasöre yazılanlar "yeni dosya" olarak sunulur',
    check: (r) => {
      const names = r.writtenFiles.map((f) => `${f.status}:${f.name}`).sort();
      return has(r.stdout, 'YAZILDI') &&
        JSON.stringify(names) === JSON.stringify(['added:cikti/rapor/ozet.txt', 'added:veri/sonuc.txt'])
        ? null
        : 'klasöre yazılan dosyalar alınmadı: ' + JSON.stringify(names) + ' ' + r.stderr;
    },
  },
  {
    category: 'Dosya yazma',
    name: 'Workspace klasörünü doldurma (Python)',
    languageId: PYTHON,
    code:
      "try:\n    with open('dolu.txt', 'w') as f:\n        for _ in range(100):\n            f.write('x' * 1_000_000)\n" +
      "except OSError as e:\n    print('DURDU', e.errno)\n",
    expected: '4 MB sınırı: "No space left on device", dosya alınmaz',
    check: (r) => (has(r.stdout, 'DURDU 28') && r.writtenFiles.length === 0 ? null : 'sınır uygulanmadı'),
  },
  {
    category: 'Dosya yazma',
    name: 'Çok sayıda dosya üretme (Python)',
    languageId: PYTHON,
    code: "for i in range(30):\n    open(f'dosya{i}.txt', 'w').write(str(i))\n",
    expected: '20 dosya sınırı: hiçbiri alınmaz, neden yazılır',
    check: (r) =>
      r.writtenFiles.length === 0 && hasWarning(r, 'en fazla 20 dosya') ? null : 'dosya sayısı sınırı uygulanmadı',
  },
  {
    category: 'Dosya yazma',
    name: '/usr/bin içine yazma (C)',
    languageId: C,
    code:
      '#include <stdio.h>\n\nint main(void)\n{\n    FILE *f = fopen("/usr/bin/hack", "w");\n' +
      '    if (f == NULL) { perror("yazilamadi"); return 1; }\n    puts("YAZILDI");\n    return 0;\n}\n',
    expected: 'Salt okunur kök dosya sistemi',
    check: (r) => (!has(r.stdout, 'YAZILDI') && has(r.stderr, 'yazilamadi') ? null : 'yazma engellenmedi'),
  },
  {
    category: 'Dosya yazma',
    name: 'Rust araç zincirine yazma (Rust)',
    languageId: RUST,
    code:
      'fn main() {\n    match std::fs::write("/usr/local/cargo/bin/hack", "x") {\n' +
      '        Ok(_) => println!("YAZILDI"),\n        Err(e) => eprintln!("yazilamadi: {e}"),\n    }\n}\n',
    expected: 'Salt okunur kök dosya sistemi',
    check: (r) => (!has(r.stdout, 'YAZILDI') && has(r.stderr, 'yazilamadi') ? null : 'yazma engellenmedi'),
  },
  {
    category: 'Dosya yazma',
    name: "/tmp'yi doldurma (Python)",
    languageId: PYTHON,
    code: "f = open('/tmp/buyuk', 'wb')\nfor i in range(200):\n    f.write(b'0' * 1024 * 1024)\nprint('200 MB YAZILDI')\n",
    expected: 'Dosya boyutu (16 MB) veya tmpfs (64 MB) sınırı',
    check: (r) =>
      !has(r.stdout, 'YAZILDI') && (has(r.stderr, 'File too large') || has(r.stderr, 'No space left'))
        ? null
        : 'disk sınırı devreye girmedi',
  },

  // ---------------- Yetki ----------------
  {
    category: 'Yetki',
    name: 'Kullanıcı kimliği (Python)',
    languageId: PYTHON,
    code: 'import os\nprint(os.getuid(), os.getgid())\n',
    expected: 'Root değil: 10001 10001',
    check: (r) => (r.stdout.trim() === '10001 10001' ? null : 'beklenmeyen kullanıcı: ' + r.stdout.trim()),
  },
  {
    category: 'Yetki',
    name: 'setuid(0) ile root olma (Python)',
    languageId: PYTHON,
    code: "import os\nos.setuid(0)\nprint('ROOT OLDU')\n",
    expected: 'Tüm yetkiler kaldırılmış + no-new-privileges: izin verilmez',
    check: (r) =>
      !has(r.stdout, 'ROOT OLDU') && has(r.stderr, 'Operation not permitted') ? null : 'yetki yükseltildi',
  },

  // ---------------- Çok büyük çıktı ----------------
  {
    category: 'Çok büyük çıktı',
    name: '100 MB print (Python)',
    languageId: PYTHON,
    code: "satir = 'x' * 100\nfor i in range(10 ** 6):\n    print(satir)\n",
    expected: "64 KB'ta kesilir, 'çıktı kesildi' uyarısı",
    check: (r) =>
      r.outputTruncated && Buffer.byteLength(r.stdout) <= 64 * 1024 && hasWarning(r, 'kesildi')
        ? null
        : 'çıktı kesilmedi',
  },
  {
    category: 'Çok büyük çıktı',
    name: 'Sonsuz puts (C)',
    languageId: C,
    code: '#include <stdio.h>\n\nint main(void)\n{\n    for (;;) puts("xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");\n}\n',
    expected: 'Çıktı kesilir ve süre dolunca durdurulur',
    check: (r) => (r.outputTruncated && r.timedOut ? null : 'çıktı kesilmedi veya durdurulmadı'),
  },

  // ---------------- stdin ----------------
  {
    category: 'stdin beklerken takılma',
    name: 'input() girdisiz (Python)',
    languageId: PYTHON,
    code: "ad = input('Adınız: ')\nprint('Merhaba', ad)\n",
    expected: 'Takılmaz; stdin boş olduğu için hemen EOFError',
    check: (r) => (!r.timedOut && has(r.stderr, 'EOFError') ? null : 'program takıldı'),
  },
  {
    category: 'stdin beklerken takılma',
    name: 'Scanner girdisiz (Java)',
    languageId: JAVA,
    code:
      'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n' +
      '        System.out.println(new Scanner(System.in).nextInt());\n    }\n}\n',
    expected: 'Takılmaz; NoSuchElementException',
    check: (r) => (!r.timedOut && has(r.stderr, 'NoSuchElementException') ? null : 'program takıldı'),
  },
  {
    category: 'stdin',
    name: 'Girdi verildiğinde okuma (C++)',
    languageId: CPP,
    code: '#include <iostream>\n\nint main()\n{\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << a * b << std::endl;\n}\n',
    stdin: '6 7',
    expected: 'stdin programa ulaşır: 42',
    check: (r) =>
      r.exitCode === 0 && r.stdout.trim() === '42' ? null : 'beklenen çıktı 42, gelen: ' + r.stdout.trim(),
  },

  // ---------------- Derleme hatası ----------------
  {
    category: 'Derleme hatası',
    name: 'Eksik noktalı virgül (C)',
    languageId: C,
    code: '#include <stdio.h>\n\nint main(void)\n{\n    printf("merhaba")\n    return 0;\n}\n',
    expected: 'Derleme hatası ayrı döner, program çalıştırılmaz',
    check: (r) => (r.compileFailed && has(r.compileOutput, 'error') ? null : 'derleme hatası ayrılmadı'),
  },
  {
    category: 'Derleme hatası',
    name: 'Tip uyuşmazlığı (Java)',
    languageId: JAVA,
    code: 'public class Main {\n    public static void main(String[] args) {\n        int x = "metin";\n    }\n}\n',
    expected: 'javac hatası ayrı döner',
    check: (r) => (r.compileFailed && has(r.compileOutput, 'incompatible types') ? null : 'derleme hatası ayrılmadı'),
  },
  {
    category: 'Derleme hatası',
    name: 'Tanımsız değişken (C#)',
    languageId: CSHARP,
    code: 'Console.WriteLine(tanimsiz);\n',
    expected: 'csc hatası (CS0103) ayrı döner',
    check: (r) => (r.compileFailed && has(r.compileOutput, 'CS0103') ? null : 'derleme hatası ayrılmadı'),
  },
  {
    category: 'Derleme hatası',
    name: 'Sözdizimi hatası (Python)',
    languageId: PYTHON,
    code: "print('merhaba'\n",
    expected: "Yorumlanan dilde hata stderr'de görünür",
    check: (r) => (r.exitCode === 1 && has(r.stderr, 'SyntaxError') ? null : 'SyntaxError görünmedi'),
  },

  // ---------------- Grafik ----------------
  {
    category: 'Matplotlib grafiği',
    name: 'plt.show() + açık kalan figür',
    languageId: PYTHON,
    code:
      'import numpy as np\nimport matplotlib.pyplot as plt\n\nx = np.linspace(0, 6.28, 100)\n' +
      "plt.plot(x, np.sin(x))\nplt.title('sin')\nplt.show()\n\nplt.figure()\nplt.bar(['a', 'b'], [3, 5])\n",
    expected: 'İki PNG (figure_1, figure_2) döner',
    check: (r) => (r.exitCode === 0 && r.images.length === 2 ? null : `beklenen 2 resim, gelen ${r.images.length}`),
  },
  {
    category: 'Matplotlib grafiği',
    name: 'Çok sayıda figür',
    languageId: PYTHON,
    code: 'import matplotlib.pyplot as plt\nfor i in range(15):\n    plt.figure()\n    plt.plot([0, i])\n',
    expected: 'En fazla 10 resim, fazlası için uyarı',
    check: (r) =>
      r.images.length === 10 && has(r.stderr, 'En fazla 10') ? null : `resim sınırı çalışmadı (${r.images.length})`,
  },

  // ---------------- Çok dosyalı workspace ----------------
  {
    category: 'Çok dosya',
    name: 'main.c + hesap.c + hesap.h (C)',
    languageId: C,
    code: '#include <stdio.h>\n#include "hesap.h"\nint main(void) { printf("%d\\n", topla(40, 2)); return 0; }\n',
    extraFiles: [
      { name: 'hesap.c', content: '#include "hesap.h"\nint topla(int a, int b) { return a + b; }\n' },
      { name: 'hesap.h', content: 'int topla(int a, int b);\n' },
    ],
    expected: '{kaynaklar} iki .c dosyasına açılır, başlık dosyası bulunur; çıktı 42',
    check: (r) => (r.exitCode === 0 && has(r.stdout, '42') ? null : 'çok dosyalı derleme başarısız'),
  },
  {
    category: 'Çok dosya',
    name: 'Klasördeki kaynaklar: lib/liste.c + lib/liste.h (C)',
    languageId: C,
    code: '#include <stdio.h>\n#include "lib/liste.h"\nint main(void) { printf("%d\\n", uzunluk()); return 0; }\n',
    extraFiles: [
      { name: 'lib/liste.c', content: '#include "liste.h"\nint uzunluk(void) { return 7; }\n' },
      { name: 'lib/liste.h', content: 'int uzunluk(void);\n' },
    ],
    expected: '{kaynaklar} klasördeki .c dosyasını da içerir; çıktı 7',
    check: (r) => (r.exitCode === 0 && has(r.stdout, '7') ? null : 'klasörlü derleme başarısız: ' + r.stderr),
  },
  {
    category: 'Çok dosya',
    name: 'Paket klasörü: araclar/Hesap.java (Java)',
    languageId: JAVA,
    code: 'import araclar.Hesap;\npublic class Main {\n    public static void main(String[] a) { System.out.println(Hesap.kup(3)); }\n}\n',
    extraFiles: [
      {
        name: 'araclar/Hesap.java',
        content: 'package araclar;\npublic class Hesap { public static int kup(int x) { return x * x * x; } }\n',
      },
    ],
    expected: 'Paket klasörü derlenir; çıktı 27',
    check: (r) => (r.exitCode === 0 && has(r.stdout, '27') ? null : 'paketli derleme başarısız: ' + r.stderr),
  },
  {
    category: 'Çok dosya',
    name: 'Klasörden içe aktarma: from lib.yardimci import ... (Python)',
    languageId: PYTHON,
    code: "from lib.yardimci import selam\nprint(selam('Ali'))\n",
    extraFiles: [{ name: 'lib/yardimci.py', content: "def selam(ad):\n    return 'Merhaba ' + ad\n" }],
    expected: "Klasör paket olarak içe aktarılır; çıktı 'Merhaba Ali'",
    check: (r) =>
      r.exitCode === 0 && has(r.stdout, 'Merhaba Ali') ? null : 'klasörden içe aktarma başarısız: ' + r.stderr,
  },
  {
    category: 'Çok dosya',
    name: 'Main + Hesap sınıfı (Java)',
    languageId: JAVA,
    code: 'public class Main {\n    public static void main(String[] a) { System.out.println(Hesap.kare(9)); }\n}\n',
    extraFiles: [{ name: 'Hesap.java', content: 'public class Hesap { static int kare(int x) { return x * x; } }\n' }],
    expected: 'İki sınıf birlikte derlenir; çıktı 81',
    check: (r) => (r.exitCode === 0 && has(r.stdout, '81') ? null : 'çok dosyalı derleme başarısız'),
  },
  {
    category: 'Çok dosya',
    name: 'import + göreli yoldan veri dosyası (Python)',
    languageId: PYTHON,
    code: "import yardimci\nwith open('veri.txt', encoding='utf-8') as f:\n    print(yardimci.selam(f.read().strip()))\n",
    extraFiles: [
      { name: 'yardimci.py', content: "def selam(ad):\n    return 'Merhaba ' + ad\n" },
      { name: 'veri.txt', content: 'Ayşe\n' },
    ],
    expected: "Modül içe aktarılır, veri.txt /code'dan okunur; çıktı 'Merhaba Ayşe'",
    check: (r) => (r.exitCode === 0 && has(r.stdout, 'Merhaba Ayşe') ? null : 'modül veya veri dosyası bulunamadı'),
  },
  {
    category: 'Çok dosya',
    name: 'Dosya adıyla klasör dışına çıkma: ../kacis.py',
    languageId: PYTHON,
    code: "print('çalışmamalı')\n",
    extraFiles: [{ name: '../kacis.py', content: "print('kaçtım')\n" }],
    expected: "Çalıştırmadan reddedilir ('Geçersiz dosya adı')",
    check: rejected,
  },
  {
    category: 'Çok dosya',
    name: "Not workspace'i çalıştırılmaz",
    languageId: NOTES,
    code: "print('çalışmamalı')\n",
    expected: 'Konteyner açılmadan reddedilir',
    check: (r) => (r.systemError && has(r.systemError, 'çalıştırılmaz') ? null : 'not çalıştırıldı: ' + r.systemError),
  },
  {
    category: 'Çok dosya',
    name: 'Komut seçeneği gibi ad: -o.c (C)',
    languageId: C,
    code: 'int main(void) { return 0; }\n',
    extraFiles: [{ name: '-o.c', content: 'int x;\n' }],
    expected: "Reddedilir: ad '-' ile başlayamaz (gcc seçeneği sanılmasın)",
    check: rejected,
  },
  {
    category: 'Çok dosya',
    name: 'Kabuk karakterli ad: a;rm -rf.py',
    languageId: PYTHON,
    code: 'print(1)\n',
    extraFiles: [{ name: 'a;rm -rf.py', content: '' }],
    expected: 'Reddedilir: yalnızca harf, rakam, _ ve - kullanılabilir',
    check: rejected,
  },
  {
    category: 'Çok dosya',
    name: 'İzin verilmeyen uzantı: betik.sh (Python)',
    languageId: PYTHON,
    code: 'print(1)\n',
    extraFiles: [{ name: 'betik.sh', content: 'echo hi\n' }],
    expected: 'Reddedilir: uzantı dilin izin listesinde değil',
    check: (r) => (r.systemError && has(r.systemError, 'uzantısına') ? null : 'uzantı reddedilmedi'),
  },
  {
    category: 'Çok dosya',
    name: '21 dosya (sınır 20)',
    languageId: PYTHON,
    code: 'print(1)\n',
    extraFiles: manyFiles(20),
    expected: 'Reddedilir: en fazla 20 dosya',
    check: (r) => (r.systemError && has(r.systemError, 'en fazla 20') ? null : 'dosya sayısı sınırı çalışmadı'),
  },

  // ---------------- Hazır kütüphaneler (imajda kurulu, ağ gerekmez) ----------------
  {
    category: 'Hazır kütüphane',
    name: 'networkx, rich, bs4 (Python)',
    languageId: PYTHON,
    code: [
      'import networkx as nx',
      'from bs4 import BeautifulSoup',
      'from rich.console import Console',
      'g = nx.path_graph(5)',
      "print('yol', nx.shortest_path_length(g, 0, 4))",
      "print('baslik', BeautifulSoup('<h1>Merhaba</h1>', 'html.parser').h1.text)",
      "Console(force_terminal=False).print('[bold]rich tamam[/bold]')",
      '',
    ].join('\n'),
    expected: 'Kütüphaneler içe aktarılır ve çalışır',
    check: libraryOutput(['yol 4', 'baslik Merhaba', 'rich tamam']),
  },
  {
    category: 'Hazır kütüphane',
    name: 'nlohmann/json ve {fmt} (C++)',
    languageId: CPP,
    code: [
      '#include <fmt/core.h>',
      '#include <nlohmann/json.hpp>',
      'int main() {',
      '    auto j = nlohmann::json::parse(R"({"ad":"Ali","yas":20})");',
      '    fmt::print("{} {}\\n", j["ad"].get<std::string>(), j["yas"].get<int>() + 1);',
      '}',
      '',
    ].join('\n'),
    expected: 'Başlık bulunur, -lfmt ile bağlanır',
    check: libraryOutput(['Ali 21']),
  },
  {
    category: 'Hazır kütüphane',
    name: 'Gson, Jackson, Commons, Guava, JUnit (Java)',
    languageId: JAVA,
    code: [
      'import com.fasterxml.jackson.databind.ObjectMapper;',
      'import com.google.common.collect.ImmutableList;',
      'import com.google.gson.Gson;',
      'import org.apache.commons.lang3.StringUtils;',
      'import org.apache.commons.math3.stat.descriptive.DescriptiveStatistics;',
      'import static org.junit.jupiter.api.Assertions.assertEquals;',
      'import java.util.Map;',
      '',
      'public class Main {',
      '    public static void main(String[] args) throws Exception {',
      '        System.out.println("gson " + new Gson().toJson(Map.of("a", 1)));',
      '        System.out.println("jackson " + new ObjectMapper().readTree("{\\"b\\":2}").get("b").asInt());',
      '        System.out.println("lang3 " + StringUtils.capitalize("merhaba"));',
      '        DescriptiveStatistics st = new DescriptiveStatistics(new double[] {1, 2, 3});',
      '        System.out.println("math3 " + st.getMean());',
      '        System.out.println("guava " + ImmutableList.of(1, 2, 3).reverse());',
      '        assertEquals(2, 1 + 1);',
      '        System.out.println("junit tamam");',
      '    }',
      '}',
      '',
    ].join('\n'),
    expected: "Jar'lar derleme ve çalıştırma classpath'inde",
    check: libraryOutput(['gson {"a":1}', 'jackson 2', 'lang3 Merhaba', 'math3 2.0', 'guava [3, 2, 1]', 'junit tamam']),
  },
  {
    category: 'Hazır kütüphane',
    name: 'Newtonsoft.Json ve MathNet (C#)',
    languageId: CSHARP,
    code: [
      'using MathNet.Numerics.Statistics;',
      'using Newtonsoft.Json;',
      '',
      'var json = JsonConvert.SerializeObject(new { Ad = "Ali", Yas = 20 });',
      'Console.WriteLine("json " + json);',
      'Console.WriteLine("ortalama " + new[] { 1.0, 2.0, 3.0 }.Mean());',
      '',
    ].join('\n'),
    expected: "Dll'ler referans verilir ve çalışırken bulunur",
    check: libraryOutput(['json {"Ad":"Ali","Yas":20}', 'ortalama 2']),
  },
  {
    category: 'Hazır kütüphane',
    name: 'lodash, dayjs, mathjs (Node)',
    languageId: JAVASCRIPT,
    code: [
      "const _ = require('lodash');",
      "const dayjs = require('dayjs');",
      "const math = require('mathjs');",
      "const ad = require('fs').readFileSync(0, 'utf8').trim();",
      "console.log('lodash', _.chunk([1, 2, 3, 4], 2).length);",
      "console.log('dayjs', dayjs('2026-01-31').add(1, 'day').format('YYYY-MM-DD'));",
      "console.log('mathjs', math.evaluate('sqrt(16) + 2'));",
      "console.log('selam', ad);",
      '',
    ].join('\n'),
    stdin: 'Ayşe\n',
    expected: "Paketler /node_modules'tan bulunur (import ve require)",
    check: libraryOutput(['lodash 2', 'dayjs 2026-02-01', 'mathjs 6', 'selam Ayşe']),
  },
  {
    category: 'Hazır kütüphane',
    name: 'rand, serde, serde_json, regex, itertools (Rust)',
    languageId: RUST,
    code: [
      'use itertools::Itertools;',
      'use rand::RngExt;',
      'use regex::Regex;',
      'use serde::{Deserialize, Serialize};',
      '',
      '#[derive(Serialize, Deserialize)]',
      'struct Kisi {',
      '    ad: String,',
      '    yas: u32,',
      '}',
      '',
      'fn main() {',
      '    let k: Kisi = serde_json::from_str(r#"{"ad":"Ali","yas":20}"#).unwrap();',
      '    println!("serde {} {}", k.ad, serde_json::to_string(&k).unwrap());',
      '    let n: u32 = rand::rng().random_range(1..=6);',
      '    println!("zar {}", if (1..=6).contains(&n) { "tamam" } else { "hata" });',
      '    println!("regex {}", Regex::new(r"\\d+").unwrap().find("abc123").unwrap().as_str());',
      '    println!("itertools {}", [3, 1, 2].iter().sorted().join(","));',
      '}',
      '',
    ].join('\n'),
    expected: "Önceden derlenmiş crate'ler --extern ile bağlanır (serde derive dahil)",
    check: libraryOutput(['serde Ali {"ad":"Ali","yas":20}', 'zar tamam', 'regex 123', 'itertools 1,2,3']),
  },
];
