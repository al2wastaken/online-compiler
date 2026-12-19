// Eski Scripts/project-files.js'in modül hâli (mantık aynı).
// Online Compiler - "Zip indir" için proje dosyaları.
//
// İndirilen zip, kendi bilgisayarında da tek komutla çalışsın diye dile göre derleme / paket dosyaları eklenir:
//   Python  requirements.txt (yalnızca kodda import edilen kütüphaneler, sitedeki sürümleriyle)
//   Java    pom.xml (Maven) + build.gradle / settings.gradle (Gradle); kaynaklar src/main/java altına taşınır
//   C#      <ad>.csproj (dotnet run)
//   C, C++  Makefile (make run)
//   Node    package.json (npm start)
//   Rust    Cargo.toml (cargo run); .rs dosyaları src/ altına taşınır
//   hepsi   README.md: nasıl çalıştırılacağı
// Dil, ana dosyanın uzantısından anlaşılır (main.py, Main.java ...). Şablonu olmayan bir dil eklenirse zip yalnızca
// workspace'in dosyalarını içerir. Kullanıcının aynı adda kendi dosyası varsa (ör. requirements.txt) üzerine yazılmaz.
// Derleme bayrakları Database/02_seed.sql'deki Languages komutlarıyla aynıdır.

// Python imajındaki kütüphaneler: import adı -> pip paketi ve sürümü.
// docker/python/requirements.txt ile aynı tutulmalıdır (imaj güncellenince burası da güncellenir).
var PYTHON_PACKAGES = {
    numpy: 'numpy==2.2.6',
    scipy: 'scipy==1.15.3',
    pandas: 'pandas==2.2.3',
    matplotlib: 'matplotlib==3.10.3',
    mpl_toolkits: 'matplotlib==3.10.3',
    seaborn: 'seaborn==0.13.2',
    sklearn: 'scikit-learn==1.6.1',
    sympy: 'sympy==1.14.0',
    statsmodels: 'statsmodels==0.14.4',
    PIL: 'pillow==11.2.1',
    openpyxl: 'openpyxl==3.1.5',
    networkx: 'networkx==3.7',
    rich: 'rich==15.0.0',
    bs4: 'beautifulsoup4==4.15.0'
};

// Diğer dillerin imajlarındaki hazır kütüphaneler: kodda kullanıldıklarını gösteren desen -> proje dosyasına
// yazılacak bağımlılık. Sürümler docker/<dil>/Dockerfile (Rust: docker/rust/libs/Cargo.toml) ile aynı tutulmalıdır.
var JAVA_LIBRARIES = [
    { pattern: /\bcom\.google\.gson\b/, group: 'com.google.code.gson', artifact: 'gson', version: '2.15.0' },
    { pattern: /\bcom\.fasterxml\.jackson\b/, group: 'com.fasterxml.jackson.core', artifact: 'jackson-databind', version: '2.23.1' },
    { pattern: /\borg\.apache\.commons\.lang3\b/, group: 'org.apache.commons', artifact: 'commons-lang3', version: '3.22.0' },
    { pattern: /\borg\.apache\.commons\.math3\b/, group: 'org.apache.commons', artifact: 'commons-math3', version: '3.6.1' },
    { pattern: /\borg\.apache\.commons\.io\b/, group: 'commons-io', artifact: 'commons-io', version: '2.22.0' },
    { pattern: /\bcom\.google\.common\b/, group: 'com.google.guava', artifact: 'guava', version: '33.8.0-jre' },
    { pattern: /\borg\.junit\b/, group: 'org.junit.jupiter', artifact: 'junit-jupiter', version: '6.1.3' }
];
var CSHARP_LIBRARIES = [
    { pattern: /\bNewtonsoft\.Json\b/, name: 'Newtonsoft.Json', version: '13.0.4' },
    { pattern: /\bMathNet\.Numerics\b/, name: 'MathNet.Numerics', version: '5.0.0' }
];
var NODE_LIBRARIES = [
    { name: 'lodash', version: '4.18.1' },
    { name: 'dayjs', version: '1.11.23' },
    { name: 'mathjs', version: '15.3.0' }
];
var RUST_LIBRARIES = [
    { name: 'rand', line: 'rand = "0.10.5"' },
    { name: 'serde', line: 'serde = { version = "1.0.230", features = ["derive"] }' },
    { name: 'serde_json', line: 'serde_json = "1.0.157"' },
    { name: 'regex', line: 'regex = "1.13.2"' },
    { name: 'itertools', line: 'itertools = "0.16.0"' }
];

