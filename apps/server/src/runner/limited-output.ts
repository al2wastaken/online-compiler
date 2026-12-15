/**
 * Bir çıktı akışını sonuna kadar okur ama yalnızca ilk maxBytes baytı saklar; fazlasını atar (akış tıkanmasın diye
 * okumaya devam edilir). onText verilirse saklanan her parça hemen metne çevrilip iletilir (terminal için).
 * Çok baytlı UTF-8 karakterler (ğ, ü...) iki parçaya bölünebilir; TextDecoder akış modunda bunu birleştirir.
 */
export class LimitedOutput {
  private readonly chunks: Buffer[] = [];
  private kept = 0;
  private readonly decoder = new TextDecoder('utf-8');
  truncated = false;

  constructor(
    private readonly maxBytes: number,
    private readonly onText?: (text: string) => void,
  ) {}

  push(chunk: Buffer): void {
    const room = this.maxBytes - this.kept;
    if (chunk.length > room) this.truncated = true;
    if (room <= 0) return;
    const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
    this.chunks.push(part);
    this.kept += part.length;
    if (this.onText) {
      const text = this.decoder.decode(part, { stream: true });
      if (text) this.onText(text);
    }
  }

  get text(): string {
    return new TextDecoder('utf-8').decode(Buffer.concat(this.chunks));
  }
}
