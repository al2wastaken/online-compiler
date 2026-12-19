"""Online Compiler SQL çalıştırıcısı.

Kullanım:  python3 -I /opt/oc-sql/run.py <lehçe> <veritabanı> <sql dosyası>
Lehçeler:  postgres, mysql, tsql, sqlite

Motor her zaman SQLite'tır. Seçilen lehçede yazılmış her komut sqlglot ile SQLite'a çevrilir ve sırayla çalıştırılır;
SELECT sonuçları tablo olarak, diğer komutların sonucu kısa bir satırla yazılır. İlk hatada durulur (o ana kadarki
değişiklikler kalır). Veritabanı dosyası sunucuda saklanır ve sonraki çalıştırmada yeniden verilir.

Lehçeye özgü listeleme komutları da tanınır: SHOW TABLES / DESCRIBE (MySQL), \\dt / \\d (PostgreSQL),
sp_tables / sp_help / sp_columns (SQL Server), .tables / .schema (SQLite) ve information_schema.tables / columns.
"""

import datetime
import logging
import math
import os
import re
import sqlite3
import sys

import sqlglot
from sqlglot import exp
from sqlglot.dialects.dialect import Dialect
from sqlglot.tokens import TokenType

# Sunucudaki MAX_DATABASE_BYTES ile aynı olmalı (packages/shared workspace-rules.ts)
MAX_DATABASE_BYTES = 2 * 1024 * 1024
MAX_ROWS_SHOWN = 200
MAX_CELL_WIDTH = 60

DIALECT_NAMES = {'postgres': 'PostgreSQL', 'mysql': 'MySQL', 'tsql': 'SQL Server', 'sqlite': 'SQLite'}
DEFAULT_SCHEMA = {'postgres': 'public', 'mysql': 'main', 'tsql': 'dbo', 'sqlite': 'main'}

# Yordamsal komutlar: SQLite'ta karşılıkları yok, anlaşılır bir mesajla reddedilir
PROCEDURAL = re.compile(
    r'^\s*(DECLARE|PRINT|EXEC(UTE)?\b(?!\s+sp_(help|tables|columns)\b)|SET\s+@|WHILE|IF\s|RAISERROR|THROW|TRY|'
    r'CREATE\s+(OR\s+(REPLACE|ALTER)\s+)?(PROCEDURE|PROC|FUNCTION)|ALTER\s+(PROCEDURE|PROC|FUNCTION)|DO\s|CALL\s|'
    r'DELIMITER|USE\s|CREATE\s+(DATABASE|SCHEMA)|DROP\s+(DATABASE|SCHEMA))',
    re.IGNORECASE,
)


def authorizer(action, arg1, arg2, db_name, trigger):
    """Başka veritabanı dosyası açılamaz (ATTACH yalnızca ':memory:'); max_page_count sınırı değiştirilemez."""
    if action == sqlite3.SQLITE_ATTACH and arg1 not in (':memory:', ''):
        return sqlite3.SQLITE_DENY
    if action == sqlite3.SQLITE_PRAGMA and arg1 and arg1.lower() in ('max_page_count', 'page_size', 'writable_schema') and arg2:
        return sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_OK


def out(text=''):
    sys.stdout.write(text.rstrip() + '\n')


def err(text):
    sys.stdout.flush()
    sys.stderr.write(text + '\n')
    sys.stderr.flush()


# ---------------------------------------------------------------------------------------------------------------
# Komutlara bölme
# ---------------------------------------------------------------------------------------------------------------


def split_statements(sql, dialect):
    """Metni komutlara böler: [(metin, satır)]. Noktalı virgül, CASE/BEGIN...END bloklarının içinde bölmez.
    T-SQL'deki tek başına "GO" satırları komut ayırıcıdır."""
    if dialect == 'tsql':
        sql = re.sub(r'(?im)^[ \t]*GO[ \t]*;?[ \t]*$', ';', sql)
    # psql / sqlite3 kabuğu meta komutları (\dt, .tables) satır başında olur; sqlglot bunları okuyamaz. Satır
    # numaraları değişmesin diye metinden boş satırla çıkarılırlar.
    metas = []
    lines = sql.split('\n')
    for number, line in enumerate(lines, start=1):
        if re.match(r'^\s*(\\[a-zA-Z]|\.(tables|schema)\b)', line):
            metas.append(('meta', line.strip().rstrip(';'), number))
            lines[number - 1] = ''
    statements = metas + [('sql', text, line) for text, line in _split_sql('\n'.join(lines), dialect)]
    statements.sort(key=lambda s: s[2])
    return statements