/// Verilen uzantılı dosyaların içeriği tek metin olarak
function sourceText(files, extensions) {
    return files.filter(function (f) { return extensions.indexOf(extensionOf(f.name)) >= 0; })
        .map(function (f) { return f.content; }).join('\n');
}

function usedJavaLibraries(files) {
    var text = sourceText(files, ['.java']);
    return JAVA_LIBRARIES.filter(function (lib) { return lib.pattern.test(text); });
}

function usedCsharpLibraries(files) {
    var text = sourceText(files, ['.cs']);
    return CSHARP_LIBRARIES.filter(function (lib) { return lib.pattern.test(text); });
}

function usedNodeLibraries(files) {
    var text = sourceText(files, ['.js']);
    return NODE_LIBRARIES.filter(function (lib) {
        var name = lib.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp('(?:require\\(\\s*|from\\s+|import\\s*\\(?\\s*)[\'"]' + name + '(?:/[^\'"]*)?[\'"]').test(text);
    });
}

function usedRustLibraries(files) {
    var text = sourceText(files, ['.rs']);
    return RUST_LIBRARIES.filter(function (lib) { return new RegExp('\\b' + lib.name + '::').test(text); });
}

function usesFmt(files) {
    return /#\s*include\s*<fmt\//.test(sourceText(files, ['.cpp', '.h', '.hpp']));
}

function extensionOf(name) {
    var dot = name.lastIndexOf('.');
    return dot >= 0 ? name.substring(dot).toLowerCase() : '';
}

/// Proje / paket adı için güvenli ad: "Ödev 2 — sıralama" -> "odev-2-siralama"
function slug(name) {
    var plain = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u' };
    var text = name.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, function (c) { return plain[c]; });
    text = text.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').substring(0, 50);
    return /^[a-z]/.test(text) ? text : 'proje' + (text ? '-' + text : '');
}

/// C# proje adı: harf ile başlayan, yalnızca harf/rakam ("odev-2" -> "Odev2")
function pascal(name) {
    return slug(name).split('-').map(function (part) {
        return part.charAt(0).toUpperCase() + part.substring(1);
    }).join('');
}

// ------------------------------------------------------------------
// Python: import satırlarından requirements.txt
// ------------------------------------------------------------------

function pythonRequirements(files) {
    var found = {};
    files.forEach(function (file) {
        if (extensionOf(file.name) !== '.py') return;
        var pattern = /^[ \t]*(?:import[ \t]+([\w.]+(?:[ \t]*(?:as[ \t]+\w+)?[ \t]*,[ \t]*[\w.]+)*)|from[ \t]+([\w.]+)[ \t]+import)/gm;
        var match;
        while ((match = pattern.exec(file.content)) !== null) {
            var modules = match[1] ? match[1].split(',') : [match[2]];
            modules.forEach(function (module) {
                var top = module.trim().split(/[ \t.]/)[0];
                if (PYTHON_PACKAGES[top]) found[PYTHON_PACKAGES[top]] = true;
            });
        }
        // pandas'ın Excel okuma / yazması openpyxl ister ama kodda import edilmez
        if (/\b(read_excel|to_excel|ExcelWriter)\b/.test(file.content)) found[PYTHON_PACKAGES.openpyxl] = true;
    });
    return Object.keys(found).sort();
}

// ------------------------------------------------------------------
// Şablonlar
// ------------------------------------------------------------------

