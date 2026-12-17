/** AI Chat'in önerdiği dosya değişiklikleri için satır farkı (en uzun ortak alt dizi). */

export type DiffOp = { type: 'same' | 'add' | 'del'; text: string };
export type DiffLine = { type: 'same' | 'add' | 'del' | 'skip'; text: string };

/** Metni satırlara böler; dosya sonundaki satır sonu boş bir satır sayılmaz ("a\n" tek satırdır). */
function toLines(text: string): string[] {
  if (!text) return [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function lineDiff(oldText: string, newText: string): DiffOp[] {
  const a = toLines(oldText);
  const b = toLines(newText);
  // Baştaki ve sondaki ortak satırlar tabloya girmesin (çoğu değişiklik küçüktür)
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const ops: DiffOp[] = [];
  for (let i = 0; i < start; i++) ops.push({ type: 'same', text: a[i]! });
  const n = endA - start;
  const m = endB - start;
  if (n * m > 4_000_000) {
    // Çok büyük: ayrıntısız (hepsi silindi + eklendi)
    for (let i = start; i < endA; i++) ops.push({ type: 'del', text: a[i]! });
    for (let i = start; i < endB; i++) ops.push({ type: 'add', text: b[i]! });
  } else {
    const lcs: Uint32Array[] = [];
    for (let i = n; i >= 0; i--) {
      lcs[i] = new Uint32Array(m + 1);
      for (let j = m - 1; j >= 0 && i < n; j--) {
        lcs[i]![j] = a[start + i] === b[start + j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
      }
    }
    let i = 0;
    let k = 0;
    while (i < n || k < m) {
      if (i < n && k < m && a[start + i] === b[start + k]) {
        ops.push({ type: 'same', text: a[start + i]! });
        i++;
        k++;
      } else if (i < n && (k >= m || lcs[i + 1]![k]! >= lcs[i]![k + 1]!)) {
        // Eşitlikte önce silinen satır gelir (alışılmış "- eski / + yeni" düzeni)
        ops.push({ type: 'del', text: a[start + i]! });
        i++;
      } else {
        ops.push({ type: 'add', text: b[start + k]! });
        k++;
      }
    }
  }
  for (let i = endA; i < a.length; i++) ops.push({ type: 'same', text: a[i]! });
  return ops;
}

/** Değişen satırların çevresinde 3 satır bağlam; uzun değişmeyen bölümler tek satıra iner. */
export function collapsedDiff(oldText: string, newText: string): { lines: DiffLine[]; added: number; removed: number } {
  const ops = lineDiff(oldText, newText);
  const near = new Array<boolean>(ops.length).fill(false);
  let added = 0;
  let removed = 0;
  ops.forEach((op, index) => {
    if (op.type === 'same') return;
    if (op.type === 'add') added++;
    else removed++;
    for (let d = Math.max(0, index - 3); d <= Math.min(ops.length - 1, index + 3); d++) near[d] = true;
  });
  const lines: DiffLine[] = [];
  let skipped = 0;
  const flush = () => {
    if (skipped > 0) lines.push({ type: 'skip', text: `⋯ ${skipped} satır değişmedi` });
    skipped = 0;
  };
  ops.forEach((op, index) => {
    if (op.type === 'same' && !near[index]) {
      skipped++;
      return;
    }
    flush();
    lines.push({ type: op.type, text: (op.type === 'add' ? '+ ' : op.type === 'del' ? '- ' : '  ') + op.text });
  });
  flush();
  return { lines, added, removed };
}