def _split_sql(sql, dialect):
    if not sql.strip():
        return []
    tokens = Dialect.get_or_raise(dialect).tokenize(sql)
    result = []
    start = None
    start_line = 1
    depth = 0
    first_word = None
    for token in tokens:
        if start is None:
            start = token.start
            start_line = token.line
            first_word = token.token_type
        if token.token_type == TokenType.CASE:
            depth += 1
        elif token.token_type == TokenType.BEGIN and first_word == TokenType.CREATE:
            depth += 1
        elif token.token_type == TokenType.END and depth > 0:
            depth -= 1
        elif token.token_type == TokenType.SEMICOLON and depth == 0:
            text = sql[start : token.start].strip()
            if text:
                result.append((text, start_line))
            start = None
    if start is not None:
        text = sql[start:].strip()
        if text:
            result.append((text, start_line))
    return result


# ---------------------------------------------------------------------------------------------------------------
# Lehçeden SQLite'a çeviri
# ---------------------------------------------------------------------------------------------------------------

SERIAL_TYPES = {'SERIAL', 'BIGSERIAL', 'SMALLSERIAL'}


class WarningCollector(logging.Handler):
    def __init__(self):
        super().__init__()
        self.messages = []

    def emit(self, record):
        self.messages.append(record.getMessage())


WARNINGS = WarningCollector()
logging.getLogger('sqlglot').addHandler(WARNINGS)
logging.getLogger('sqlglot').propagate = False


def _is_texty(node):
    if isinstance(node, exp.Literal) and node.is_string:
        return True
    if isinstance(node, (exp.Cast, exp.TryCast)) and node.to.is_type(*exp.DataType.TEXT_TYPES):
        return True
    if isinstance(node, exp.DPipe):
        return True
    if isinstance(node, exp.Add):
        return _is_texty(node.left) or _is_texty(node.right)
    if isinstance(node, exp.Paren):
        return _is_texty(node.this)
    return False


MONTH_NAMES = 'January  February March    April    May      June     July     August   SeptemberOctober  November December '
DAY_NAMES = 'Sunday   Monday   Tuesday  WednesdayThursday Friday   Saturday '


def _part(unit, x, dialect):
    """Tarihin bir parçası (yıl, ay, haftanın günü...), yalnızca SQLite'ın yerleşik fonksiyonlarıyla. Bilinmiyorsa None.
    Yerleşik olmaları gerekir: sonradan tanıtılan fonksiyonlar görünümlerde ve indirilen .db dosyasında çalışmaz."""

    def number(fmt):
        return f"CAST(STRFTIME('{fmt}', {x}) AS INTEGER)"

    simple = {'YEAR': '%Y', 'MONTH': '%m', 'DAY': '%d', 'HOUR': '%H', 'MINUTE': '%M', 'SECOND': '%S', 'EPOCH': '%s'}
    if unit in simple:
        return number(simple[unit])
    if unit == 'QUARTER':
        return f"(({number('%m')} + 2) / 3)"
    if unit in ('DOY', 'DAYOFYEAR'):
        return number('%j')
    if unit == 'ISODOW':
        return f"(({number('%w')} + 6) % 7 + 1)"
    if unit in ('DOW', 'DAYOFWEEK', 'WEEKDAY'):
        # PostgreSQL: pazar = 0; MySQL ve SQL Server: pazar = 1
        return number('%w') if dialect == 'postgres' else f"({number('%w')} + 1)"
    if unit in ('WEEK', 'WEEKISO', 'ISOWEEK', 'ISO_WEEK'):
        if unit == 'WEEK' and dialect == 'tsql':
            first = f"CAST(STRFTIME('%w', {x}, 'start of year') AS INTEGER)"
            return f"(({number('%j')} - 1 + {first}) / 7 + 1)"
        return f"((CAST(STRFTIME('%j', {x}, '-3 days', 'weekday 4') AS INTEGER) - 1) / 7 + 1)"
    return None


