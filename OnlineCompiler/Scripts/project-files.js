// Online Compiler - "Zip indir" için proje dosyaları.
//
// İndirilen zip, kendi bilgisayarında da tek komutla çalışsın diye dile göre derleme / paket dosyaları eklenir:
//   Python  requirements.txt (yalnızca kodda import edilen kütüphaneler, sitedeki sürümleriyle)
//   Java    pom.xml (Maven) + build.gradle / settings.gradle (Gradle); kaynaklar src/main/java altına taşınır
//   C#      <ad>.csproj (dotnet run)
//   C, C++  Makefile (make run)
//   Node    package.json (npm start)
//   hepsi   README.md: nasıl çalıştırılacağı
// Dil, ana dosyanın uzantısından anlaşılır (main.py, Main.java ...). Şablonu olmayan bir dil eklenirse zip yalnızca
// workspace'in dosyalarını içerir. Kullanıcının aynı adda kendi dosyası varsa (ör. requirements.txt) üzerine yazılmaz.
// Derleme bayrakları Database/02_seed.sql'deki Languages komutlarıyla aynıdır.
(function () {
    'use strict';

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
        openpyxl: 'openpyxl==3.1.5'
    };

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

    function pomXml(artifact) {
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
        ].join('\n');
    }

    function buildGradle() {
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
        ].join('\n');
    }

    function csproj() {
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
            '</Project>',
            ''
        ].join('\n');
    }

    function makefile(cpp) {
        // Makefile'da komut satırları TAB ile başlamalıdır
        var compiler = cpp ? 'CXX = g++\nCXXFLAGS = -O2 -std=c++20 -Wall' : 'CC = gcc\nCFLAGS = -O2 -std=c17 -Wall\nLDLIBS = -lm';
        var ext = cpp ? 'cpp' : 'c';
        var build = cpp ? '$(CXX) $(CXXFLAGS) -o $@ $(SRCS)' : '$(CC) $(CFLAGS) -o $@ $(SRCS) $(LDLIBS)';
        return [
            '# Online Compiler\'dan indirildi. Derleme: make   Çalıştırma: make run   Temizleme: make clean',
            compiler,
            '',
            'SRCS = $(wildcard *.' + ext + ')',
            'HEADERS = $(wildcard *.h)' + (cpp ? ' $(wildcard *.hpp)' : ''),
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

    function packageJson(name) {
        return JSON.stringify({
            name: name,
            version: '1.0.0',
            private: true,
            description: 'Online Compiler\'dan indirildi',
            main: 'main.js',
            scripts: { start: 'node main.js' },
            engines: { node: '>=24' }
        }, null, 2) + '\n';
    }

    function readme(title, lines) {
        return ['# ' + title, '', 'Bu proje Online Compiler\'dan indirildi.', ''].concat(lines).join('\n') + '\n';
    }

    // ------------------------------------------------------------------
    // Zip içeriği
    // ------------------------------------------------------------------

    /// ws: { name, mainFile, files: [{ name, content }] } -> zip'e girecek [{ name (yol), content }]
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
                add('pom.xml', pomXml(slug(title)));
                add('settings.gradle', 'rootProject.name = \'' + slug(title) + '\'\n');
                add('build.gradle', buildGradle());
                add('README.md', readme(title, [
                    '## Çalıştırma (Java 25)', '',
                    'Maven ile:', '', '```', 'mvn -q compile exec:java', '```', '',
                    'Gradle ile:', '', '```', 'gradle run --console=plain', '```', '',
                    'IntelliJ IDEA, Eclipse veya VS Code\'da klasörü açmanız yeterli; proje Maven / Gradle projesi olarak tanınır.'
                ]));
                break;

            case '.cs':
                var project = pascal(title);
                add(project + '.csproj', csproj());
                add('README.md', readme(title, [
                    '## Çalıştırma (.NET 10)', '', '```', 'dotnet run', '```', '',
                    'Visual Studio veya VS Code\'da `' + project + '.csproj` dosyasını açabilirsiniz.'
                ]));
                break;

            case '.c':
            case '.cpp':
                var cpp = extensionOf(main) === '.cpp';
                add('Makefile', makefile(cpp));
                add('README.md', readme(title, [
                    '## Çalıştırma (' + (cpp ? 'g++, C++20' : 'gcc, C17') + ')', '',
                    '```', 'make run', '```', '',
                    'make yoksa:', '', '```',
                    cpp ? 'g++ -O2 -std=c++20 -Wall -o main *.cpp' : 'gcc -O2 -std=c17 -Wall -o main *.c -lm',
                    './main', '```', '',
                    'Windows\'ta MinGW (gcc) veya WSL kullanabilirsiniz.'
                ]));
                break;

            case '.js':
                add('package.json', packageJson(slug(title)));
                add('README.md', readme(title, [
                    '## Çalıştırma (Node 24)', '', '```', 'npm start', '```', '',
                    'veya doğrudan `node ' + main + '`.'
                ]));
                break;
        }
        return files;
    }

    window.OcProjectFiles = { build: build, pythonRequirements: pythonRequirements };
})();
