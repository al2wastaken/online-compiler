import type { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely';

/** Veritabanı tablolarının tipleri (migrations/ ile aynı tutulmalı). */

type CreatedAt = ColumnType<Date, Date | string | undefined, never>;
type Timestamp = ColumnType<Date, Date | string, Date | string>;
type Json<T> = ColumnType<T, string, string>;

export interface UsersTable {
  id: Generated<number>;
  username: string;
  password_hash: string;
  email: string | null;
  email_verified: Generated<boolean>;
  google_sub: string | null;
  google_email: string | null;
  theme: string | null;
  /** IDE panel düzeni (@oc/shared Layout); NULL: varsayılan. */
  ui_layout: Json<unknown> | null;
  created_at: CreatedAt;
}

export interface LanguagesTable {
  id: number;
  name: string;
  docker_image: string;
  file_name: string;
  compile_command: string | null;
  run_command: string;
  allowed_extensions: string[];
  /** 'code', 'notes' (çalıştırılmayan düz metin notlar) veya 'sql' (kalıcı veritabanlı SQL çalışma ortamı). */
  kind: Generated<'code' | 'notes' | 'sql'>;
  /** SQL çalışma ortamlarının lehçesi; diğer dillerde null. */
  sql_dialect: Generated<'postgres' | 'mysql' | 'tsql' | 'sqlite' | null>;
  active: Generated<boolean>;
  sort_order: Generated<number>;
}

export interface ExamplesTable {
  id: Generated<number>;
  language_id: number;
  title: string;
  code: string;
  stdin: string | null;
  sort_order: Generated<number>;
  /** Örnekle birlikte yüklenen hazır veritabanı (web static/samples/<ad>.db); yalnızca SQL örneklerinde. */
  sample_database: string | null;
}

export interface WorkspacesTable {
  id: Generated<number>;
  user_id: number;
  language_id: number;
  name: string;
  active_file: string | null;
  created_at: CreatedAt;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface WorkspaceFilesTable {
  id: Generated<number>;
  workspace_id: number;
  name: string;
  content: string;
  sort_order: number;
}

/** SQL çalışma ortamının kalıcı veritabanı (SQLite dosyası). */
export interface WorkspaceDatabasesTable {
  workspace_id: number;
  data: Buffer;
  updated_at: Generated<Date>;
}

export interface EmailCodesTable {
  user_id: number;
  email: string;
  code_hash: Buffer;
  code_salt: Buffer;
  attempts: Generated<number>;
  sent_at: Timestamp;
  expires_at: Timestamp;
}

export interface PasswordCodesTable {
  user_id: number;
  email: string;
  code_hash: Buffer | null;
  code_salt: Buffer | null;
  attempts: Generated<number>;
  sent_at: Timestamp;
  expires_at: Timestamp;
  token_hash: string | null;
  token_expires_at: Timestamp | null;
}

export interface SessionsTable {
  token_hash: string;
  user_id: number;
  created_at: CreatedAt;
  last_seen_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface AiUsageTable {
  // bigint: pg metin olarak döndürür
  id: Generated<string>;
  user_id: number | null;
  ip: string;
  fingerprint: string | null;
  device_key: string | null;
  status: Generated<number>;
  model: string | null;
  units: Generated<number>;
  input_tokens: number | null;
  cached_tokens: number | null;
  output_tokens: number | null;
  thought_tokens: number | null;
  created_at: CreatedAt;
}

export interface AiConversationsTable {
  id: Generated<string>;
  user_id: number;
  workspace_id: number | null;
  title: string;
  pinned: Generated<boolean>;
  created_at: CreatedAt;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface AiMessagesTable {
  id: Generated<string>;
  conversation_id: string;
  role: 'user' | 'model';
  text: string;
  thoughts: string | null;
  steps: Json<unknown> | null;
  changes: Json<unknown> | null;
  proposed_workspace: Json<unknown> | null;
  applied: boolean | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  thought_tokens: number | null;
  units: number | null;
  created_at: CreatedAt;
}

export interface DailyActivityTable {
  // date: pg Date döndürür; Türkiye günü olarak 'YYYY-MM-DD' metniyle yazılır
  day: ColumnType<Date, string, string>;
  visitor: string;
  user_id: number | null;
  is_member: boolean;
  opens: Generated<number>;
  runs: Generated<number>;
  ai_messages: Generated<number>;
}

export interface SharesTable {
  code: string;
  workspace_id: number;
  user_id: number;
  name: string;
  language_id: number;
  active_file: string | null;
  files: Json<{ name: string; content: string }[]>;
  views: Generated<number>;
  copies: Generated<number>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface LayoutPresetsTable {
  id: Generated<number>;
  user_id: number;
  name: string;
  layout: Json<unknown>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface Database {
  users: UsersTable;
  languages: LanguagesTable;
  examples: ExamplesTable;
  workspaces: WorkspacesTable;
  workspace_files: WorkspaceFilesTable;
  workspace_databases: WorkspaceDatabasesTable;
  email_codes: EmailCodesTable;
  password_codes: PasswordCodesTable;
  sessions: SessionsTable;
  ai_usage: AiUsageTable;
  ai_conversations: AiConversationsTable;
  ai_messages: AiMessagesTable;
  daily_activity: DailyActivityTable;
  shares: SharesTable;
  layout_presets: LayoutPresetsTable;
}

export type User = Selectable<UsersTable>;
export type NewUser = Insertable<UsersTable>;
export type UserUpdate = Updateable<UsersTable>;
export type Language = Selectable<LanguagesTable>;
export type Workspace = Selectable<WorkspacesTable>;