def _date_diff(unit, a, b, dialect):
    """b - a, verilen birimde. SQL Server sınır geçişini (yıl/ay değişimi), MySQL TIMESTAMPDIFF dolan birimi sayar."""
    months = (
        f"((STRFTIME('%Y', {b}) - STRFTIME('%Y', {a})) * 12 + STRFTIME('%m', {b}) - STRFTIME('%m', {a}))"
    )
    if dialect == 'tsql':
        if unit == 'YEAR':
            return f"(STRFTIME('%Y', {b}) - STRFTIME('%Y', {a}))"
        if unit == 'QUARTER':
            quarter = "(STRFTIME('%Y', {0}) * 4 + (STRFTIME('%m', {0}) + 2) / 3)"
            return f'({quarter.format(b)} - {quarter.format(a)})'
        return months if unit == 'MONTH' else None
    if unit in ('YEAR', 'QUARTER', 'MONTH'):
        day_a, day_b = f"STRFTIME('%d %H:%M:%S', {a})", f"STRFTIME('%d %H:%M:%S', {b})"
        whole = (
            f'({months} + CASE WHEN JULIANDAY({b}) >= JULIANDAY({a}) AND {day_b} < {day_a} THEN -1 '
            f'WHEN JULIANDAY({b}) < JULIANDAY({a}) AND {day_b} > {day_a} THEN 1 ELSE 0 END)'
        )
        return {'YEAR': f'({whole} / 12)', 'QUARTER': f'({whole} / 3)', 'MONTH': whole}[unit]
    seconds = {'WEEK': 604800, 'DAY': 86400, 'HOUR': 3600, 'MINUTE': 60, 'SECOND': 1}.get(unit)
    return f"((STRFTIME('%s', {b}) - STRFTIME('%s', {a})) / {seconds})" if seconds else None


def _date_trunc(unit, x):
    start = {'YEAR': "'start of year'", 'MONTH': "'start of month'", 'DAY': "'start of day'"}.get(unit)
    if unit == 'QUARTER':
        start = f"'start of month', '-' || ((STRFTIME('%m', {x}) - 1) % 3) || ' months'"
    elif unit == 'WEEK':
        start = "'start of day', '-6 days', 'weekday 1'"
    elif unit == 'HOUR':
        return f"STRFTIME('%Y-%m-%d %H:00:00', {x})"
    return f'DATETIME({x}, {start})' if start else None


def _date_names(fmt, x):
    """Ay ve gün adları (%B, %A, %b, %a): SQLite'ın STRFTIME'ı bunları bilmez, NULL döner."""
    month = f"SUBSTR('{MONTH_NAMES}', STRFTIME('%m', {x}) * 9 - 8, %d)"
    day = f"SUBSTR('{DAY_NAMES}', STRFTIME('%w', {x}) * 9 + 1, %d)"
    names = {'%B': f'RTRIM({month.replace("%d)", "9)")})', '%b': month.replace('%d)', '3)')}
    names.update({'%A': f'RTRIM({day.replace("%d)", "9)")})', '%a': day.replace('%d)', '3)')})
    parts = []
    for piece in re.split(r'(%[BbAa])', fmt):
        if piece in names:
            parts.append(names[piece])
        elif piece:
            parts.append(f"STRFTIME('{piece.replace(chr(39), chr(39) * 2)}', {x})")
    return '(' + ' || '.join(parts) + ')'


def _unit(node):
    unit = node.args.get('unit') if not isinstance(node, exp.Extract) else node.this
    return unit.name.upper() if unit is not None else 'DAY'


def _is_date(node, date_columns):
    if isinstance(node, exp.Column):
        return node.name.lower() in date_columns
    if isinstance(node, exp.Cast):
        return node.to.is_type(exp.DataType.Type.DATE)
    return isinstance(node, (exp.CurrentDate, exp.Paren)) and (
        isinstance(node, exp.CurrentDate) or _is_date(node.this, date_columns)
    )


