import { EditorState, type Transaction } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import { _toCodeMirror, describeSnippets, expandSnippet, type SnippetLanguage } from '../src/lib/ide/snippets';

const LANGUAGES: SnippetLanguage[] = ['python', 'c', 'cpp', 'java', 'csharp', 'javascript', 'rust'];

/** Kısaltmayı yazıp Tab'a basmış gibi snippet'i açar; editörün son metnini döndürür. */
function expand(language: SnippetLanguage, prefix: string, before = ''): string {
  let state = EditorState.create({
    doc: before + prefix,
    selection: { anchor: before.length + prefix.length },
    extensions: [indentUnit.of('    ')],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      state = tr.state;
    },
  };
  const ok = expandSnippet(() => language)(view as never);
  if (!ok) throw new Error(`${language}/${prefix} açılmadı`);
  return state.doc.toString();
}

describe('kod snippetleri', () => {
  for (const language of LANGUAGES) {
    it(`${language}: her snippet açılır, şablon işareti kalmaz, kısaltmalar tekil`, () => {
      const list = describeSnippets(language);
      expect(list.length).toBeGreaterThan(10);
      expect(new Set(list.map((s) => s.prefix)).size).toBe(list.length);
      for (const { prefix, preview } of list) {
        const text = expand(language, prefix);
        // Ayrıştırılamayan alan "${" veya kaçış "\{" olarak metinde kalır
        expect(text, `${language}/${prefix}`).not.toMatch(/[$#]\{|\\[{}]/);
        expect(text, `${language}/${prefix}`).toBe(preview);
      }
    });
  }

  it('bilinen kısaltmalar', () => {
    expect(expand('java', 'psvm')).toBe('public static void main(String[] args) {\n    \n}');
    expect(expand('java', 'sout')).toBe('System.out.println();');
    expect(expand('csharp', 'cw')).toBe('Console.WriteLine();');
    expect(expand('csharp', 'prop')).toBe('public int Ad { get; set; }');
    expect(expand('python', 'ifmain')).toBe('if __name__ == "__main__":\n    main()');
    expect(expand('cpp', 'cout')).toBe('std::cout << değer << std::endl;');
    expect(expand('rust', 'pl')).toBe('println!("{}", değer);');
    expect(expand('python', 'prf')).toBe('print(f"metin: {değer}")');
  });

  it('girintili satırda açılınca alt satırlar da girintilenir', () => {
    expect(expand('java', 'fori', '    ')).toBe('    for (int i = 0; i < n; i++) {\n        \n    }');
  });

  it('nesne.özellik ortasında açılmaz; snippet olmayan kelimede Tab başka işe gider', () => {
    const state = EditorState.create({ doc: 'liste.for', selection: { anchor: 9 } });
    const view = { state, dispatch: () => {} };
    expect(expandSnippet(() => 'python')(view as never)).toBe(false);
    const other = EditorState.create({ doc: 'xyzabc', selection: { anchor: 6 } });
    expect(expandSnippet(() => 'python')({ state: other, dispatch: () => {} } as never)).toBe(false);
  });

  it('şablon çevirisi: düz süslü parantezler kaçırılır, $0 son alan olur', () => {
    expect(_toCodeMirror('if (a) {\n\t$0\n}')).toBe('if (a) \\{\n\t${0}\n\\}');
    expect(_toCodeMirror('f"{${2:x}}"')).toBe('f"\\{${2:x}\\}"');
  });
});
