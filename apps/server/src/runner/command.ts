/**
 * languages tablosundaki komutu argümanlara böler (kabuk kullanılmaz). {kaynaklar} yer tutucusu, kaynak dosyaların
 * konteyner içindeki yollarıyla (her biri ayrı argüman); {dosya} çalıştırılacak tek dosyanın yoluyla (SQL'de editörde
 * açık .sql dosyası) değiştirilir.
 */
export function buildCommand(command: string, sources: readonly string[], entry?: string): string[] {
  const args: string[] = [];
  for (const part of command.split(/[ \t]+/)) {
    if (!part) continue;
    if (part === '{kaynaklar}') args.push(...sources);
    else if (part === '{dosya}') args.push(entry ?? sources[0] ?? '');
    else args.push(part);
  }
  return args;
}

/** Arşivi exec argümanlarına bölünmüş base64 parçalarına çevirir (tek argüman 128 KB'ı geçemez). */
export function base64Chunks(data: Buffer, chunkSize = 64 * 1024): string[] {
  const text = data.toString('base64');
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += chunkSize) chunks.push(text.slice(i, i + chunkSize));
  return chunks;
}
