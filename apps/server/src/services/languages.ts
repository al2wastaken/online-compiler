import type { Kysely } from 'kysely';
import type { Database } from '../db/schema';
import type { RunnerLanguage } from '../runner/types';

export interface LanguageRow extends RunnerLanguage {
  id: number;
  sortOrder: number;
}

const CACHE_MS = 60_000;

/**
 * Etkin diller. Diller veridir (languages tablosu); dil bilgisi (imaj, komutlar) yalnızca buradan gelir, tarayıcıdan
 * yalnızca kimlik alınır. Tablo nadiren değiştiği için 60 sn bellekte tutulur.
 */
export class LanguageRepository {
  private cache: { until: number; languages: Promise<LanguageRow[]> } | null = null;

  constructor(private readonly db: Kysely<Database>) {}

  list(): Promise<LanguageRow[]> {
    if (!this.cache || this.cache.until < Date.now()) {
      const languages = this.load();
      this.cache = { until: Date.now() + CACHE_MS, languages };
      languages.catch(() => (this.cache = null)); // hata önbellekte kalmasın
    }
    return this.cache.languages;
  }

  async getActive(id: unknown): Promise<LanguageRow | null> {
    if (typeof id !== 'number' || !Number.isInteger(id)) return null;
    return (await this.list()).find((l) => l.id === id) ?? null;
  }

  private async load(): Promise<LanguageRow[]> {
    const rows = await this.db
      .selectFrom('languages')
      .selectAll()
      .where('active', '=', true)
      .orderBy('sort_order')
      .orderBy('id')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      dockerImage: r.docker_image,
      fileName: r.file_name,
      compileCommand: r.compile_command,
      runCommand: r.run_command,
      allowedExtensions: r.allowed_extensions,
      kind: r.kind,
      sqlDialect: r.sql_dialect,
      sortOrder: r.sort_order,
    }));
  }
}
