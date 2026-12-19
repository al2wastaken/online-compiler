"""Northwind örnek veritabanını (static/samples/northwind.db) Microsoft'un özgün SQL Server betiğinden üretir.

Kaynak (MIT): https://github.com/microsoft/sql-server-samples  samples/databases/northwind-pubs/instnwnd.sql
Kullanım:     python -I apps/web/scripts/build-northwind.py <instnwnd.sql> apps/web/static/samples/northwind.db

Özgün veriden farkları: resim sütunları (Categories.Picture, Employees.Photo / PhotoPath) alınmaz, tarihler
YYYY-AA-GG yazılır, para sonuçları iki basamağa yuvarlanır. Saklı yordamlar SQLite'ta olmadığından yoktur.
"""

import os
import re
import sqlite3
import sys

MAX_DATABASE_BYTES = 2 * 1024 * 1024  # packages/shared MAX_DATABASE_BYTES

TABLES = """
CREATE TABLE Categories (
  CategoryID INTEGER PRIMARY KEY AUTOINCREMENT,
  CategoryName NVARCHAR(15) NOT NULL,
  Description NTEXT
);
CREATE TABLE Suppliers (
  SupplierID INTEGER PRIMARY KEY AUTOINCREMENT,
  CompanyName NVARCHAR(40) NOT NULL,
  ContactName NVARCHAR(30),
  ContactTitle NVARCHAR(30),
  Address NVARCHAR(60),
  City NVARCHAR(15),
  Region NVARCHAR(15),
  PostalCode NVARCHAR(10),
  Country NVARCHAR(15),
  Phone NVARCHAR(24),
  Fax NVARCHAR(24),
  HomePage NTEXT
);
CREATE TABLE Products (
  ProductID INTEGER PRIMARY KEY AUTOINCREMENT,
  ProductName NVARCHAR(40) NOT NULL,
  SupplierID INTEGER REFERENCES Suppliers (SupplierID),
  CategoryID INTEGER REFERENCES Categories (CategoryID),
  QuantityPerUnit NVARCHAR(20),
  UnitPrice DECIMAL(10,2) DEFAULT 0 CHECK (UnitPrice >= 0),
  UnitsInStock SMALLINT DEFAULT 0 CHECK (UnitsInStock >= 0),
  UnitsOnOrder SMALLINT DEFAULT 0 CHECK (UnitsOnOrder >= 0),
  ReorderLevel SMALLINT DEFAULT 0 CHECK (ReorderLevel >= 0),
  Discontinued BIT NOT NULL DEFAULT 0
);
CREATE TABLE Customers (
  CustomerID NCHAR(5) NOT NULL PRIMARY KEY,
  CompanyName NVARCHAR(40) NOT NULL,
  ContactName NVARCHAR(30),
  ContactTitle NVARCHAR(30),
  Address NVARCHAR(60),
  City NVARCHAR(15),
  Region NVARCHAR(15),
  PostalCode NVARCHAR(10),
  Country NVARCHAR(15),
  Phone NVARCHAR(24),
  Fax NVARCHAR(24)
);
CREATE TABLE Employees (
  EmployeeID INTEGER PRIMARY KEY AUTOINCREMENT,
  LastName NVARCHAR(20) NOT NULL,
  FirstName NVARCHAR(10) NOT NULL,
  Title NVARCHAR(30),
  TitleOfCourtesy NVARCHAR(25),
  BirthDate DATE,
  HireDate DATE,
  Address NVARCHAR(60),
  City NVARCHAR(15),
  Region NVARCHAR(15),
  PostalCode NVARCHAR(10),
  Country NVARCHAR(15),
  HomePhone NVARCHAR(24),
  Extension NVARCHAR(4),
  Notes NTEXT,
  ReportsTo INTEGER REFERENCES Employees (EmployeeID)
);
CREATE TABLE Shippers (
  ShipperID INTEGER PRIMARY KEY AUTOINCREMENT,
  CompanyName NVARCHAR(40) NOT NULL,
  Phone NVARCHAR(24)
);
CREATE TABLE Orders (
  OrderID INTEGER PRIMARY KEY AUTOINCREMENT,
  CustomerID NCHAR(5) REFERENCES Customers (CustomerID),
  EmployeeID INTEGER REFERENCES Employees (EmployeeID),
  OrderDate DATE,
  RequiredDate DATE,
  ShippedDate DATE,
  ShipVia INTEGER REFERENCES Shippers (ShipperID),
  Freight DECIMAL(10,2) DEFAULT 0,
  ShipName NVARCHAR(40),
  ShipAddress NVARCHAR(60),
  ShipCity NVARCHAR(15),
  ShipRegion NVARCHAR(15),
  ShipPostalCode NVARCHAR(10),
  ShipCountry NVARCHAR(15)
);
CREATE TABLE "Order Details" (
  OrderID INTEGER NOT NULL REFERENCES Orders (OrderID),
  ProductID INTEGER NOT NULL REFERENCES Products (ProductID),
  UnitPrice DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (UnitPrice >= 0),
  Quantity SMALLINT NOT NULL DEFAULT 1 CHECK (Quantity > 0),
  Discount REAL NOT NULL DEFAULT 0 CHECK (Discount >= 0 AND Discount <= 1),
  PRIMARY KEY (OrderID, ProductID)
);
CREATE TABLE Region (
  RegionID INTEGER NOT NULL PRIMARY KEY,
  RegionDescription NCHAR(50) NOT NULL
);
CREATE TABLE Territories (
  TerritoryID NVARCHAR(20) NOT NULL PRIMARY KEY,
  TerritoryDescription NCHAR(50) NOT NULL,
  RegionID INTEGER NOT NULL REFERENCES Region (RegionID)
);
CREATE TABLE EmployeeTerritories (
  EmployeeID INTEGER NOT NULL REFERENCES Employees (EmployeeID),
  TerritoryID NVARCHAR(20) NOT NULL REFERENCES Territories (TerritoryID),
  PRIMARY KEY (EmployeeID, TerritoryID)
);
CREATE TABLE CustomerDemographics (
  CustomerTypeID NCHAR(10) NOT NULL PRIMARY KEY,
  CustomerDesc NTEXT
);
CREATE TABLE CustomerCustomerDemo (
  CustomerID NCHAR(5) NOT NULL REFERENCES Customers (CustomerID),
  CustomerTypeID NCHAR(10) NOT NULL REFERENCES CustomerDemographics (CustomerTypeID),
  PRIMARY KEY (CustomerID, CustomerTypeID)
);
CREATE INDEX OrdersCustomerID ON Orders (CustomerID);
CREATE INDEX OrdersOrderDate ON Orders (OrderDate);
CREATE INDEX OrderDetailsProductID ON "Order Details" (ProductID);
CREATE INDEX ProductsCategoryID ON Products (CategoryID);
"""

