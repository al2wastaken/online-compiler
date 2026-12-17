export interface LintProblem {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  message: string;
  warning: boolean;
}
/** language: python | c | cpp | java | csharp | javascript. "code": metin ve yorum içleri boşlukla silinmiş kod. */
export function analyze(text: string, language: string): { problems: LintProblem[]; code: string };
