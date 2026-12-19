import { describe, expect, it } from 'vitest';
import { build } from '../src/lib/ide/project-files.js';

/** Zip'e giden ek dosyalardan birinin içeriği. */
function fileOf(ws: { name: string; mainFile: string; files: { name: string; content: string }[] }, name: string) {
  return build(ws).find((f) => f.name === name)?.content ?? '';
}

describe('zip proje dosyaları: hazır kütüphaneler', () => {
  it("Python: yalnızca kullanılan paketler requirements.txt'e yazılır", () => {
    const ws = {
      name: 'Graf',
      mainFile: 'main.py',
      files: [{ name: 'main.py', content: 'import networkx as nx\nfrom bs4 import BeautifulSoup\n' }],
    };
    expect(fileOf(ws, 'requirements.txt')).toContain('networkx==3.7');
    expect(fileOf(ws, 'requirements.txt')).toContain('beautifulsoup4==4.15.0');
    expect(fileOf(ws, 'requirements.txt')).not.toContain('rich');
  });

  it("Java: kullanılan jar'lar pom.xml ve build.gradle bağımlılığı olur", () => {
    const code =
      'import com.google.gson.Gson;\nimport com.google.common.collect.ImmutableList;\npublic class Main {}\n';
    const ws = { name: 'Json', mainFile: 'Main.java', files: [{ name: 'Main.java', content: code }] };
    const pom = fileOf(ws, 'pom.xml');
    expect(pom).toContain('<artifactId>gson</artifactId><version>2.15.0</version>');
    expect(pom).toContain('<artifactId>guava</artifactId>');
    expect(pom).not.toContain('jackson');
    expect(fileOf(ws, 'build.gradle')).toContain("implementation 'com.google.code.gson:gson:2.15.0'");
    expect(fileOf(ws, 'build.gradle')).toContain('mavenCentral()');
  });

  it('Kütüphane kullanmayan Java projesinde dependencies bölümü olmaz', () => {
    const ws = {
      name: 'Bos',
      mainFile: 'Main.java',
      files: [{ name: 'Main.java', content: 'public class Main {}\n' }],
    };
    expect(fileOf(ws, 'pom.xml')).not.toContain('<dependencies>');
    expect(fileOf(ws, 'build.gradle')).not.toContain('dependencies');
  });

  it('C#, Node, Rust ve C++ bağımlılıkları', () => {
    const cs = { name: 'Cs', mainFile: 'Main.cs', files: [{ name: 'Main.cs', content: 'using Newtonsoft.Json;\n' }] };
    expect(fileOf(cs, 'Cs.csproj')).toContain('<PackageReference Include="Newtonsoft.Json" Version="13.0.4" />');
    expect(fileOf(cs, 'Cs.csproj')).not.toContain('MathNet');

    const js = {
      name: 'Js',
      mainFile: 'main.js',
      files: [{ name: 'main.js', content: 'const _ = require(\'lodash\');\nimport dayjs from "dayjs";\n' }],
    };
    expect(JSON.parse(fileOf(js, 'package.json')).dependencies).toEqual({ lodash: '4.18.1', dayjs: '1.11.23' });
    expect(fileOf(js, 'README.md')).toContain('npm install');

    const rs = {
      name: 'Rs',
      mainFile: 'main.rs',
      files: [{ name: 'main.rs', content: 'use rand::RngExt;\nfn main() { serde_json::json!({}); }\n' }],
    };
    const cargo = fileOf(rs, 'Cargo.toml');
    expect(cargo).toContain('rand = "0.10.5"');
    expect(cargo).toContain('serde_json = "1.0.157"');
    expect(cargo).not.toContain('regex');

    const cpp = {
      name: 'Cpp',
      mainFile: 'main.cpp',
      files: [{ name: 'main.cpp', content: '#include <fmt/core.h>\nint main() {}\n' }],
    };
    expect(fileOf(cpp, 'Makefile')).toContain('LDLIBS = -lfmt');
    const plain = { name: 'Cpp', mainFile: 'main.cpp', files: [{ name: 'main.cpp', content: 'int main() {}\n' }] };
    expect(fileOf(plain, 'Makefile')).not.toContain('-lfmt');
  });
});