def _fix_dates(tree, dialect, date_columns):
    """sqlglot'un SQLite'a çeviremediği tarih fonksiyonları. En içtekinden başlanır; sonuç hazır SQLite metnidir."""
    simple = {exp.Year: 'YEAR', exp.Month: 'MONTH', exp.Day: 'DAY', exp.DayOfMonth: 'DAY', exp.Quarter: 'QUARTER',
              exp.DayOfWeek: 'DOW', exp.DayOfYear: 'DOY', exp.WeekOfYear: 'ISOWEEK', exp.Hour: 'HOUR',
              exp.Minute: 'MINUTE', exp.Second: 'SECOND'}  # fmt: skip
    kinds = (*simple, exp.Extract, exp.LastDay, exp.TimestampTrunc, exp.DateTrunc, exp.DateDiff, exp.TimestampDiff,
             exp.TimeToStr, exp.Sub, exp.Add, exp.Dayname, exp.Anonymous)  # fmt: skip
    for node in reversed(list(tree.find_all(*kinds))):
        text = None
        if isinstance(node, exp.Anonymous):
            # MySQL WEEKDAY (pazartesi = 0): sqlglot tanımaz
            if dialect != 'mysql' or node.name.upper() != 'WEEKDAY' or len(node.expressions) != 1:
                continue
            x = node.expressions[0].sql(dialect='sqlite')
            text = f"({_part('ISODOW', x, dialect)} - 1)"
            node.replace(exp.Var(this=text))
            continue
        x = node.expression if isinstance(node, exp.Extract) else node.this
        x = x.sql(dialect='sqlite')
        if type(node) in simple:
            text = _part(simple[type(node)], x, dialect)
        elif isinstance(node, exp.Extract):
            text = _part(_unit(node), x, dialect)
        elif isinstance(node, exp.Dayname):
            text = _date_names('%A', x)
        elif isinstance(node, exp.LastDay):
            text = f"DATE({x}, 'start of month', '+1 month', '-1 day')"
        elif isinstance(node, (exp.TimestampTrunc, exp.DateTrunc)):
            text = _date_trunc(_unit(node), x)
        elif isinstance(node, exp.TimestampDiff) or (isinstance(node, exp.DateDiff) and dialect == 'tsql'):
            text = _date_diff(_unit(node), node.expression.sql(dialect='sqlite'), x, dialect)
        elif isinstance(node, exp.TimeToStr):
            fmt = node.args.get('format')
            if isinstance(fmt, exp.Literal) and re.search('%[BbAa]', fmt.name):
                text = _date_names(fmt.name, node.this.this.sql(dialect='sqlite') if isinstance(node.this, exp.Cast) else x)
        elif dialect == 'postgres' and _is_date(node.left, date_columns):
            # PostgreSQL: tarih - tarih = gün sayısı, tarih ± n = n gün sonrası. SQLite'ta metinler sayı gibi toplanır.
            right = node.right.sql(dialect='sqlite')
            if isinstance(node, exp.Sub) and _is_date(node.right, date_columns):
                text = f'CAST(JULIANDAY({x}) - JULIANDAY({right}) AS INTEGER)'
            elif isinstance(node.right, exp.Literal) and not node.right.is_string:
                text = f"DATE({x}, '{'-' if isinstance(node, exp.Sub) else '+'}{right} days')"
        if text is None:
            continue
        if node is tree:
            return exp.Var(this=text)
        node.replace(exp.Var(this=text))
    return tree


def _fix_tree(tree, dialect):
    """sqlglot'un SQLite'a çevirmediği ama öğrencinin sık yazdığı yapıları düzeltir."""

    def fix(node):
        # N'metin' (Unicode metin) SQLite'ta yok; SQLite metinleri zaten UTF-8'dir
        if isinstance(node, exp.National):
            return exp.Literal.string(node.name)
        if isinstance(node, exp.ColumnDef):
            kind = node.args.get('kind')
            constraints = node.args.get('constraints') or []
            kinds = [c.args.get('kind') for c in constraints]
            serial = kind is not None and kind.this.name.upper() in SERIAL_TYPES if hasattr(kind, 'this') else False
            serial = serial or (kind is not None and str(kind.this) in ('Type.SERIAL', 'Type.BIGSERIAL', 'Type.SMALLSERIAL'))
            identity = any(isinstance(k, (exp.GeneratedAsIdentityColumnConstraint, exp.AutoIncrementColumnConstraint)) for k in kinds)
            primary = any(isinstance(k, exp.PrimaryKeyColumnConstraint) for k in kinds)
            if serial or identity:
                # Kendiliğinden artan sütun: SQLite'ta yalnızca INTEGER PRIMARY KEY böyle davranır
                node.set('kind', exp.DataType.build('INTEGER'))
                kept = [c for c in constraints if not isinstance(c.args.get('kind'), (exp.GeneratedAsIdentityColumnConstraint, exp.AutoIncrementColumnConstraint))]
                if primary:
                    kept = [c for c in kept if not isinstance(c.args.get('kind'), exp.PrimaryKeyColumnConstraint)]
                    kept.insert(0, exp.ColumnConstraint(kind=exp.PrimaryKeyColumnConstraint()))
                    kept.insert(1, exp.ColumnConstraint(kind=exp.AutoIncrementColumnConstraint()))
                node.set('constraints', kept)
        return node

    tree = tree.transform(fix)
    if dialect == 'tsql':
        # T-SQL: 'Ad: ' + ad → 'Ad: ' || ad (SQLite'ta + yalnızca sayı toplar). En içteki toplamadan başlanır ki
        # ad + ' (' + CAST(...) + ')' zincirinin tamamı birleştirmeye dönsün.
        for node in reversed(list(tree.find_all(exp.Add))):
            if _is_texty(node.left) or _is_texty(node.right):
                replacement = exp.DPipe(this=node.left.copy(), expression=node.right.copy(), safe=True)
                if node is tree:
                    tree = replacement
                else:
                    node.replace(replacement)
    # MySQL ENGINE=..., CHARSET=... gibi tablo seçeneklerinin SQLite'ta karşılığı yok: atlanır
    if isinstance(tree, exp.Create):
        properties = tree.args.get('properties')
        if properties:
            kept = [p for p in properties.expressions if isinstance(p, (exp.TemporaryProperty,))]
            tree.set('properties', exp.Properties(expressions=kept) if kept else None)
    return tree


