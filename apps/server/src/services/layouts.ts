import { parseLayout, type Layout } from '@oc/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema';

export interface LayoutPreset {
  id: number;
  name: string;
  layout: Layout;
}

/**
 * Kullanıcının IDE panel düzeni ve kendi düzenleri. Veritabanındaki JSON her okunuşta yeniden doğrulanır
 * (model değişirse eski kayıt onarılır; bozuksa yok sayılır).
 */
export class LayoutRepository {
  constructor(private readonly db: Kysely<Database>) {}

  async current(userId: number): Promise<Layout | null> {
    const row = await this.db.selectFrom('users').select('ui_layout').where('id', '=', userId).executeTakeFirst();
    return row?.ui_layout ? parseLayout(row.ui_layout) : null;
  }

  async saveCurrent(userId: number, layout: Layout | null): Promise<void> {
    await this.db
      .updateTable('users')
      .set({ ui_layout: layout ? JSON.stringify(layout) : null })
      .where('id', '=', userId)
      .execute();
  }

  async presets(userId: number): Promise<LayoutPreset[]> {
    const rows = await this.db
      .selectFrom('layout_presets')
      .select(['id', 'name', 'layout'])
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    const result: LayoutPreset[] = [];
    for (const row of rows) {
      const layout = parseLayout(row.layout);
      if (layout) result.push({ id: row.id, name: row.name, layout });
    }
    return result;
  }

  async count(userId: number): Promise<number> {
    const row = await this.db
      .selectFrom('layout_presets')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  async nameTaken(userId: number, name: string, exceptId: number | null = null): Promise<boolean> {
    let query = this.db
      .selectFrom('layout_presets')
      .select('id')
      .where('user_id', '=', userId)
      .where(sql<boolean>`lower(name) = lower(${name})`);
    if (exceptId !== null) query = query.where('id', '<>', exceptId);
    return !!(await query.executeTakeFirst());
  }

  async create(userId: number, name: string, layout: Layout): Promise<LayoutPreset> {
    const row = await this.db
      .insertInto('layout_presets')
      .values({ user_id: userId, name, layout: JSON.stringify(layout), updated_at: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { id: row.id, name, layout };
  }

  /** Bulunamazsa (başkasının veya silinmiş) false. */
  async update(userId: number, id: number, changes: { name?: string; layout?: Layout }): Promise<boolean> {
    const result = await this.db
      .updateTable('layout_presets')
      .set({
        ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(changes.layout !== undefined ? { layout: JSON.stringify(changes.layout) } : {}),
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return result.numUpdatedRows > 0n;
  }

  async remove(userId: number, id: number): Promise<boolean> {
    const result = await this.db
      .deleteFrom('layout_presets')
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return result.numDeletedRows > 0n;
  }
}
