# Online Compiler - JavaScript (Node.js) çalışma ortamı
# Build:  docker build -t onlinecompiler-node docker/node
FROM node:24-slim

# Root olmayan kullanıcı (tüm dil imajlarında UID 10001; imajdaki "node" kullanıcısı 1000'dir)
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV LANG=C.UTF-8 \
    HOME=/tmp \
    NODE_ENV=production

USER runner
WORKDIR /tmp

# Çalıştırma:  node --max-old-space-size=160 /code/main.js
#   --max-old-space-size: 256 MB sınırına çarpmadan Node'un kendi "heap out of memory" hatasını vermesi için
CMD ["node", "--version"]