# Kurulumdan sonra beklenen satır sayıları (özgün Northwind)
EXPECTED = {
    'Categories': 8, 'Suppliers': 29, 'Products': 77, 'Customers': 91, 'Employees': 9, 'Shippers': 3, 'Orders': 830,
    'Order Details': 2155, 'Region': 4, 'Territories': 53, 'EmployeeTerritories': 49, 'CustomerDemographics': 0,
    'CustomerCustomerDemo': 0,
}
DROPPED = {'Categories': ['Picture'], 'Employees': ['Photo', 'PhotoPath']}
DATES = {'Employees': ['BirthDate', 'HireDate'], 'Orders': ['OrderDate', 'RequiredDate', 'ShippedDate']}

INSERT = re.compile(r'\s*INSERT\s+(?:INTO\s+)?("[^"]+"|\w+)\s*(\([^)]*\))?\s*VALUES\s*\(', re.IGNORECASE)


def read_values(text, pos):
    """VALUES parantezinin içini okur: pos ilk değerdedir. Döner: Python değerleri."""
    token = re.compile(r"\s*(?:N?'((?:[^']|'')*)'|(NULL)|(0x[0-9A-F]*)|(-?[\d.]+(?:E[-+]?\d+)?))\s*([,)])", re.IGNORECASE)
    values = []
    while True:
        m = token.match(text, pos)
        if not m:
            raise ValueError('Okunamayan değer: ' + text[pos : pos + 80])
        if m.group(1) is not None:
            values.append(m.group(1).replace("''", "'").replace('\r\n', '\n').strip())
        elif m.group(2) or m.group(3):
            values.append(None)
        else:
            number = float(m.group(4))
            values.append(int(number) if number.is_integer() else number)
        pos = m.end()
        if m.group(5) == ')':
            return values


