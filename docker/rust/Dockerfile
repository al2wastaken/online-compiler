# Online Compiler - Rust çalışma ortamı (rustc)
# Build:  docker build -t onlinecompiler-rust docker/rust
# Resmî "rust" imajının slim sürümü: rustc + cargo + bağlayıcı (gcc). Konteynerde ağ olmadığı ve cargo
# kullanılmadığı için (rustc doğrudan çağrılır) hazır crate'ler imaj derlenirken önceden derlenir:
#   rand, serde (+derive), serde_json, regex, itertools  (sürümler: libs/Cargo.toml + Cargo.lock)
# rlib'ler /opt/rust/deps'te durur; derleme komutu "@/opt/rust/extern.args" ile hepsini --extern olarak verir.
# Önceden derlenmiş rlib'ler yalnızca aynı rustc sürümüyle kullanılabilir: iki aşama da aynı taban imajdır.
FROM rust:1-slim AS crates
WORKDIR /libs
COPY libs/ ./
RUN cargo build --release --locked \
 && mkdir -p /opt/rust/deps \
 && find target/release \( -name '*.rlib' -o -name '*.so' \) ! -name 'liboc_libs*' -exec cp {} /opt/rust/deps/ \; \
 && { echo "-L"; echo "dependency=/opt/rust/deps"; \
      for c in rand serde serde_json regex itertools; do \
        f=$(ls /opt/rust/deps/lib$c-*.rlib); [ "$(echo "$f" | wc -l)" = 1 ] || exit 1; \
        echo "--extern"; echo "$c=$f"; \
      done; } > /opt/rust/extern.args \
 && cat /opt/rust/extern.args

FROM rust:1-slim
COPY --from=crates /opt/rust /opt/rust
RUN chmod -R a+rX /opt/rust

# Root olmayan kullanıcı (tüm dil imajlarında UID 10001)
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV LANG=C.UTF-8 \
    HOME=/tmp \
    TMPDIR=/tmp \
    PATH=/usr/local/cargo/bin:$PATH

USER runner
WORKDIR /tmp

# Derleme:     rustc --edition 2024 -O @/opt/rust/extern.args -o /build/main /code/main.rs   (diğer .rs dosyaları "mod ad;" ile gelir)
# Çalıştırma:  /build/main
CMD ["rustc", "--version"]
