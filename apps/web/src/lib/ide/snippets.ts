import { snippet, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import type { Command } from '@codemirror/view';

// Kod snippet'leri (Visual Studio'daki "cw" + Tab gibi). Her dilde o dilin bilinen kısaltmaları kullanılır:
// Java'da IntelliJ'inkiler (psvm, sout, fori...), C#'ta Visual Studio'nunkiler (cw, svm, prop, ctor...),
// diğerlerinde VS Code'da yaygın olanlar. İki yoldan açılır:
//   - Kısaltmayı yazıp Tab (öneri listesi açık olsa da olmasa da)
//   - Öneri listesinden seçmek; Ctrl+J o dilin tüm snippet'lerini listeler
// Açılan snippet'te Tab bir sonraki alana, Shift+Tab bir öncekine geçer, Esc bırakır.
//
// Şablon yazımı (VS Code gibi): ${1:ad} alan, aynı numara aynı alan (biri yazılınca hepsi değişir), $0 son imleç
// yeri; satır başındaki \t bir girinti düzeyidir. Süslü parantezler olduğu gibi yazılır. CodeMirror'ın sınırı:
// alan varsayılanı süslü parantez içeremez, alanlar iç içe ve çok satırlı olamaz (testler bunu denetler).

export type SnippetLanguage = 'python' | 'c' | 'cpp' | 'java' | 'csharp' | 'javascript' | 'rust';

interface SnippetDef {
  prefix: string;
  description: string;
  body: string;
}

const s = (prefix: string, description: string, body: string): SnippetDef => ({ prefix, description, body });

// ---- Ortak (C benzeri) ---------------------------------------------------------------------------------------

const C_LIKE_CONTROL: SnippetDef[] = [
  s('if', 'if bloğu', 'if (${1:koşul}) {\n\t$0\n}'),
  s('ifelse', 'if / else bloğu', 'if (${1:koşul}) {\n\t$2\n} else {\n\t$0\n}'),
  s('else', 'else bloğu', 'else {\n\t$0\n}'),
  s('elif', 'else if bloğu', 'else if (${1:koşul}) {\n\t$0\n}'),
  s('while', 'while döngüsü', 'while (${1:koşul}) {\n\t$0\n}'),
  s('do', 'do / while döngüsü', 'do {\n\t$0\n} while (${1:koşul});'),
  s('switch', 'switch bloğu', 'switch (${1:ifade}) {\n\tcase ${2:değer}:\n\t\t$0\n\t\tbreak;\n\tdefault:\n\t\tbreak;\n}'),
  s('case', 'case satırı', 'case ${1:değer}:\n\t$0\n\tbreak;'),
];

// ---- Python ---------------------------------------------------------------------------------------------------

const PYTHON: SnippetDef[] = [
  s('main', 'if __name__ == "__main__":', 'def main():\n\t${1:pass}\n\n\nif __name__ == "__main__":\n\tmain()$0'),
  s('ifmain', 'if __name__ == "__main__":', 'if __name__ == "__main__":\n\t${1:main()}$0'),
  s('def', 'Fonksiyon', 'def ${1:ad}(${2:parametreler}):\n\t${0:pass}'),
  s('defr', 'Değer döndüren fonksiyon', 'def ${1:ad}(${2:parametreler}) -> ${3:int}:\n\treturn ${0:sonuç}'),
  s('class', 'Sınıf', 'class ${1:Ad}:\n\tdef __init__(self${2:, değer}):\n\t\t${3:self.değer = değer}$0'),
  s('init', '__init__ metodu', 'def __init__(self${1:, değer}):\n\t${2:self.değer = değer}$0'),
  s('str', '__str__ metodu', 'def __str__(self):\n\treturn f"${1:metin}"$0'),
  s('repr', '__repr__ metodu', 'def __repr__(self):\n\treturn f"${1:Ad}({self.${2:değer}!r})"$0'),
  s('defm', 'Sınıf metodu', 'def ${1:ad}(self${2:, parametreler}):\n\t${0:pass}'),
  s('prop', '@property', '@property\ndef ${1:ad}(self):\n\treturn self._${1:ad}$0'),
  s('dc', '@dataclass sınıfı', 'from dataclasses import dataclass\n\n\n@dataclass\nclass ${1:Ad}:\n\t${2:alan}: ${3:int}$0'),
  s('if', 'if bloğu', 'if ${1:koşul}:\n\t${0:pass}'),
  s('ifelse', 'if / else bloğu', 'if ${1:koşul}:\n\t${2:pass}\nelse:\n\t${0:pass}'),
  s('elif', 'elif bloğu', 'elif ${1:koşul}:\n\t${0:pass}'),
  s('else', 'else bloğu', 'else:\n\t${0:pass}'),
  s('for', 'for döngüsü', 'for ${1:öğe} in ${2:liste}:\n\t${0:pass}'),
  s('fori', 'for i in range(n)', 'for ${1:i} in range(${2:n}):\n\t${0:pass}'),
  s('fore', 'for i, öğe in enumerate(...)', 'for ${1:i}, ${2:öğe} in enumerate(${3:liste}):\n\t${0:pass}'),
  s('forz', 'for a, b in zip(...)', 'for ${1:a}, ${2:b} in zip(${3:liste1}, ${4:liste2}):\n\t${0:pass}'),
  s('ford', 'for anahtar, değer in sözlük.items()', 'for ${1:anahtar}, ${2:değer} in ${3:sözlük}.items():\n\t${0:pass}'),
  s('while', 'while döngüsü', 'while ${1:koşul}:\n\t${0:pass}'),
  s('try', 'try / except', 'try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:hata}:\n\tprint(${3:hata})$0'),
  s('tryf', 'try / except / finally', 'try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:hata}:\n\tprint(${3:hata})\nfinally:\n\t${0:pass}'),
  s('with', 'with open(...) (okuma)', 'with open("${1:dosya.txt}", encoding="utf-8") as ${2:f}:\n\t${3:içerik} = ${2:f}.read()$0'),
  s('withw', 'with open(...) (yazma)', 'with open("${1:dosya.txt}", "w", encoding="utf-8") as ${2:f}:\n\t${2:f}.write(${3:"metin"})$0'),
  s('lambda', 'lambda ifadesi', 'lambda ${1:x}: ${0:x}'),
  s('lc', 'Liste üreteci (list comprehension)', '[${1:x} for ${2:x} in ${3:liste}]$0'),
  s('lcif', 'Koşullu liste üreteci', '[${1:x} for ${2:x} in ${3:liste} if ${4:koşul}]$0'),
  s('dcomp', 'Sözlük üreteci (dict comprehension)', '{${1:k}: ${2:v} for ${1:k}, ${2:v} in ${3:sözlük}.items()}$0'),
  s('pr', 'print(...)', 'print(${1})$0'),
  s('prf', 'print(f"...")', 'print(f"${1:metin}: {${2:değer}}")$0'),
  s('inp', 'input(...)', '${1:ad} = input("${2:Bir değer girin: }")$0'),
  s('inpi', 'int(input(...))', '${1:sayı} = int(input("${2:Bir sayı girin: }"))$0'),
  s('np', 'import numpy as np', 'import numpy as np$0'),
  s('plt', 'import matplotlib.pyplot as plt', 'import matplotlib.pyplot as plt$0'),
  s('pd', 'import pandas as pd', 'import pandas as pd$0'),
  s('plot', 'Matplotlib grafiği', 'plt.plot(${1:x}, ${2:y}, label="${3:veri}")\nplt.xlabel("${4:x}")\nplt.ylabel("${5:y}")\nplt.title("${6:Başlık}")\nplt.legend()\nplt.show()$0'),
];

// ---- C ----------------------------------------------------------------------------------------------------------

const C: SnippetDef[] = [
  s('main', 'int main()', '#include <stdio.h>\n\nint main(void) {\n\t$0\n\treturn 0;\n}'),
  s('inc', '#include <...>', '#include <${1:stdio.h}>$0'),
  s('incl', '#include "..."', '#include "${1:dosya.h}"$0'),
  s('pf', 'printf(...)', 'printf("${1:%d}\\n", ${2:değer});$0'),
  s('printf', 'printf(...)', 'printf("${1:%d}\\n", ${2:değer});$0'),
  s('sf', 'scanf(...)', 'scanf("${1:%d}", &${2:değişken});$0'),
  s('for', 'for döngüsü', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}'),
  s('fori', 'for döngüsü', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}'),
  s('forr', 'Geriye doğru for döngüsü', 'for (int ${1:i} = ${2:n} - 1; ${1:i} >= 0; ${1:i}--) {\n\t$0\n}'),
  ...C_LIKE_CONTROL,
  s('struct', 'struct', 'struct ${1:Ad} {\n\t${2:int alan;}\n};$0'),
  s('typedef', 'typedef struct', 'typedef struct {\n\t${2:int alan;}\n} ${1:Ad};$0'),
  s('func', 'Fonksiyon', '${1:int} ${2:ad}(${3:void}) {\n\t$0\n}'),
  s('malloc', 'malloc ile dizi', '${1:int} *${2:dizi} = malloc(${3:n} * sizeof(${1:int}));\nif (${2:dizi} == NULL) {\n\treturn 1;\n}\n$0\nfree(${2:dizi});'),
];

// ---- C++ --------------------------------------------------------------------------------------------------------

const CPP: SnippetDef[] = [
  s('main', 'int main()', '#include <iostream>\n\nint main() {\n\t$0\n\treturn 0;\n}'),
  s('inc', '#include <...>', '#include <${1:iostream}>$0'),
  s('incl', '#include "..."', '#include "${1:dosya.h}"$0'),
  s('uns', 'using namespace std;', 'using namespace std;$0'),
  s('cout', 'std::cout << ... << std::endl;', 'std::cout << ${1:değer} << std::endl;$0'),
  s('cin', 'std::cin >> ...;', 'std::cin >> ${1:değişken};$0'),
  s('cerr', 'std::cerr << ... << std::endl;', 'std::cerr << ${1:"hata"} << std::endl;$0'),
  s('getline', 'std::getline(std::cin, ...)', 'std::string ${1:satır};\nstd::getline(std::cin, ${1:satır});$0'),
  s('for', 'for döngüsü', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}'),
  s('fori', 'for döngüsü', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}'),
  s('forr', 'Geriye doğru for döngüsü', 'for (int ${1:i} = ${2:n} - 1; ${1:i} >= 0; ${1:i}--) {\n\t$0\n}'),
  s('foreach', 'Aralık tabanlı for (for (auto& x : v))', 'for (${1:auto&} ${2:öğe} : ${3:liste}) {\n\t$0\n}'),
  ...C_LIKE_CONTROL,
  s('class', 'Sınıf', 'class ${1:Ad} {\npublic:\n\t${1:Ad}();\n\t~${1:Ad}();\n\nprivate:\n\t$0\n};'),
  s('struct', 'struct', 'struct ${1:Ad} {\n\t${2:int alan;}\n};$0'),
  s('ns', 'namespace', 'namespace ${1:ad} {\n\t$0\n}'),
  s('try', 'try / catch', 'try {\n\t$1\n} catch (const ${2:std::exception}& ${3:e}) {\n\tstd::cerr << ${3:e}.what() << std::endl;$0\n}'),
  s('vec', 'std::vector', 'std::vector<${1:int}> ${2:liste} = {${3:1, 2, 3}};$0'),
  s('func', 'Fonksiyon', '${1:int} ${2:ad}(${3}) {\n\t$0\n}'),
  s('tmpl', 'template<typename T>', 'template <typename ${1:T}>\n$0'),
  s('lambda', 'Lambda', '[${1:&}](${2:int x}) {\n\t$0\n}'),
];

// ---- Java (IntelliJ IDEA'nın canlı şablonları) ------------------------------------------------------------------

const JAVA: SnippetDef[] = [
  s('psvm', 'public static void main(String[] args)', 'public static void main(String[] args) {\n\t$0\n}'),
  s('main', 'public static void main(String[] args)', 'public static void main(String[] args) {\n\t$0\n}'),
  s('sout', 'System.out.println(...)', 'System.out.println(${1});$0'),
  s('souf', 'System.out.printf(...)', 'System.out.printf("${1:%d}%n", ${2:değer});$0'),
  s('soutv', 'Değişkeni adıyla yazdır', 'System.out.println("${1:değişken} = " + ${1:değişken});$0'),
  s('soutm', 'Sınıf ve metot adını yazdır', 'System.out.println("${1:Sınıf}.${2:metot}");$0'),
  s('serr', 'System.err.println(...)', 'System.err.println(${1});$0'),
  s('scan', 'Scanner (klavyeden okuma)', 'Scanner ${1:scanner} = new Scanner(System.in);$0'),
  s('fori', 'for (int i = 0; i < n; i++)', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}'),
  s('forr', 'Geriye doğru for döngüsü', 'for (int ${1:i} = ${2:n} - 1; ${1:i} >= 0; ${1:i}--) {\n\t$0\n}'),
  s('itar', 'Dizi üzerinde indeksli for', 'for (int ${1:i} = 0; ${1:i} < ${2:dizi}.length; ${1:i}++) {\n\t${3:int} ${4:öğe} = ${2:dizi}[${1:i}];\n\t$0\n}'),
  s('iter', 'for-each döngüsü', 'for (${1:var} ${2:öğe} : ${3:liste}) {\n\t$0\n}'),
  s('foreach', 'for-each döngüsü', 'for (${1:var} ${2:öğe} : ${3:liste}) {\n\t$0\n}'),
  s('ifn', 'if (x == null)', 'if (${1:değer} == null) {\n\t$0\n}'),
  s('inn', 'if (x != null)', 'if (${1:değer} != null) {\n\t$0\n}'),
  ...C_LIKE_CONTROL,
  s('try', 'try / catch', 'try {\n\t$1\n} catch (${2:Exception} ${3:e}) {\n\t${3:e}.printStackTrace();$0\n}'),
  s('tryf', 'try / catch / finally', 'try {\n\t$1\n} catch (${2:Exception} ${3:e}) {\n\t${3:e}.printStackTrace();\n} finally {\n\t$0\n}'),
  s('tryr', 'try-with-resources', 'try (${1:var} ${2:kaynak} = ${3:new Scanner(System.in)}) {\n\t$0\n}'),
  s('class', 'Sınıf', 'public class ${1:Ad} {\n\t$0\n}'),
  s('interface', 'Arayüz', 'public interface ${1:Ad} {\n\t$0\n}'),
  s('enum', 'Enum', 'public enum ${1:Ad} {\n\t${0:BİR, İKİ}\n}'),
  s('record', 'Record', 'public record ${1:Ad}(${2:int alan}) {\n\t$0\n}'),
  s('ctor', 'Kurucu (constructor)', 'public ${1:Ad}(${2}) {\n\t$0\n}'),
  s('method', 'Metot', 'public ${1:void} ${2:ad}(${3}) {\n\t$0\n}'),
  s('psf', 'public static final', 'public static final ${1:int} ${2:AD} = ${3:0};$0'),
  s('psfs', 'public static final String', 'public static final String ${1:AD} = "${2}";$0'),
  s('psfi', 'public static final int', 'public static final int ${1:AD} = ${2:0};$0'),
  s('prsf', 'private static final', 'private static final ${1:int} ${2:AD} = ${3:0};$0'),
  s('toString', 'toString() metodu', '@Override\npublic String toString() {\n\treturn "${1:Ad}{" + ${0} + "}";\n}'),
  s('lst', 'ArrayList oluştur', 'List<${1:Integer}> ${2:liste} = new ArrayList<>();$0'),
  s('map', 'HashMap oluştur', 'Map<${1:String}, ${2:Integer}> ${3:sözlük} = new HashMap<>();$0'),
];

// ---- C# (Visual Studio'nun snippet'leri) ------------------------------------------------------------------------

const CSHARP: SnippetDef[] = [
  s('cw', 'Console.WriteLine(...)', 'Console.WriteLine(${1});$0'),
  s('cwi', 'Console.WriteLine($"...")', 'Console.WriteLine($"${1:metin}: {${2:değer}}");$0'),
  s('cr', 'Console.ReadLine()', 'string ${1:satır} = Console.ReadLine();$0'),
  s('cri', 'int.Parse(Console.ReadLine())', 'int ${1:sayı} = int.Parse(Console.ReadLine());$0'),
  s('svm', 'static void Main(string[] args)', 'static void Main(string[] args)\n{\n\t$0\n}'),
  s('sim', 'static int Main(string[] args)', 'static int Main(string[] args)\n{\n\t$0\n\treturn 0;\n}'),
  s('ctor', 'Kurucu (constructor)', 'public ${1:Ad}(${2})\n{\n\t$0\n}'),
  s('prop', 'Otomatik özellik', 'public ${1:int} ${2:Ad} { get; set; }$0'),
  s('propg', 'Salt okunur otomatik özellik', 'public ${1:int} ${2:Ad} { get; }$0'),
  s('propfull', 'Alanlı özellik', 'private ${1:int} ${2:alan};\n\npublic ${1:int} ${3:Ad}\n{\n\tget { return ${2:alan}; }\n\tset { ${2:alan} = value; }\n}$0'),
  s('for', 'for döngüsü', 'for (int ${1:i} = 0; ${1:i} < ${2:length}; ${1:i}++)\n{\n\t$0\n}'),
  s('forr', 'Geriye doğru for döngüsü', 'for (int ${1:i} = ${2:length} - 1; ${1:i} >= 0; ${1:i}--)\n{\n\t$0\n}'),
  s('foreach', 'foreach döngüsü', 'foreach (var ${1:öğe} in ${2:liste})\n{\n\t$0\n}'),
  s('if', 'if bloğu', 'if (${1:true})\n{\n\t$0\n}'),
  s('ifelse', 'if / else bloğu', 'if (${1:true})\n{\n\t$2\n}\nelse\n{\n\t$0\n}'),
  s('else', 'else bloğu', 'else\n{\n\t$0\n}'),
  s('while', 'while döngüsü', 'while (${1:true})\n{\n\t$0\n}'),
  s('do', 'do / while döngüsü', 'do\n{\n\t$0\n} while (${1:true});'),
  s('switch', 'switch bloğu', 'switch (${1:ifade})\n{\n\tcase ${2:değer}:\n\t\t$0\n\t\tbreak;\n\tdefault:\n\t\tbreak;\n}'),
  s('try', 'try / catch', 'try\n{\n\t$1\n}\ncatch (${2:Exception} ${3:ex})\n{\n\tConsole.WriteLine(${3:ex}.Message);$0\n}'),
  s('tryf', 'try / finally', 'try\n{\n\t$1\n}\nfinally\n{\n\t$0\n}'),
  s('using', 'using bloğu', 'using (var ${1:kaynak} = ${2:new StreamReader("dosya.txt")})\n{\n\t$0\n}'),
  s('lock', 'lock bloğu', 'lock (${1:this})\n{\n\t$0\n}'),
  s('class', 'Sınıf', 'class ${1:Ad}\n{\n\t$0\n}'),
  s('interface', 'Arayüz', 'interface ${1:IAd}\n{\n\t$0\n}'),
  s('struct', 'Struct', 'struct ${1:Ad}\n{\n\t$0\n}'),
  s('enum', 'Enum', 'enum ${1:Ad}\n{\n\t${0:Bir, İki}\n}'),
  s('record', 'Record', 'record ${1:Ad}(${2:int Alan});$0'),
  s('namespace', 'namespace', 'namespace ${1:Ad}\n{\n\t$0\n}'),
  s('method', 'Metot', 'public ${1:void} ${2:Ad}(${3})\n{\n\t$0\n}'),
  s('lst', 'List oluştur', 'var ${1:liste} = new List<${2:int}>();$0'),
  s('dict', 'Dictionary oluştur', 'var ${1:sözlük} = new Dictionary<${2:string}, ${3:int}>();$0'),
];

// ---- JavaScript (Node) ------------------------------------------------------------------------------------------

const JAVASCRIPT: SnippetDef[] = [
  s('log', 'console.log(...)', 'console.log(${1});$0'),
  s('clg', 'console.log(...)', 'console.log(${1});$0'),
  s('cerr', 'console.error(...)', 'console.error(${1});$0'),
  s('fn', 'Fonksiyon', 'function ${1:ad}(${2}) {\n\t$0\n}'),
  s('afn', 'Ok fonksiyonu', 'const ${1:ad} = (${2}) => {\n\t$0\n};'),
  s('asfn', 'async fonksiyon', 'async function ${1:ad}(${2}) {\n\t$0\n}'),
  s('for', 'for döngüsü', 'for (let ${1:i} = 0; ${1:i} < ${2:dizi}.length; ${1:i}++) {\n\t$0\n}'),
  s('fori', 'for döngüsü', 'for (let ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t$0\n}'),
  s('forof', 'for...of döngüsü', 'for (const ${1:öğe} of ${2:dizi}) {\n\t$0\n}'),
  s('forin', 'for...in döngüsü', 'for (const ${1:anahtar} in ${2:nesne}) {\n\t$0\n}'),
  s('foreach', 'dizi.forEach(...)', '${1:dizi}.forEach((${2:öğe}) => {\n\t$0\n});'),
  ...C_LIKE_CONTROL,
  s('try', 'try / catch', 'try {\n\t$1\n} catch (${2:hata}) {\n\tconsole.error(${2:hata});$0\n}'),
  s('class', 'Sınıf', 'class ${1:Ad} {\n\tconstructor(${2}) {\n\t\t$0\n\t}\n}'),
  s('imp', 'import ... from', "import ${1:ad} from '${2:modül}';$0"),
  s('req', 'require(...)', "const ${1:ad} = require('${2:modül}');$0"),
  s('rl', 'Satır satır girdi okuma (readline)', "const readline = require('readline');\nconst rl = readline.createInterface({ input: process.stdin });\n\nrl.on('line', (${1:satır}) => {\n\t$0\n});"),
  s('prompt', 'Soru sorup cevap bekleme (readline/promises)', "const readline = require('readline/promises');\n\nasync function main() {\n\tconst rl = readline.createInterface({ input: process.stdin, output: process.stdout });\n\tconst ${1:cevap} = await rl.question('${2:Adınız: }');\n\t$0\n\trl.close();\n}\n\nmain();"),
  s('sto', 'setTimeout(...)', 'setTimeout(() => {\n\t$0\n}, ${1:1000});'),
  s('prom', 'new Promise(...)', 'new Promise((resolve, reject) => {\n\t$0\n});'),
];

// ---- Rust -------------------------------------------------------------------------------------------------------

const RUST: SnippetDef[] = [
  s('main', 'fn main()', 'fn main() {\n\t$0\n}'),
  s('fn', 'Fonksiyon', 'fn ${1:ad}(${2}) -> ${3:i32} {\n\t$0\n}'),
  s('pfn', 'pub fn', 'pub fn ${1:ad}(${2}) -> ${3:i32} {\n\t$0\n}'),
  s('pl', 'println!(...)', 'println!("{}", ${1:değer});$0'),
  s('println', 'println!(...)', 'println!("{}", ${1:değer});$0'),
  s('print', 'print!(...)', 'print!("{}", ${1:değer});$0'),
  s('epl', 'eprintln!(...)', 'eprintln!("{}", ${1:değer});$0'),
  s('dbg', 'dbg!(...)', 'dbg!(${1:değer});$0'),
  s('let', 'let', 'let ${1:ad} = ${2:değer};$0'),
  s('letm', 'let mut', 'let mut ${1:ad} = ${2:değer};$0'),
  s('input', 'Klavyeden satır okuma', 'let mut ${1:satır} = String::new();\nstd::io::stdin().read_line(&mut ${1:satır}).expect("okunamadı");\nlet ${1:satır} = ${1:satır}.trim();$0'),
  s('inputn', 'Klavyeden sayı okuma', 'let mut ${1:satır} = String::new();\nstd::io::stdin().read_line(&mut ${1:satır}).expect("okunamadı");\nlet ${2:sayı}: ${3:i32} = ${1:satır}.trim().parse().expect("sayı değil");$0'),
  s('if', 'if bloğu', 'if ${1:koşul} {\n\t$0\n}'),
  s('ifelse', 'if / else bloğu', 'if ${1:koşul} {\n\t$2\n} else {\n\t$0\n}'),
  s('iflet', 'if let Some(...)', 'if let Some(${1:değer}) = ${2:seçenek} {\n\t$0\n}'),
  s('match', 'match bloğu', 'match ${1:ifade} {\n\t${2:desen} => ${3:sonuç},\n\t_ => ${0:sonuç},\n}'),
  s('for', 'for döngüsü', 'for ${1:öğe} in ${2:liste} {\n\t$0\n}'),
  s('fori', 'for i in 0..n', 'for ${1:i} in 0..${2:n} {\n\t$0\n}'),
  s('while', 'while döngüsü', 'while ${1:koşul} {\n\t$0\n}'),
  s('loop', 'loop (sonsuz döngü)', 'loop {\n\t$0\n}'),
  s('struct', 'Struct', '#[derive(Debug)]\nstruct ${1:Ad} {\n\t${2:alan}: ${3:i32},\n}$0'),
  s('enum', 'Enum', '#[derive(Debug)]\nenum ${1:Ad} {\n\t${0:Bir},\n}'),
  s('impl', 'impl bloğu', 'impl ${1:Ad} {\n\t$0\n}'),
  s('new', 'new() kurucu fonksiyonu', 'pub fn new(${1}) -> Self {\n\tSelf { ${2} }\n}$0'),
  s('trait', 'Trait', 'trait ${1:Ad} {\n\t$0\n}'),
  s('impltr', 'Trait uygulaması', 'impl ${1:Trait} for ${2:Tür} {\n\t$0\n}'),
  s('derive', '#[derive(...)]', '#[derive(${1:Debug, Clone, PartialEq})]$0'),
  s('vec', 'vec![...]', 'let ${1:liste} = vec![${2:1, 2, 3}];$0'),
  s('test', 'Test fonksiyonu', '#[test]\nfn ${1:ad}() {\n\t$0\n}'),
  s('mod', 'Modül', 'mod ${1:ad} {\n\t$0\n}'),
];

const SNIPPETS: Record<SnippetLanguage, SnippetDef[]> = {
  python: PYTHON,
  c: C,
  cpp: CPP,
  java: JAVA,
  csharp: CSHARP,
  javascript: JAVASCRIPT,
  rust: RUST,
};

// ---------------------------------------------------------------------------------------------------------------

/**
 * VS Code yazımını CodeMirror'ınkine çevirir: $0 son alan olur, $1 → ${1}, şablondaki düz süslü parantezler kaçırılır
 * (CodeMirror'da { } alan belirtir). "\}" yazılmış parantez alan içinde düz parantezdir.
 */
function toCodeMirror(body: string): string {
  let out = '';
  let depth = 0; // ${ ... } alanının içindeki iç içelik
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === '\\' && (body[i + 1] === '{' || body[i + 1] === '}')) {
      out += '\\' + body[i + 1];
      i++;
    } else if (ch === '$' && body[i + 1] === '{') {
      out += '${';
      depth++;
      i++;
    } else if (ch === '$' && /\d/.test(body[i + 1] ?? '')) {
      const digits = /^\d+/.exec(body.slice(i + 1))![0];
      out += `\${${digits}}`;
      i += digits.length;
    } else if (ch === '}' && depth > 0) {
      out += '}';
      depth--;
    } else if (ch === '{' || ch === '}') {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Önizleme (öneri listesinin yanındaki kutu): alanlar varsayılan metinleriyle. */
function preview(body: string): string {
  let text = body;
  // İç içe alanlar içten dışa açılır
  for (let guard = 0; guard < 10 && /\$\{\d+(:[^{}]*)?\}/.test(text); guard++) {
    text = text.replace(/\$\{\d+(?::([^{}]*))?\}/g, (_m, value: string | undefined) => value ?? '');
  }
  return text.replace(/\$\d+/g, '').replace(/\\([{}])/g, '$1').replace(/\t/g, '    ');
}

interface Prepared {
  def: SnippetDef;
  apply: ReturnType<typeof snippet>;
  completion: Completion;
}

const prepared = new Map<SnippetLanguage, Prepared[]>();

function snippetsOf(language: SnippetLanguage): Prepared[] {
  let list = prepared.get(language);
  if (!list) {
    list = SNIPPETS[language].map((def) => {
      const apply = snippet(toCodeMirror(def.body));
      const completion: Completion = {
        label: def.prefix,
        detail: def.description,
        type: 'snippet',
        // Snippet'ler aynı adlı anahtar kelimenin (for, if, class...) üstünde çıksın
        boost: 10,
        info: () => {
          const pre = document.createElement('pre');
          pre.className = 'oc-snippet-preview';
          pre.textContent = preview(def.body);
          return pre;
        },
        apply,
      };
      return { def, apply, completion };
    });
    prepared.set(language, list);
  }
  return list;
}

/** Ctrl+J ile açıldığında yalnızca snippet'ler listelenir (kelime önerileri karışmaz). */
const listAll = { active: false };

export function isListingSnippets(): boolean {
  return listAll.active;
}

/** Öneri kaynağı: yazılan kısaltmayla başlayan snippet'ler. Editor.svelte'te bir kez oluşturulur. */
export function snippetCompletion(languageOf: () => SnippetLanguage | null) {
  return (context: CompletionContext): CompletionResult | null => {
    const language = languageOf();
    if (!language) return null;
    const word = context.matchBefore(/[A-Za-z_]\w*/);
    if (listAll.active) {
      listAll.active = false;
      const from = word ? word.from : context.pos;
      return { from, options: snippetsOf(language).map((p) => p.completion), filter: !!word };
    }
    if (!word || (word.from === word.to && !context.explicit)) return null;
    // Satırın başında değilse ve öncesinde "." varsa (nesne.for gibi) snippet önerme
    if (word.from > 0 && context.state.sliceDoc(word.from - 1, word.from) === '.') return null;
    return { from: word.from, options: snippetsOf(language).map((p) => p.completion), validFor: /^\w*$/ };
  };
}

/**
 * Tab: imlecin solundaki kelime bir snippet kısaltmasıysa (ör. "psvm", "cw") snippet'i açar. Öneri listesi açıkken
 * Tab önce seçili öneriyi kabul eder; bu komut liste kapalıyken çalışır (Visual Studio'daki gibi).
 */
export function expandSnippet(languageOf: () => SnippetLanguage | null): Command {
  return (view) => {
    const language = languageOf();
    const { state } = view;
    const range = state.selection.main;
    if (!language || !range.empty || state.selection.ranges.length > 1) return false;
    const line = state.doc.lineAt(range.head);
    const before = state.sliceDoc(line.from, range.head);
    const match = /([A-Za-z_]\w*)$/.exec(before);
    if (!match) return false;
    const from = range.head - match[1]!.length;
    if (from > line.from && /[.\w]/.test(state.sliceDoc(from - 1, from))) return false;
    const found = snippetsOf(language).find((p) => p.def.prefix === match[1]);
    if (!found) return false;
    found.apply(view, found.completion, from, range.head);
    return true;
  };
}

/** Ctrl+J: bu dilin tüm snippet'lerini öneri listesinde gösterir. */
export function listSnippets(start: (view: Parameters<Command>[0]) => boolean): Command {
  return (view) => {
    listAll.active = true;
    start(view);
    return true;
  };
}

/** Testler ve kısayol listesi için: dilin snippet'leri (kısaltma, açıklama, önizleme). */
export function describeSnippets(language: SnippetLanguage): { prefix: string; description: string; preview: string }[] {
  return SNIPPETS[language].map((def) => ({ prefix: def.prefix, description: def.description, preview: preview(def.body) }));
}

export { toCodeMirror as _toCodeMirror };
