// Kelime tamamlama: workspace'teki tüm dosyalardaki adlar + dilin anahtar kelimeleri.
// Tanımlar (fonksiyon, sınıf, değişken) üstte ve türüyle, diğer kelimeler altta önerilir. Metin ve yorumların içi
// lint-core'un "code" çıktısıyla ayıklanır (ör. print("merhaba") içindeki "merhaba" önerilmez).
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { SourceFile } from '@oc/shared';
import { analyze } from './lint-core.js';

export type LintLanguage = 'python' | 'c' | 'cpp' | 'java' | 'csharp' | 'javascript' | 'rust';

const C_KEYWORDS =
  'auto break case char const continue default do double else enum extern float for goto if inline int long ' +
  'return short signed sizeof static struct switch typedef union unsigned void volatile while ' +
  'include define printf scanf puts getchar malloc calloc free strlen strcpy strcmp NULL';
const KEYWORDS: Record<LintLanguage, string[]> = {
  python: (
    'False None True and as assert async await break class continue def del elif else except finally for from ' +
    'global if import in is lambda nonlocal not or pass raise return try while with yield ' +
    'print input len range int float str bool list dict set tuple enumerate zip map filter sorted reversed ' +
    'sum min max abs round open isinstance type super self __init__ __name__ __main__'
  ).split(' '),
  c: C_KEYWORDS.split(' '),
  cpp: (
    C_KEYWORDS +
    ' bool true false class namespace template typename public private protected virtual override ' +
    'new delete this nullptr using std cout cin endl string vector map set pair make_pair push_back size'
  ).split(' '),
  java: (
    'abstract boolean break byte case catch char class continue default do double else enum extends final finally ' +
    'float for if implements import instanceof int interface long new package private protected public return ' +
    'short static super switch this throw throws try void while true false null var String System out println ' +
    'print printf Scanner nextInt nextLine ArrayList List Map HashMap Math Integer Double'
  ).split(' '),
  csharp: (
    'abstract as base bool break byte case catch char class const continue decimal default do double else enum ' +
    'false finally float for foreach if in int interface internal is long namespace new null object out override ' +
    'private protected public readonly ref return static string struct switch this throw true try using var ' +
    'virtual void while async await Console WriteLine ReadLine Write List Dictionary Math Length Count'
  ).split(' '),
  javascript: (
    'async await break case catch class const continue default delete do else export extends false finally for ' +
    'function if import in instanceof let new null return super switch this throw true try typeof undefined var ' +
    'void while yield console log require process module exports Math JSON Array Object String Number Promise'
  ).split(' '),
  rust: (
    'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move ' +
    'mut pub ref return self Self static struct super trait true type unsafe use where while ' +
    'println print eprintln format vec panic assert assert_eq dbg Vec String Option Some None Result Ok Err Box ' +
    'HashMap HashSet i32 i64 u32 u64 usize f32 f64 bool char str std io stdin read_line trim parse unwrap expect ' +
    'iter map collect len push clone to_string'
  ).split(' '),
};

