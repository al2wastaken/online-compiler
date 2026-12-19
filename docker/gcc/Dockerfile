# Online Compiler - C ve C++ çalışma ortamı (gcc / g++)
# Build:  docker build -t onlinecompiler-gcc docker/gcc
# Resmî "gcc" imajı ~1.4 GB olduğu için resmî debian-slim + paket yöneticisinden gcc kullanılır.
# Hazır C++ kütüphaneleri (Debian paketleri): nlohmann/json (yalnızca başlık), {fmt} (C++ derlemesi -lfmt ile bağlar).
FROM debian:trixie-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends gcc g++ libc6-dev nlohmann-json3-dev libfmt-dev \
 && rm -rf /var/lib/apt/lists/*

# Root olmayan kullanıcı (tüm dil imajlarında UID 10001)
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV LANG=C.UTF-8 \
    HOME=/tmp \
    TMPDIR=/tmp

USER runner
WORKDIR /tmp

# Derleme:     gcc -O2 -std=c17 -Wall -o /build/main /code/main.c -lm
#              g++ -O2 -std=c++20 -Wall -o /build/main /code/main.cpp -lfmt
# Çalıştırma:  /build/main
CMD ["gcc", "--version"]
