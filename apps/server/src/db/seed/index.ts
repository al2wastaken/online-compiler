import type { Kysely } from 'kysely';
import type { Database } from '../schema';
import examples from './examples.json' with { type: 'json' };
import { languages } from './languages';

interface ExampleSeed {
  languageId: number;
  sortOrder: number;
  title: string;
  stdin: string | null;
  code: string;
  sampleDatabase?: string;
}

/**
 * Başlangıç verileri: diller ve örnek programlar. Tekrar çalıştırılabilir: diller id'ye göre güncellenir/eklenir,
 * örnekler baştan yazılır. Tek işlem içinde çalışır; yarıda kalırsa hiçbir şey değişmez.
 */
export async function seed(db: Kysely<Database>): Promise<{ languages: number; examples: number }> {
  const rows = examples as ExampleSeed[];
  await db.transaction().execute(async (trx) => {
    for (const language of languages) {
      const { id: _id, ...rest } = language;
      await trx
        .insertInto('languages')
        .values(language)
        .onConflict((oc) => oc.column('id').doUpdateSet(rest))
        .execute();
    }
    await trx.deleteFrom('examples').execute();
    await trx
      .insertInto('examples')
      .values(
        rows.map((e) => ({
          language_id: e.languageId,
          sort_order: e.sortOrder,
          title: e.title,
          stdin: e.stdin,
          code: e.code,
          sample_database: e.sampleDatabase ?? null,
        })),
      )
      .execute();
  });
  return { languages: languages.length, examples: rows.length };
}
