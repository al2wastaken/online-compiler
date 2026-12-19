import type { Insertable } from 'kysely';
import type { LanguagesTable } from '../schema';

/**
 * Diller. Id'ler sabittir; seed her çalıştırmada bu satırlarla günceller.
 *
 * Komut kuralları:
 *  - Workspace'in tüm dosyaları konteynerde /code altındadır; ana dosya /code/<file_name>'dir.
 *    Program /code klasöründe çalışır, "veri.txt" gibi göreli yollar çalışır. Program buraya dosya yazabilir
 *    (en fazla 4 MB); bitince yazdıkları kullanıcıya "Uygula / Yok say" diye sorulur.
 *  - {kaynaklar}: derleme komutunda, ana dosyayla aynı uzantılı tüm dosyalara açılır (/code/main.c /code/util.c ...).
 *  - Derleme çıktısı /build klasörüne yazılmalıdır.
 *  - Komutlar boşluklardan bölünür, kabuk kullanılmaz: '|', '&&', '>' gibi işaretler çalışmaz.
 *  - C/C++ 'stdbuf -o0' ile çalışır: printf çıktısı tamponda beklemeden terminale gelir.
 *  - Rust'ta print! satır sonu olmadan ekrana gelmez; örneklerde soru sorarken stdout().flush() çağrılır.
 *  - SQL dilleri (kind = 'sql'): {dosya} editörde açık .sql dosyasıdır; çalışma ortamının kalıcı veritabanı
 *    /tmp/oc.db olarak verilir, program bitince geri okunup saklanır. Lehçe run.py'ye ilk argümanla geçer.
 */
export const languages: Insertable<LanguagesTable>[] = [
  {
    id: 1,
    name: 'Python 3.12',
    docker_image: 'onlinecompiler-python',
    file_name: 'main.py',
    compile_command: null,
    run_command: 'python /opt/runner/runner.py /code/main.py',
    sort_order: 1,
    allowed_extensions: ['.py', '.txt', '.csv', '.json'],
  },
  {
    id: 2,
    name: 'C (gcc)',
    docker_image: 'onlinecompiler-gcc',
    file_name: 'main.c',
    compile_command: 'gcc -O2 -std=c17 -Wall -o /build/main {kaynaklar} -lm',
    run_command: 'stdbuf -o0 /build/main',
    sort_order: 2,
    allowed_extensions: ['.c', '.h', '.txt', '.csv'],
  },
  {
    id: 3,
    name: 'C++ (g++)',
    docker_image: 'onlinecompiler-gcc',
    file_name: 'main.cpp',
    // {fmt} hazır kütüphanesi bağlanır; nlohmann/json yalnızca başlıktır
    compile_command: 'g++ -O2 -std=c++20 -Wall -o /build/main {kaynaklar} -lfmt',
    run_command: 'stdbuf -o0 /build/main',
    sort_order: 3,
    allowed_extensions: ['.cpp', '.h', '.hpp', '.txt', '.csv'],
  },
  {
    id: 4,
    name: 'Java 25',
    docker_image: 'onlinecompiler-java',
    file_name: 'Main.java',
    // Hazır jar'lar /opt/java/lib'tedir; '*' jokerini kabuk değil java/javac açar
    compile_command: 'javac -J-Xmx256m -J-XX:+UseSerialGC -encoding UTF-8 -cp /opt/java/lib/* -d /build {kaynaklar}',
    run_command:
      'java -Xmx160m -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:-UsePerfData -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -cp /build:/opt/java/lib/* Main',
    sort_order: 4,
    allowed_extensions: ['.java', '.txt', '.csv'],
  },
  {
    id: 5,
    name: 'C# (.NET 10)',
    docker_image: 'onlinecompiler-csharp',
    file_name: 'Main.cs',
    compile_command: '/opt/csharp/compile.sh {kaynaklar}',
    run_command: 'dotnet /build/main.dll',
    sort_order: 5,
    allowed_extensions: ['.cs', '.txt', '.csv', '.json'],
  },
  {
    id: 6,
    name: 'JavaScript (Node 24)',
    docker_image: 'onlinecompiler-node',
    file_name: 'main.js',
    compile_command: null,
    run_command: 'node --max-old-space-size=160 /code/main.js',
    sort_order: 6,
    allowed_extensions: ['.js', '.json', '.txt', '.csv'],
  },
  {
    id: 7,
    name: 'Rust',
    docker_image: 'onlinecompiler-rust',
    file_name: 'main.rs',
    // rustc tek bir kök dosya derler; diğer .rs dosyaları main.rs'te "mod ad;" ile modül olarak gelir.
    // Bu yüzden {kaynaklar} yerine yalnızca ana dosya verilir. Hazır crate'ler (rand, serde, ...) argüman dosyasıyla gelir.
    compile_command: 'rustc --edition 2024 -O -C debuginfo=0 @/opt/rust/extern.args -o /build/main /code/main.rs',
    run_command: '/build/main',
    sort_order: 7,
    allowed_extensions: ['.rs', '.txt', '.csv'],
  },
  ...(
    [
      [9, 'SQL (PostgreSQL)', 'postgres'],
      [10, 'SQL (MySQL)', 'mysql'],
      [11, 'SQL (SQL Server)', 'tsql'],
      [12, 'SQL (SQLite)', 'sqlite'],
    ] as const
  ).map(([id, name, dialect], i) => ({
    id,
    name,
    docker_image: 'onlinecompiler-sql',
    file_name: 'main.sql',
    compile_command: null,
    run_command: `python3 -I /opt/oc-sql/run.py ${dialect} /tmp/oc.db {dosya}`,
    sort_order: 8 + i,
    allowed_extensions: ['.sql'],
    kind: 'sql' as const,
    sql_dialect: dialect,
  })),
  {
    // Düz metin not workspace'i: çalıştırılmaz (imaj ve komut yok), yalnızca .txt notlar ve AI Chat.
    // file_name yeni workspace'in ilk notudur; ana dosya sayılmaz, silinebilir.
    id: 8,
    name: 'Not (düz metin)',
    docker_image: '',
    file_name: 'Notlar.txt',
    compile_command: null,
    run_command: '',
    sort_order: 12,
    allowed_extensions: ['.txt'],
    kind: 'notes',
  },
];
