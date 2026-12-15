export interface FigureSource {
  count(): number;
  url(index: number): string;
  onSelect(index: number): void;
}
export function setup(dialog: HTMLDialogElement): { open(source: FigureSource, startIndex: number): void };