function pomXml(artifact, libraries) {
    var dependencies = libraries.length ? [
        '    <dependencies>'
    ].concat(libraries.map(function (lib) {
        return '        <dependency><groupId>' + lib.group + '</groupId><artifactId>' + lib.artifact +
            '</artifactId><version>' + lib.version + '</version></dependency>';
    })).concat(['    </dependencies>', '']) : [];
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!-- Online Compiler\'dan indirildi. Çalıştırma: mvn -q compile exec:java -->',
        '<project xmlns="http://maven.apache.org/POM/4.0.0"',
        '         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
        '         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">',
        '    <modelVersion>4.0.0</modelVersion>',
        '',
        '    <groupId>onlinecompiler</groupId>',
        '    <artifactId>' + artifact + '</artifactId>',
        '    <version>1.0</version>',
        '',
        '    <properties>',
        '        <maven.compiler.release>25</maven.compiler.release>',
        '        <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>',
        '        <exec.mainClass>Main</exec.mainClass>',
        '    </properties>',
        '',
    ].concat(dependencies).concat([
        '    <build>',
        '        <plugins>',
        '            <plugin>',
        '                <groupId>org.apache.maven.plugins</groupId>',
        '                <artifactId>maven-compiler-plugin</artifactId>',
        '                <version>3.13.0</version>',
        '            </plugin>',
        '            <plugin>',
        '                <groupId>org.codehaus.mojo</groupId>',
        '                <artifactId>exec-maven-plugin</artifactId>',
        '                <version>3.5.0</version>',
        '            </plugin>',
        '        </plugins>',
        '    </build>',
        '</project>',
        ''
    ]).join('\n');
}

function buildGradle(libraries) {
    var dependencies = libraries.length ? [
        'repositories {',
        '    mavenCentral()',
        '}',
        '',
        'dependencies {'
    ].concat(libraries.map(function (lib) {
        return '    implementation \'' + lib.group + ':' + lib.artifact + ':' + lib.version + '\'';
    })).concat(['}', '']) : [];
    return [
        '// Online Compiler\'dan indirildi. Çalıştırma: gradle run',
        'plugins {',
        '    id \'application\'',
        '}',
        '',
        'application {',
        '    mainClass = \'Main\'',
        '}',
        '',
    ].concat(dependencies).concat([
        'tasks.withType(JavaCompile).configureEach {',
        '    options.release = 25',
        '    options.encoding = \'UTF-8\'',
        '}',
        '',
        '// Program klavyeden (Scanner) okuyabilsin',
        'tasks.named(\'run\') {',
        '    standardInput = System.in',
        '}',
        ''
    ]).join('\n');
}

function csproj(libraries) {
    var references = libraries.length ? ['  <ItemGroup>'].concat(libraries.map(function (lib) {
        return '    <PackageReference Include="' + lib.name + '" Version="' + lib.version + '" />';
    })).concat(['  </ItemGroup>', '']) : [];
    return [
        '<!-- Online Compiler\'dan indirildi. Çalıştırma: dotnet run -->',
        '<Project Sdk="Microsoft.NET.Sdk">',
        '',
        '  <PropertyGroup>',
        '    <OutputType>Exe</OutputType>',
        '    <TargetFramework>net10.0</TargetFramework>',
        '    <LangVersion>latest</LangVersion>',
        '    <!-- Sitedeki gibi System, System.IO, System.Linq ... "using" yazmadan kullanılabilir -->',
        '    <ImplicitUsings>enable</ImplicitUsings>',
        '    <Nullable>disable</Nullable>',
        '  </PropertyGroup>',
        '',
    ].concat(references).concat([
        '</Project>',
        ''
    ]).join('\n');
}

function deep(ext) {
    return ['', '*/', '*/*/', '*/*/*/'].map(function (dir) { return '$(wildcard ' + dir + '*.' + ext + ')'; }).join(' ');
}

function makefile(cpp, fmt) {
    // Makefile'da komut satırları TAB ile başlamalıdır
    var compiler = cpp
        ? 'CXX = g++\nCXXFLAGS = -O2 -std=c++20 -Wall' + (fmt ? '\nLDLIBS = -lfmt' : '')
        : 'CC = gcc\nCFLAGS = -O2 -std=c17 -Wall\nLDLIBS = -lm';
    var ext = cpp ? 'cpp' : 'c';
    var build = cpp ? '$(CXX) $(CXXFLAGS) -o $@ $(SRCS)' + (fmt ? ' $(LDLIBS)' : '') : '$(CC) $(CFLAGS) -o $@ $(SRCS) $(LDLIBS)';
    return [
        '# Online Compiler\'dan indirildi. Derleme: make   Çalıştırma: make run   Temizleme: make clean',
        compiler,
        '',
        // Klasörler en fazla 3 seviye iç içe olabilir (lib/util.c, a/b/c/x.c)
        'SRCS = ' + deep(ext),
        'HEADERS = ' + deep('h') + (cpp ? ' ' + deep('hpp') : ''),
        '',
        'main: $(SRCS) $(HEADERS)',
        '\t' + build,
        '',
        'run: main',
        '\t./main',
        '',
        'clean:',
        '\trm -f main main.exe',
        '',
        '.PHONY: run clean',
        ''
    ].join('\n');
}

