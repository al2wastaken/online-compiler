import { MAX_DATABASE_BYTES } from '@oc/shared';
import { afterAll, describe as group, expect, it } from 'vitest';
import type { RunResult } from '../../src/runner/types';
import { MYSQL, POSTGRES, SQLITE, TSQL, createRunner, describe, filesFor, has, language } from './helpers';

/**
 * SQL çalışma ortamı: kalıcı veritabanı, lehçe çevirisi ve sınırlar gerçek konteynerde denenir.
 * Veritabanı her çalıştırmada konteynere kopyalanır, değiştiyse sonuçla geri döner.
 */
const runner = createRunner();
afterAll(() => runner.close());

async function runSql(languageId: number, sql: string, database: Buffer | null = null): Promise<RunResult> {
  return runner.run(language(languageId), filesFor(languageId, sql), '', { database });
}

const ok = (r: RunResult) => !r.systemError && !r.timedOut && r.exitCode === 0;

group('SQL çalışma ortamı', () => {
  it('veritabanı çalıştırmalar arasında kalıcıdır, değişmeyen veritabanı geri gönderilmez', async () => {
    const first = await runSql(SQLITE, 'CREATE TABLE t (x INTEGER);\nINSERT INTO t VALUES (41);');
    expect(ok(first), describe(first)).toBe(true);
    expect(first.database?.subarray(0, 15).toString()).toBe('SQLite format 3');

    const second = await runSql(SQLITE, 'UPDATE t SET x = x + 1;\nSELECT x FROM t;', first.database);
    expect(ok(second), describe(second)).toBe(true);
    expect(second.stdout).toContain('42');
    expect(second.database).not.toBeNull();

    const readOnly = await runSql(SQLITE, 'SELECT x FROM t;', second.database);
    expect(readOnly.stdout).toContain('42');
    expect(readOnly.database, 'yalnızca okuyan sorgu veritabanını değiştirmemeli').toBeNull();
  });

  it.concurrent.for([
    {
      name: 'PostgreSQL: SERIAL, ILIKE, :: ve RETURNING',
      id: POSTGRES,
      sql: "CREATE TABLE k (id SERIAL PRIMARY KEY, ad TEXT);\nINSERT INTO k (ad) VALUES ('Ayşe'), ('ali') RETURNING id;\nSELECT ad, '7'::int + 1 AS s FROM k WHERE ad ILIKE 'AL%';",
      expect: ['ali', '8'],
    },
    {
      name: 'MySQL: AUTO_INCREMENT, ENGINE, CONCAT, LIMIT a,b ve SHOW TABLES',
      id: MYSQL,
      sql: "CREATE TABLE k (id INT AUTO_INCREMENT PRIMARY KEY, ad VARCHAR(20)) ENGINE=InnoDB;\nINSERT INTO k (ad) VALUES ('a'), ('b'), ('c');\nSELECT CONCAT('ad-', ad) AS x FROM k ORDER BY id LIMIT 1, 1;\nSHOW TABLES;",
      expect: ['ad-b', 'k'],
    },
    {
      name: "SQL Server: IDENTITY, TOP, N'' ve + ile birleştirme",
      id: TSQL,
      sql: "CREATE TABLE k (id INT IDENTITY(1,1) PRIMARY KEY, ad NVARCHAR(20));\nINSERT INTO k (ad) VALUES (N'Ayşe'), (N'Ali');\nSELECT TOP 1 'Sn. ' + ad AS x FROM k ORDER BY id DESC;",
      expect: ['Sn. Ali'],
    },
    {
      name: 'PostgreSQL: EXTRACT, DATE_TRUNC ve iki tarihin farkı',
      id: POSTGRES,
      sql: "CREATE TABLE s (a DATE, b DATE);\nINSERT INTO s VALUES ('1996-07-04', '1996-07-16');\nSELECT EXTRACT(YEAR FROM a) AS yil, DATE_TRUNC('month', a) AS ay, b - a AS gun, a + 30 AS sonra FROM s;",
      expect: ['1996 | 1996-07-01 00:00:00 |  12 | 1996-08-03'],
    },
    {
      name: 'MySQL: YEAR, MONTHNAME, LAST_DAY ve TIMESTAMPDIFF',
      id: MYSQL,
      sql: "SELECT YEAR('1996-07-04') AS y, MONTHNAME('1996-07-04') AS ay, LAST_DAY('1996-02-04') AS son, TIMESTAMPDIFF(YEAR, '1997-12-31', '1998-01-01') AS f;",
      expect: ['1996 | July | 1996-02-29 | 0'],
    },
    {
      name: 'SQL Server: YEAR (görünüm içinde de), DATEPART, DATENAME ve DATEDIFF',
      id: TSQL,
      sql: "CREATE TABLE s (d DATE);\nINSERT INTO s VALUES ('1996-07-04');\nGO\nCREATE VIEW v AS SELECT YEAR(d) AS yil, DATENAME(month, d) AS ay FROM s;\nGO\nSELECT yil, ay FROM v;\nSELECT DATEPART(quarter, d) AS q, DATEDIFF(year, '1995-12-31', d) AS f FROM s;\nSELECT YEAR(d) FROM s;",
      expect: ['1996 | July', '3 | 1', 'YEAR('],
    },
  ])('$name', async (test) => {
    const r = await runSql(test.id, test.sql);
    expect(ok(r), describe(r)).toBe(true);
    for (const part of test.expect) expect(r.stdout, describe(r)).toContain(part);
  });

  it('prosedürel komutlar (DECLARE, EXEC) Türkçe hata ile reddedilir', async () => {
    const r = await runSql(TSQL, 'DECLARE @x INT = 1;');
    expect(r.exitCode).not.toBe(0);
    expect(has(r.stdout + r.stderr, 'desteklenmez'), describe(r)).toBe(true);
  });

  it('veritabanı 2 MB sınırını aşamaz', async () => {
    const r = await runSql(
      SQLITE,
      "CREATE TABLE b (x TEXT);\nWITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)\nINSERT INTO b SELECT hex(randomblob(500)) FROM n;",
    );
    expect(r.exitCode, describe(r)).not.toBe(0);
    expect(has(r.stdout + r.stderr, 'dolu') || has(r.stdout + r.stderr, 'sınır'), describe(r)).toBe(true);
    expect((r.database?.length ?? 0) <= MAX_DATABASE_BYTES).toBe(true);
  });

  it('SQLite olmayan veya çok büyük veritabanı konteynere gönderilmez', async () => {
    const fake = await runSql(SQLITE, 'SELECT 1;', Buffer.from('bu bir veritabanı değil'));
    expect(fake.systemError, describe(fake)).toBeTruthy();
    const big = Buffer.concat([Buffer.from('SQLite format 3\u0000'), Buffer.alloc(MAX_DATABASE_BYTES)]);
    const tooBig = await runSql(SQLITE, 'SELECT 1;', big);
    expect(tooBig.systemError, describe(tooBig)).toBeTruthy();
  });

  it("SQL'den dosya sistemine ve dış veritabanlarına erişilemez (ATTACH, load_extension)", async () => {
    const attach = await runSql(SQLITE, "ATTACH DATABASE '/code/baska.db' AS b;\nCREATE TABLE b.t (x);");
    const ext = await runSql(SQLITE, "SELECT load_extension('/tmp/x');");
    for (const r of [attach, ext]) expect(r.exitCode, describe(r)).not.toBe(0);
  });
});