def translate(text, dialect, date_columns=frozenset()):
    """Bir komutu SQLite'a çevirir. Döner: (sqlite_sql, uyarılar)."""
    if dialect == 'sqlite':
        return text, []
    WARNINGS.messages.clear()
    tree = sqlglot.parse_one(text, read=dialect)
    if isinstance(tree, exp.Command):
        # sqlglot tanımadığı komutu olduğu gibi bırakır; SQLite çoğu zaman okuyamaz
        return text, list(WARNINGS.messages)
    if isinstance(tree, exp.Select):
        # Takma adsız hesaplanan sütunun başlığı çevrilmiş SQLite metni değil, kullanıcının yazdığı ifade olsun
        for column in list(tree.expressions):
            if not isinstance(column, (exp.Alias, exp.Column, exp.Aliases)) and not column.is_star:
                title = column.sql(dialect=dialect)
                column.replace(exp.alias_(column.copy(), title[:MAX_CELL_WIDTH], quoted=True))
    tree = _fix_dates(_fix_tree(tree, dialect), dialect, date_columns)
    return tree.sql(dialect='sqlite'), list(WARNINGS.messages)


# ---------------------------------------------------------------------------------------------------------------
# SQLite'ta olmayan ama sık kullanılan fonksiyonlar
# ---------------------------------------------------------------------------------------------------------------


def _text(value):
    return None if value is None else str(value)


def register_functions(conn):
    def left(s, n):
        return None if s is None or n is None else _text(s)[: max(int(n), 0)]

    def right(s, n):
        return None if s is None or n is None else (_text(s)[-int(n) :] if int(n) > 0 else '')

    def pad(s, n, fill=' ', left_side=True):
        if s is None or n is None:
            return None
        s, n, fill = _text(s), int(n), _text(fill) or ' '
        if len(s) >= n:
            return s[:n]
        padding = (fill * n)[: n - len(s)]
        return padding + s if left_side else s + padding

    def concat_ws(sep, *values):
        return _text(sep).join(_text(v) for v in values if v is not None) if sep is not None else None

    def split_part(s, sep, n):
        if s is None or sep is None or n is None:
            return None
        parts, n = _text(s).split(_text(sep)) if sep else [_text(s)], int(n)
        index = n - 1 if n > 0 else len(parts) + n
        return parts[index] if 0 <= index < len(parts) else ''

    def substring_index(s, sep, n):
        if s is None or sep is None or n is None:
            return None
        parts, n = _text(s).split(_text(sep)) if sep else [], int(n)
        return _text(sep).join(parts[:n] if n > 0 else parts[n:] if n < 0 else [])

    now = lambda: datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')  # noqa: E731
    functions = {
        ('LEFT', 2): left,
        ('RIGHT', 2): right,
        ('LPAD', 2): lambda s, n: pad(s, n),
        ('LPAD', 3): lambda s, n, f: pad(s, n, f),
        ('RPAD', 2): lambda s, n: pad(s, n, ' ', False),
        ('RPAD', 3): lambda s, n, f: pad(s, n, f, False),
        ('REPEAT', 2): lambda s, n: None if s is None or n is None else _text(s) * max(int(n), 0),
        ('REPLICATE', 2): lambda s, n: None if s is None or n is None else _text(s) * max(int(n), 0),
        ('REVERSE', 1): lambda s: None if s is None else _text(s)[::-1],
        ('SPACE', 1): lambda n: None if n is None else ' ' * max(int(n), 0),
        ('NOW', 0): now,
        ('GETDATE', 0): now,
        ('SYSDATETIME', 0): now,
        ('CURDATE', 0): lambda: datetime.date.today().isoformat(),
        ('CONCAT', -1): lambda *v: ''.join(_text(x) for x in v if x is not None),
        ('CONCAT_WS', -1): concat_ws,
        ('SPLIT_PART', 3): split_part,
        ('SUBSTRING_INDEX', 3): substring_index,
        ('POWER', 2): lambda a, b: None if a is None or b is None else math.pow(a, b),
    }
    for (name, args), function in functions.items():
        conn.create_function(name, args, function, deterministic=name not in ('NOW', 'GETDATE', 'SYSDATETIME', 'CURDATE'))