function packageJson(name, libraries) {
    var project = {
        name: name,
        version: '1.0.0',
        private: true,
        description: 'Online Compiler\'dan indirildi',
        main: 'main.js',
        scripts: { start: 'node main.js' },
        engines: { node: '>=24' }
    };
    if (libraries.length) {
        project.dependencies = {};
        libraries.forEach(function (lib) { project.dependencies[lib.name] = lib.version; });
    }
    return JSON.stringify(project, null, 2) + '\n';
}

function readme(title, lines) {
    return ['# ' + title, '', 'Bu proje Online Compiler\'dan indirildi.', ''].concat(lines).join('\n') + '\n';
}

// ------------------------------------------------------------------
// Zip içeriği
// ------------------------------------------------------------------

/// SQL çalışma ortamının README'si: dosyaların gerçek veritabanı sunucusunda nasıl çalıştırılacağı.
function sqlReadme(dialect, main, hasDatabase) {
    var commands = {
        postgres: ['## Çalıştırma (PostgreSQL)', '', '```', 'createdb ornek', 'psql -d ornek -f ' + main, '```'],
        mysql: ['## Çalıştırma (MySQL)', '', '```', 'mysql -u root -p -e "CREATE DATABASE ornek"',
            'mysql -u root -p ornek < ' + main, '```'],
        tsql: ['## Çalıştırma (SQL Server)', '', '```', 'sqlcmd -S localhost -Q "CREATE DATABASE ornek"',
            'sqlcmd -S localhost -d ornek -i ' + main, '```'],
        sqlite: ['## Çalıştırma (SQLite)', '', '```', 'sqlite3 veritabani.db < ' + main, '```']
    };
    var lines = (commands[dialect] || commands.sqlite).concat(['',
        'Not: Online Compiler\'da sorgular SQLite üzerinde çalışır; seçilen lehçedeki komutlar SQLite\'a çevrilir.',
        'Gerçek veritabanı sunucusunda bazı tipler ve fonksiyonlar farklı davranabilir.']);
    if (hasDatabase) {
        lines = lines.concat(['',
            '`veritabani.db` çalışma ortamının veritabanıdır (SQLite dosyası). `sqlite3 veritabani.db` veya',
            'DB Browser for SQLite ile açılabilir.']);
    }
    return lines;
}

