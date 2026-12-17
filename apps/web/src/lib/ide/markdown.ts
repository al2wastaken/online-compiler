/**
 * Yapay zekâ cevapları için basit ve güvenli Markdown: başlık, liste, kod bloğu, `kod`, **kalın** ve _eğik_.
 * Metin HTML'e çevrilmez; bir veri ağacı üretilir ve Svelte bunu yalnızca metin olarak çizer (Markdown.svelte).
 */

export type Inline = { type: 'text' | 'code' | 'strong' | 'em'; text: string };

export type MdBlock =
  | { type: 'p'; inline: Inline[] }
  | { type: 'h3' | 'h4'; inline: Inline[] }
  | { type: 'pre'; code: string }
  | { type: 'ul' | 'ol'; items: Inline[][] };

const INLINE_PATTERN = /(`[^`]+`)|(\*\*[^*]+\*\*)|(_[^_\s][^_]*_)|(\*[^*\s][^*]*\*)/g;

export function parseInline(text: string): Inline[] {
  const result: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index;
    if (index > last) result.push({ type: 'text', text: text.slice(last, index) });
    const token = match[0];
    if (match[1]) result.push({ type: 'code', text: token.slice(1, -1) });
    else if (match[2]) result.push({ type: 'strong', text: token.slice(2, -2) });
    else result.push({ type: 'em', text: token.slice(1, -1) });
    last = index + token.length;
  }
  if (last < text.length) result.push({ type: 'text', text: text.slice(last) });
  return result;
}

export function parseMarkdown(markdown: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
  let paragraph: string[] | null = null;
  let list: Extract<MdBlock, { type: 'ul' | 'ol' }> | null = null;
  // Listenin son maddesinin ham metni (girintili devam satırları eklenir)
  let lastItem: string | null = null;

  const closeParagraph = () => {
    if (paragraph) blocks.push({ type: 'p', inline: parseInline(paragraph.join(' ')) });
    paragraph = null;
  };
  const closeItem = () => {
    if (list && lastItem !== null) list.items[list.items.length - 1] = parseInline(lastItem);
    lastItem = null;
  };
  const closeList = () => {
    closeItem();
    list = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      // Kod bloğu (akış sırasında henüz kapanmamış olabilir)
      closeParagraph();
      closeList();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) code.push(lines[i]!);
      blocks.push({ type: 'pre', code: code.join('\n') });
      continue;
    }
    if (!line.trim()) {
      closeParagraph();
      closeItem();
      continue;
    }
    const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      closeParagraph();
      closeList();
      blocks.push({ type: heading[1]!.length <= 2 ? 'h3' : 'h4', inline: parseInline(heading[2]!.replace(/\s*#+\s*$/, '')) });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const number = bullet ? null : /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || number) {
      closeParagraph();
      closeItem();
      const type = bullet ? 'ul' : 'ol';
      if (!list || list.type !== type) {
        list = { type, items: [] };
        blocks.push(list);
      }
      lastItem = (bullet ?? number)![1]!;
      list.items.push([]);
      continue;
    }
    if (lastItem !== null && /^\s+/.test(line)) {
      lastItem += ' ' + line.trim();
      continue;
    }
    closeList();
    (paragraph ??= []).push(line.trim());
  }
  closeParagraph();
  closeList();
  return blocks;
}
