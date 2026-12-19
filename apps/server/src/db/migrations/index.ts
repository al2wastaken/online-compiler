import type { Migration, MigrationProvider } from 'kysely/migration';
import * as m0001 from './0001_init';
import * as m0002 from './0002_daily_activity';
import * as m0003 from './0003_shares';
import * as m0004 from './0004_ui_layout';
import * as m0005 from './0005_ai_pinned';
import * as m0006 from './0006_ai_general_chats';
import * as m0007 from './0007_notes_kind';
import * as m0008 from './0008_sql_workspaces';
import * as m0009 from './0009_example_databases';

/**
 * Migration listesi. Dosyadan okumak yerine burada açıkça sıralanır; böylece derlenmiş (tek dosyalık) sunucuda da
 * çalışır. Yeni migration = yeni dosya + bu listeye bir satır. Uygulanmış bir migration asla değiştirilmez.
 */
const migrations: Record<string, Migration> = {
  '0001_init': m0001,
  '0002_daily_activity': m0002,
  '0003_shares': m0003,
  '0004_ui_layout': m0004,
  '0005_ai_pinned': m0005,
  '0006_ai_general_chats': m0006,
  '0007_notes_kind': m0007,
  '0008_sql_workspaces': m0008,
  '0009_example_databases': m0009,
};

export const migrationProvider: MigrationProvider = {
  getMigrations: async () => migrations,
};
