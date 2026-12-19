# Online Compiler - JavaScript (Node.js) çalışma ortamı
# Build:  docker build -t onlinecompiler-node docker/node
FROM node:24-slim

# Hazır npm paketleri kök dizindeki /node_modules'a kurulur: Node, /code/main.js'ten yukarı doğru arayarak
# hem require('lodash') hem de import ile bulur (NODE_PATH gerekmez). Sürümler sabittir; kurulum betikleri çalışmaz.
#   lodash, dayjs, mathjs
# (prompt-sync / readline-sync kurulmaz: /dev/tty ister, konteynerde TTY yoktur; girdi için readline veya
#  fs.readFileSync(0) kullanılır.)
# (npm kök dizinde kurulum yapamadığı için geçici bir klasörde kurulup taşınır.)
WORKDIR /opt/npm-libs
RUN npm install --no-audit --no-fund --ignore-scripts --omit=dev \
      lodash@4.18.1 dayjs@1.11.23 mathjs@15.3.0 \
 && mv node_modules /node_modules \
 && cd / && rm -rf /opt/npm-libs /root/.npm \
 && chmod -R a+rX /node_modules \
 && node -e "require('lodash'); require('dayjs'); require('mathjs')"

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
