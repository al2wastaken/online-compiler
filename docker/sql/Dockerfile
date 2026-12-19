# Online Compiler - SQL çalışma ortamı (PostgreSQL / MySQL / SQL Server / SQLite lehçeleri)
# Build:  docker build -t onlinecompiler-sql docker/sql
#
# Motor SQLite'tır (Python'un sqlite3 modülü). Diğer lehçelerde yazılan komutlar sqlglot ile SQLite'a çevrilir
# (run.py). Python imajıyla aynı taban kullanılır; katmanlar paylaşılır.
FROM python:3.12-slim

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# sqlglot saf Python'dur (bağımlılığı yok); sürüm sabit tutulur
RUN pip install --only-binary=:all: sqlglot==30.41.0 \
 && python -c "import sqlglot; sqlglot.transpile('SELECT TOP 1 1', read='tsql', write='sqlite')"

COPY run.py /opt/oc-sql/run.py
RUN python -m compileall -q /opt/oc-sql && chmod -R a+rX /opt/oc-sql

RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONIOENCODING=utf-8 \
    HOME=/tmp

USER runner
WORKDIR /tmp

CMD ["python", "/opt/oc-sql/run.py", "sqlite", "/tmp/oc.db", "/code/main.sql"]