/// ws: { name, mainFile, files: [{ name, content }], sqlDialect?, hasDatabase? } -> zip'e girecek [{ name (yol), content }]
function build(ws) {
    var files = ws.files.map(function (f) { return { name: f.name, content: f.content }; });
    var taken = {};
    files.forEach(function (f) { taken[f.name.toLowerCase()] = true; });
    function add(name, content) {
        if (taken[name.toLowerCase()]) return;     // kullanıcının kendi dosyası korunur
        taken[name.toLowerCase()] = true;
        files.push({ name: name, content: content });
    }
    var main = ws.mainFile;
    var title = ws.name;

    switch (extensionOf(main)) {
        case '.py':
            var packages = pythonRequirements(ws.files);
            if (packages.length)
                add('requirements.txt', '# Online Compiler\'daki sürümler\n' + packages.join('\n') + '\n');
            add('README.md', readme(title, [
                '## Çalıştırma (Python 3.12)', '',
                '```',
                'python -m venv .venv',
                '.venv\\Scripts\\activate        # Linux / macOS: source .venv/bin/activate'
            ].concat(packages.length ? ['pip install -r requirements.txt'] : []).concat([
                'python ' + main,
                '```', '',
                'Not: Sitede matplotlib grafikleri program bitince kendiliğinden gösterilir. Kendi bilgisayarınızda',
                'pencerede görmek için kodun sonunda `plt.show()` çağırın.'
            ]).concat(packages.length ? ['',
                'Sürümler sitedeki Python 3.12 içindir. Daha yeni bir Python\'da `pip install` hata verirse',
                '`requirements.txt`\'teki `==sürüm` kısımlarını silip tekrar deneyin.'
            ] : [])));
            break;

        case '.java':
            // Maven / Gradle'ın standart düzeni: kaynaklar src/main/java altında, veri dosyaları kökte kalır
            // (program proje klasöründe çalıştığı için "veri.txt" gibi göreli yollar aynen çalışır).
            files.forEach(function (f) {
                if (extensionOf(f.name) === '.java') f.name = 'src/main/java/' + f.name;
            });
            var javaLibraries = usedJavaLibraries(ws.files);
            add('pom.xml', pomXml(slug(title), javaLibraries));
            add('settings.gradle', 'rootProject.name = \'' + slug(title) + '\'\n');
            add('build.gradle', buildGradle(javaLibraries));
            add('README.md', readme(title, [
                '## Çalıştırma (Java 25)', '',
                'Maven ile:', '', '```', 'mvn -q compile exec:java', '```', '',
                'Gradle ile:', '', '```', 'gradle run --console=plain', '```', '',
                'IntelliJ IDEA, Eclipse veya VS Code\'da klasörü açmanız yeterli; proje Maven / Gradle projesi olarak tanınır.'
            ]));
            break;

        case '.cs':
            var project = pascal(title);
            add(project + '.csproj', csproj(usedCsharpLibraries(ws.files)));
            add('README.md', readme(title, [
                '## Çalıştırma (.NET 10)', '', '```', 'dotnet run', '```', '',
                'Visual Studio veya VS Code\'da `' + project + '.csproj` dosyasını açabilirsiniz.'
            ]));
            break;

        case '.c':
        case '.cpp':
            var cpp = extensionOf(main) === '.cpp';
            var fmt = cpp && usesFmt(ws.files);
            add('Makefile', makefile(cpp, fmt));
            add('README.md', readme(title, [
                '## Çalıştırma (' + (cpp ? 'g++, C++20' : 'gcc, C17') + ')', '',
                '```', 'make run', '```', '',
                'make yoksa:', '', '```',
                cpp ? 'g++ -O2 -std=c++20 -Wall -o main *.cpp' + (fmt ? ' -lfmt' : '') : 'gcc -O2 -std=c17 -Wall -o main *.c -lm',
                './main', '```', '',
                'Windows\'ta MinGW (gcc) veya WSL kullanabilirsiniz.'
            ].concat(cpp && (fmt || /#\s*include\s*<nlohmann\//.test(sourceText(ws.files, ['.cpp', '.h', '.hpp']))) ? ['',
                'Kod sitedeki hazır kütüphaneleri kullanıyor; bilgisayarınızda da kurulu olmalı',
                '(Debian/Ubuntu: `sudo apt install nlohmann-json3-dev libfmt-dev`, macOS: `brew install nlohmann-json fmt`).'
            ] : [])));
            break;

        case '.rs':
            // Cargo'nun düzeni: kaynaklar src/ altında (main.rs kök, diğerleri "mod ad;" ile), veri dosyaları kökte
            files.forEach(function (f) {
                if (extensionOf(f.name) === '.rs') f.name = 'src/' + f.name;
            });
            var crates = usedRustLibraries(ws.files).map(function (lib) { return lib.line + '\n'; }).join('');
            add('Cargo.toml', '[package]\nname = "' + slug(title).replace(/[^a-z0-9_-]/g, '-') + '"\nversion = "0.1.0"\nedition = "2024"\n\n[dependencies]\n' + crates);
            add('README.md', readme(title, [
                '## Çalıştırma (Rust)', '', '```', 'cargo run', '```', '',
                'Rust kurulu değilse: https://rustup.rs'
            ]));
            break;

        case '.js':
            var nodeLibraries = usedNodeLibraries(ws.files);
            add('package.json', packageJson(slug(title), nodeLibraries));
            add('README.md', readme(title, [
                '## Çalıştırma (Node 24)', '', '```'
            ].concat(nodeLibraries.length ? ['npm install'] : []).concat(['npm start', '```', '',
                'veya doğrudan `node ' + main + '`.'
            ])));
            break;
        case '.sql':
            add('README.md', readme(title, sqlReadme(ws.sqlDialect || 'sqlite', main, !!ws.hasDatabase)));
            break;
    }
    return files;
}

export { build, pythonRequirements };