def iso_date(value):
    if value is None:
        return None
    month, day, year = re.fullmatch(r'(\d+)/(\d+)/(\d{4})', value).groups()
    return f'{year}-{int(month):02}-{int(day):02}'


def views(text):
    """Özgün görünümleri SQLite'a uyarlar."""
    for m in re.finditer(r'^create view .*?(?=^GO)', text, re.IGNORECASE | re.DOTALL | re.MULTILINE):
        sql = re.sub(r'(?m)^--.*$', '', m.group(0))
        sql = re.sub(r"'(\d{4})(\d\d)(\d\d)'", r"'\1-\2-\3'", sql)
        # CONVERT(money, (x / 100)) * 100 = x'in iki basamağa yuvarlanmışı
        line_total = '"Order Details".UnitPrice*Quantity*(1-Discount)'
        money = f'CONVERT(money,({line_total}/100))*100'
        sql = sql.replace(f'Sum({money})', f'ROUND(SUM(ROUND({line_total}, 2)), 2)')
        sql = sql.replace(f'({money})', f'ROUND({line_total}, 2)')
        # Ondalık toplamlarda 0.1 + 0.2 türü artıklar görünmesin
        sql = re.sub(r'Sum\(("[^"]+"\.\w+)\)', r'ROUND(SUM(\1), 2)', sql)
        sql = sql.replace("FirstName + ' ' + LastName", "FirstName || ' ' || LastName")
        yield sql.strip()


def main(source, target):
    with open(source, encoding='utf-8-sig') as f:
        text = f.read()
    if os.path.exists(target):
        os.remove(target)
    conn = sqlite3.connect(target)
    conn.executescript(TABLES)
    names = {name.lower(): name for name in EXPECTED}
    for line in re.finditer(r'(?im)^\s*INSERT\s', text):
        m = INSERT.match(text, line.start())
        if not m:
            continue  # "insert ..." sözcüğüyle başlayan başka satır
        table = names[m.group(1).strip('"').lower()]
        values = read_values(text, m.end())
        if m.group(2):
            columns = re.findall(r'"([^"]+)"', m.group(2))
        else:
            columns = [r[1] for r in conn.execute('SELECT * FROM pragma_table_info(?)', (table,))]
        if len(columns) != len(values):
            raise ValueError(f'{table}: {len(columns)} sütun, {len(values)} değer')
        row = {c: v for c, v in zip(columns, values) if c not in DROPPED.get(table, [])}
        for column in DATES.get(table, []):
            row[column] = iso_date(row[column])
        names_sql = ', '.join(f'"{c}"' for c in row)
        conn.execute(f'INSERT INTO "{table}" ({names_sql}) VALUES ({", ".join("?" * len(row))})', list(row.values()))
    view_names = []
    for sql in views(text):
        conn.execute(sql)
        view_names.append(re.match(r'create view ("[^"]+"|\w+)', sql, re.IGNORECASE).group(1))
    conn.commit()
    for table, count in EXPECTED.items():
        found = conn.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
        if found != count:
            raise ValueError(f'{table}: {count} satır bekleniyordu, {found} bulundu')
    for view in view_names:
        print(view, len(conn.execute(f'SELECT * FROM {view}').fetchall()))
    problems = conn.execute('PRAGMA foreign_key_check').fetchall()
    if problems:
        raise ValueError(f'Yabancı anahtar sorunu: {problems[:3]}')
    conn.execute('VACUUM')
    conn.close()
    size = os.path.getsize(target)
    if size > MAX_DATABASE_BYTES:
        raise ValueError(f'Veritabanı sınırdan büyük: {size}')
    print(f'{target}: {size} bayt')


if __name__ == '__main__':
    main(*sys.argv[1:])