type Kind = 'class' | 'function' | 'variable' | 'text' | 'keyword';
const C_DEFINITIONS: { kind: Kind; pattern: RegExp }[] = [
  { kind: 'class', pattern: /\b(?:class|struct|interface|enum|record|namespace)\s+([\p{L}_][\p{L}\p{N}_]*)/gu },
  { kind: 'function', pattern: /\b([\p{L}_][\p{L}\p{N}_]*)\s*\([^;{}()]*\)\s*(?:const\s*)?(?:throws\s+[\w.,\s]+)?\{/gu },
];
const DEFINITIONS: Record<LintLanguage, { kind: Kind; pattern: RegExp }[]> = {
  python: [
    { kind: 'function', pattern: /^[ \t]*(?:async[ \t]+)?def[ \t]+([\p{L}_][\p{L}\p{N}_]*)/gmu },
    { kind: 'class', pattern: /^[ \t]*class[ \t]+([\p{L}_][\p{L}\p{N}_]*)/gmu },
    { kind: 'variable', pattern: /^[ \t]*([\p{L}_][\p{L}\p{N}_]*)[ \t]*(?::[^=\n]*)?=(?!=)/gmu },
  ],
  c: C_DEFINITIONS,
  cpp: C_DEFINITIONS,
  java: C_DEFINITIONS,
  csharp: C_DEFINITIONS,
  javascript: [
    { kind: 'function', pattern: /\bfunction\s*\*?\s*([\p{L}_$][\p{L}\p{N}_$]*)/gu },
    { kind: 'class', pattern: /\bclass\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu },
    { kind: 'variable', pattern: /\b(?:const|let|var)\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu },
  ],
  rust: [
    { kind: 'function', pattern: /\bfn\s+([\p{L}_][\p{L}\p{N}_]*)/gu },
    { kind: 'class', pattern: /\b(?:struct|enum|trait|type|mod)\s+([\p{L}_][\p{L}\p{N}_]*)/gu },
    { kind: 'variable', pattern: /\blet\s+(?:mut\s+)?([\p{L}_][\p{L}\p{N}_]*)/gu },
  ],
};
const NOT_A_FUNCTION = new Set(['if', 'for', 'while', 'switch', 'catch', 'foreach', 'using', 'lock', 'return', 'sizeof']);
const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/gu;
const IDENTIFIER = /^[\p{L}\p{N}_$]*$/u;
const KIND_LABEL: Record<Kind, string> = {
  class: 'sınıf',
  function: 'fonksiyon',
  variable: 'değişken',
  text: '',
  keyword: 'anahtar kelime',
};

/**
 * CodeMirror tamamlama kaynağı. files(): açık workspace'in dosyaları (açık dosyanın güncel hâli editördedir);
 * languageOf(ad): dosyanın dili (aynı dildeki dosyalar taranır; .txt/.csv gibi dosyalar atlanır).
 */
export function workspaceCompletion(
  files: () => readonly SourceFile[],
  currentFile: () => string,
  languageOf: (fileName: string) => LintLanguage | null,
) {
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[\p{L}_$][\p{L}\p{N}_$]*/u);
    if (!word || (word.from === word.to && !context.explicit)) return null;
    const language = languageOf(currentFile());
    if (!language) return null;
    const items = new Map<string, { kind: Kind; detail: string; rank: number }>();
    const add = (label: string, kind: Kind, detail: string, rank: number) => {
      if (label.length < 2) return;
      const existing = items.get(label);
      if (existing && existing.rank <= rank) return;
      items.set(label, { kind, detail, rank });
    };
    for (const file of files()) {
      if (languageOf(file.name) !== language) continue;
      const isCurrent = file.name === currentFile();
      const text = isCurrent ? context.state.doc.toString() : file.content;
      if (text.length > 200_000) continue;
      const code = analyze(text, language).code;
      for (const definition of DEFINITIONS[language]) {
        definition.pattern.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = definition.pattern.exec(code)) !== null) {
          const name = match[1]!;
          if (definition.kind === 'function' && NOT_A_FUNCTION.has(name)) continue;
          add(name, definition.kind, file.name, definition.kind === 'variable' ? 1 : 0);
        }
      }
      const counts = new Map<string, number>();
      for (const m of code.matchAll(WORD)) counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
      for (const [name, count] of counts) {
        // Şu an yazılmakta olan kelimenin kendisi (dosyada başka yerde geçmiyorsa) önerilmez
        if (isCurrent && name === word.text && count === 1) continue;
        add(name, 'text', file.name, 2);
      }
    }
    for (const keyword of KEYWORDS[language]) add(keyword, 'keyword', 'anahtar kelime', 3);
    const options: Completion[] = [...items].map(([label, item]) => ({
      label,
      type: item.kind,
      detail: item.kind === 'text' || item.kind === 'keyword' ? KIND_LABEL[item.kind] || item.detail : `${KIND_LABEL[item.kind]} · ${item.detail}`,
      boost: 3 - item.rank,
    }));
    return { from: word.from, options, validFor: IDENTIFIER };
  };
}
