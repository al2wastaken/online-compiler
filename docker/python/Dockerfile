# Online Compiler - Python çalışma ortamı
# Build:  docker build -t onlinecompiler-python docker/python
FROM python:3.12-slim

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Kütüphaneleri yalnızca hazır wheel'lerden kur (gcc vb. derleyici gerekmez, imaj şişmez).
# pip kurulum sırasında .pyc dosyalarını da üretir; konteyner salt okunur olduğu için önemli.
COPY requirements.txt /opt/requirements.txt
RUN pip install --only-binary=:all: -r /opt/requirements.txt

# Matplotlib font önbelleğini build sırasında hazırla.
# Çalışma anında kök dosya sistemi salt okunur olacağı için önbellek /opt/mplcache'te durur,
# runner.py bunu her çalıştırmada yazılabilir /tmp/matplotlib klasörüne kopyalar (çok hızlı).
RUN mkdir -p /opt/mplcache \
 && MPLCONFIGDIR=/opt/mplcache MPLBACKEND=Agg python -c "import matplotlib.pyplot as plt; plt.plot([1, 2]); plt.savefig('/tmp/warmup.png')" \
 && rm -f /tmp/warmup.png \
 && python -c "import numpy, scipy, pandas, seaborn, sklearn, sympy, statsmodels.api, PIL, openpyxl, networkx, rich, bs4" \
 && chmod -R a+rX /opt/mplcache

# Sarmalayıcı betikler
COPY runner.py oc_backend.py /opt/runner/
RUN chmod -R a+rX /opt/runner

# Root olmayan kullanıcı. UID 10001 tüm dil imajlarında aynıdır; web uygulaması
# konteyneri "--user 10001:10001" ile başlatır.
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV MPLBACKEND=Agg \
    MPLCONFIGDIR=/tmp/matplotlib \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONIOENCODING=utf-8 \
    HOME=/tmp

USER runner
WORKDIR /tmp

# Varsayılan komut (web uygulaması komutu Languages tablosundan verir)
CMD ["python", "/opt/runner/runner.py", "/code/main.py"]
