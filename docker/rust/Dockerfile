# Online Compiler - Rust çalışma ortamı (rustc)
# Build:  docker build -t onlinecompiler-rust docker/rust
# Resmî "rust" imajının slim sürümü: rustc + cargo + bağlayıcı (gcc). Ağ olmadığı için crates.io paketleri
# kullanılamaz; yalnızca standart kütüphane vardır (cargo kullanılmaz, rustc doğrudan çağrılır).
FROM rust:1-slim

# Root olmayan kullanıcı (tüm dil imajlarında UID 10001)
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV LANG=C.UTF-8 \
    HOME=/tmp \
    TMPDIR=/tmp \
    PATH=/usr/local/cargo/bin:$PATH

# Standart kütüphaneyi bir kez derleyip önbelleği ısıtmaya gerek yok: std önceden derlenmiş gelir.
USER runner
WORKDIR /tmp

# Derleme:     rustc --edition 2024 -O -o /build/main /code/main.rs   (diğer .rs dosyaları "mod ad;" ile gelir)
# Çalıştırma:  /build/main
CMD ["rustc", "--version"]