# ---------------------------------------------------------------------------------------------------------------
# Yazdırma
# ---------------------------------------------------------------------------------------------------------------


def cell(value):
    if value is None:
        return 'NULL'
    if isinstance(value, bytes):
        return f'<{len(value)} bayt>'
    if isinstance(value, float):
        text = repr(value)
        return text[:-2] if text.endswith('.0') else text
    text = str(value).replace('\r', '').replace('\n', '↵').replace('\t', ' ')
    return text if len(text) <= MAX_CELL_WIDTH else text[: MAX_CELL_WIDTH - 1] + '…'


def print_table(columns, rows, total):
    cells = [[cell(v) for v in row] for row in rows]
    widths = [len(c) for c in columns]
    for row in cells:
        for i, value in enumerate(row):
            widths[i] = max(widths[i], len(value))
    numeric = [
        any(isinstance(r[i], (int, float)) for r in rows) and all(isinstance(r[i], (int, float)) or r[i] is None for r in rows)
        for i in range(len(columns))
    ]
    out(' ' + ' | '.join(c.ljust(widths[i]) for i, c in enumerate(columns)))
    out('-' + '-+-'.join('-' * w for w in widths) + '-')
    for raw, row in zip(rows, cells):
        parts = [v.rjust(widths[i]) if numeric[i] else v.ljust(widths[i]) for i, v in enumerate(row)]
        out(' ' + ' | '.join(parts))
    hidden = total - len(rows)
    note = f'({total} satır' + (f', ilk {len(rows)} tanesi gösterildi' if hidden > 0 else '') + ')'
    out(note)
    out()


def describe_change(sql, rowcount):
    words = sql.split(None, 3)
    verb = words[0].upper() if words else ''
    if verb == 'INSERT' or (verb == 'REPLACE'):
        return f'{rowcount} satır eklendi.'
    if verb == 'UPDATE':
        return f'{rowcount} satır güncellendi.'
    if verb == 'DELETE':
        return f'{rowcount} satır silindi.'
    tag = ' '.join(w.upper() for w in words[:2]) if verb in ('CREATE', 'DROP', 'ALTER') else verb
    return f'{tag}: tamam.'


# ---------------------------------------------------------------------------------------------------------------
# Listeleme komutları (SHOW TABLES, \dt, sp_help, .tables) ve information_schema
# ---------------------------------------------------------------------------------------------------------------


def user_tables(conn):
    return conn.execute(
        "SELECT name, type FROM main.sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' "
        'ORDER BY name'
    ).fetchall()


def table_columns(conn, table):
    rows = conn.execute('SELECT * FROM pragma_table_info(?)', (table,)).fetchall()
    return [(r[1], r[2] or '', 'NO' if r[3] or r[5] else 'YES', '' if r[4] is None else r[4], r[5]) for r in rows]


def date_columns(conn, dialect):
    """DATE türündeki sütunların adları: PostgreSQL'de tarih farkını sayı farkından ayırmak için."""
    if dialect != 'postgres':
        return frozenset()
    rows = conn.execute(
        "SELECT DISTINCT c.name FROM main.sqlite_master m, pragma_table_info(m.name) c "
        "WHERE m.type IN ('table', 'view') AND UPPER(c.type) = 'DATE'"
    )
    return frozenset(name.lower() for (name,) in rows)


def show_query(columns, rows):
    print_table(columns, rows, len(rows))


