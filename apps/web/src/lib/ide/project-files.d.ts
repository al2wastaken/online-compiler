import type { SourceFile } from '@oc/shared';
/** Zip'e girecek dosyalar: workspace'in dosyaları + dile göre requirements.txt, pom.xml, Makefile, README.md ... */
export function build(ws: { name: string; mainFile: string; files: readonly SourceFile[] }): SourceFile[];
export function pythonRequirements(files: readonly SourceFile[]): string[];
