import type { LanguageKind, SqlDialect } from '@oc/shared';
import { api } from '../api.ts';

/** Diller, örnekler ve editör sınırları (GET /api/languages). Sayfa açılınca bir kez yüklenir. */
export interface Example {
  id: number;
  title: string;
  code: string;
  stdin: string | null;
  /** Örnekle birlikte yüklenen hazır veritabanının adı (static/samples/<ad>.db); yoksa null. */
  sampleDatabase: string | null;
}

export interface Language {
  id: number;
  name: string;
  fileName: string;
  allowedExtensions: string[];
  /** 'notes': çalıştırılmayan düz metin notlar (terminal yok); 'sql': kalıcı veritabanlı SQL çalışma ortamı. */
  kind: LanguageKind;
  /** SQL çalışma ortamının lehçesi; diğer dillerde null. */
  sqlDialect: SqlDialect | null;
  compiled: boolean;
  examples: Example[];
}

interface CatalogResponse {
  languages: Language[];
  limits: { interactiveTimeoutSeconds: number; maxWorkspaces: number; aiEnabled: boolean; aiMaxMessage: number };
}

export const catalog = $state({
  languages: [] as Language[],
  limits: { interactiveTimeoutSeconds: 60, maxWorkspaces: 50, aiEnabled: false, aiMaxMessage: 4000 },
});

export async function loadCatalog(): Promise<void> {
  const result = await api.get<CatalogResponse>('/api/languages');
  catalog.languages = result.languages;
  catalog.limits = result.limits;
}

export function languageById(id: number): Language | undefined {
  return catalog.languages.find((l) => l.id === id);
}

/** Örnek girdisi olan örnekler için açılışta gösterilen ipucu. */
export function inputHint(example: Example): string {
  if (!example.stdin?.trim()) return '';
  const lines = example.stdin.replace(/\r\n/g, '\n').trim().replace(/\n/g, ' ⏎ ');
  return `Bu örnek girdi bekler; çalıştırınca terminale örneğin şunu yazabilirsiniz: ${lines}`;
}