def run_meta(conn, text, dialect):
    """Lehçenin listeleme komutuysa çalıştırır ve True döner."""
    t = text.strip().rstrip(';').strip()
    upper = t.upper()
    m = None
    if re.fullmatch(r'SHOW\s+(FULL\s+)?TABLES', upper) or t in ('\\dt', '\\d', '.tables') or re.fullmatch(
        r'(EXEC(UTE)?\s+)?SP_TABLES', upper
    ):
        tables = user_tables(conn)
        show_query(['tablo', 'tür'], [(n, 'görünüm' if k == 'view' else 'tablo') for n, k in tables])
        return True
    m = (
        re.fullmatch(r'(?:DESCRIBE|DESC|SHOW\s+(?:FULL\s+)?COLUMNS\s+FROM)\s+(?:[`"\[]([^`"\]]+)[`"\]]|(\w+))', t, re.IGNORECASE)
        or re.fullmatch(r'\\d\+?\s+(?:"([^"]+)"|(\w+))', t)
        or re.fullmatch(r"(?:EXEC(?:UTE)?\s+)?SP_(?:HELP|COLUMNS)\s+(?:'?\[([^\]']+)\]'?|'([^']+)'|(\w+))", t, re.IGNORECASE)
    )
    if m:
        table = next(g for g in m.groups() if g)
        columns = table_columns(conn, table)
        if not columns:
            raise sqlite3.OperationalError(f'"{table}" adında tablo yok.')
        rows = [(name, kind, nullable, default, 'PK' if pk else '') for name, kind, nullable, default, pk in columns]
        show_query(['sütun', 'tür', 'boş olabilir', 'varsayılan', 'anahtar'], rows)
        return True
    m = re.fullmatch(r'(?:SHOW\s+CREATE\s+TABLE\s+(?:[`"]([^`"]+)[`"]|(\w+))|\.schema(?:\s+(?:"([^"]+)"|(\w+)))?)', t, re.IGNORECASE)
    if m:
        name = next((g for g in m.groups() if g), None)
        query = "SELECT name, sql FROM main.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"
        rows = conn.execute(query + (' AND name = ?' if name else '') + ' ORDER BY name', (name,) if name else ()).fetchall()
        for _, sql in rows:
            out(sql + ';')
        out()
        return True
    if t.startswith('\\') or t.startswith('.'):
        raise sqlite3.OperationalError(
            'Bu kabuk komutu desteklenmiyor. Kullanılabilenler: \\dt, \\d tablo (PostgreSQL), .tables, .schema (SQLite).'
        )
    return False


def refresh_information_schema(conn, dialect):
    """information_schema.tables / columns sorguları için güncel tablo listesini bellekteki şemaya yazar."""
    schema = DEFAULT_SCHEMA[dialect]
    names = [r[0] for r in conn.execute('PRAGMA database_list').fetchall()]
    if 'information_schema' not in names:
        conn.execute("ATTACH DATABASE ':memory:' AS information_schema")
        conn.execute(
            'CREATE TABLE information_schema.tables (table_catalog TEXT, table_schema TEXT, table_name TEXT, '
            'table_type TEXT)'
        )
        conn.execute(
            'CREATE TABLE information_schema.columns (table_catalog TEXT, table_schema TEXT, table_name TEXT, '
            'column_name TEXT, ordinal_position INTEGER, column_default TEXT, is_nullable TEXT, data_type TEXT)'
        )
    conn.execute('DELETE FROM information_schema.tables')
    conn.execute('DELETE FROM information_schema.columns')
    for name, kind in user_tables(conn):
        conn.execute(
            'INSERT INTO information_schema.tables VALUES (?, ?, ?, ?)',
            ('main', schema, name, 'VIEW' if kind == 'view' else 'BASE TABLE'),
        )
        for position, (column, data_type, nullable, default, _) in enumerate(table_columns(conn, name), start=1):
            conn.execute(
                'INSERT INTO information_schema.columns VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                ('main', schema, name, column, position, default, nullable, data_type.lower()),
            )


# ---------------------------------------------------------------------------------------------------------------
# Çalıştırma
# ---------------------------------------------------------------------------------------------------------------


ERROR_PATTERNS = [
    (r'no such table: (.+)', r'"\1" adında tablo yok.'),
    (r'no such column: (.+)', r'"\1" adında sütun yok.'),
    (r'no such function: (.+)', r'"\1" fonksiyonu SQLite üzerinde yok.'),
    (r'table (.+) already exists', r'"\1" tablosu zaten var.'),
    (r'index (.+) already exists', r'"\1" indeksi zaten var.'),
    (r'UNIQUE constraint failed: (.+)', r'Benzersizlik kısıtı ihlal edildi (\1): bu değer zaten var.'),
    (r'NOT NULL constraint failed: (.+)', r'\1 boş (NULL) olamaz.'),
    (r'CHECK constraint failed: (.+)', r'CHECK kısıtı ihlal edildi: \1'),
    (r'FOREIGN KEY constraint failed', 'Yabancı anahtar kısıtı ihlal edildi: bağlı kayıt yok veya kayda bağlı satırlar var.'),
    (r'near "(.+)": syntax error', r'"\1" yakınında sözdizimi hatası.'),
    (r'incomplete input', 'Komut yarım kalmış (eksik parantez veya tırnak olabilir).'),
    (r'(\d+) values for (\d+) columns', r'\2 sütun için \1 değer verildi.'),
    (r'table (.+) has (\d+) columns but (\d+) values were supplied', r'"\1" tablosunda \2 sütun var ama \3 değer verildi.'),
    (r'ambiguous column name: (.+)', r'"\1" sütunu birden çok tabloda var; tablo adıyla belirtin (tablo.sütun).'),
    (r'not authorized', 'Bu komuta izin verilmiyor (başka veritabanı dosyası açmak ve sınırları değiştirmek kapalı).'),
    (r'database or disk is full', f'Veritabanı {MAX_DATABASE_BYTES // (1024 * 1024)} MB sınırını aştı.'),
    (r'cannot start a transaction within a transaction', 'Zaten açık bir işlem (transaction) var.'),
    (r'cannot commit - no transaction is active', 'Açık bir işlem (transaction) yok.'),
]


def turkish_error(message):
    for pattern, replacement in ERROR_PATTERNS:
        if re.fullmatch(pattern, message):
            return re.sub(pattern, replacement, message)
    return message


def procedural_message(dialect):
    return (
        'Bu komut çalıştırılamıyor: sorgular SQLite üzerinde çalışır; değişken (DECLARE, SET @), PRINT, IF/WHILE, '
        'saklı yordam ve fonksiyon tanımlama, USE ve CREATE DATABASE desteklenmez. Her çalışma ortamının tek bir '
        'veritabanı vardır.'
    )


def execute(conn, statements, dialect):
    for kind, text, line in statements:
        sqlite_sql = text
        warnings = []
        try:
            if run_meta(conn, text, dialect) or kind == 'meta':
                continue
            if PROCEDURAL.match(text):
                err(f'Hata (satır {line}): {procedural_message(dialect)}')
                return False
            sqlite_sql, warnings = translate(text, dialect, date_columns(conn, dialect))
            if re.search(r'\binformation_schema\b', sqlite_sql, re.IGNORECASE):
                refresh_information_schema(conn, dialect)
            cursor = conn.execute(sqlite_sql)
            if cursor.description:
                columns = [d[0] for d in cursor.description]
                rows = cursor.fetchmany(MAX_ROWS_SHOWN)
                total = len(rows) + sum(1 for _ in cursor)
                print_table(columns, rows, total)
            else:
                out(describe_change(sqlite_sql, cursor.rowcount))
        except sqlglot.errors.ParseError as e:
            detail = e.errors[0] if getattr(e, 'errors', None) else {}
            where = f'satır {line + (detail.get("line", 1) - 1)}' if detail else f'satır {line}'
            message = detail.get('description') or str(e).split('\n')[0]
            err(f'Sözdizimi hatası ({where}): {message} ({DIALECT_NAMES[dialect]} olarak okunamadı)')
            return False
        except sqlite3.Error as e:
            message = turkish_error(str(e))
            err(f'Hata (satır {line}): {message}')
            if sqlite_sql.strip() != text.strip():
                err('  SQLite\'a çevrilen komut: ' + sqlite_sql)
            for w in warnings[:3]:
                err('  Not: ' + w.split('\n')[0])
            return False
    return True



def main():
    if len(sys.argv) != 4 or sys.argv[1] not in DIALECT_NAMES:
        err('Kullanım: run.py <postgres|mysql|tsql|sqlite> <veritabanı> <sql dosyası>')
        return 2
    dialect, db_path, sql_path = sys.argv[1:]
    try:
        with open(sql_path, encoding='utf-8') as f:
            sql = f.read().lstrip('\ufeff')
    except OSError as e:
        err(f'SQL dosyası okunamadı: {e}')
        return 2

    try:
        statements = split_statements(sql, dialect)
    except sqlglot.errors.TokenError as e:
        err(f'Sözdizimi hatası: {str(e).splitlines()[0]} (kapanmamış tırnak veya yorum olabilir)')
        return 1
    if not statements:
        out('Çalıştırılacak SQL komutu yok.')
        return 0

    conn = sqlite3.connect(db_path, isolation_level=None)
    try:
        conn.execute('PRAGMA foreign_keys = ON')
        conn.execute('PRAGMA trusted_schema = OFF')
        conn.execute('PRAGMA journal_mode = DELETE')
        page_size = conn.execute('PRAGMA page_size').fetchone()[0]
        conn.execute(f'PRAGMA max_page_count = {MAX_DATABASE_BYTES // page_size}')
        conn.set_authorizer(authorizer)
        register_functions(conn)
        ok = execute(conn, statements, dialect)
        if conn.in_transaction:
            conn.rollback()
            err('Not: Kapatılmamış işlem (BEGIN ... COMMIT) geri alındı.')
        return 0 if ok else 1
    finally:
        conn.close()


if __name__ == '__main__':
    sys.exit(main())
