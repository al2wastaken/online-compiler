# Online Compiler - Java çalışma ortamı
# Build:  docker build -t onlinecompiler-java docker/java
FROM eclipse-temurin:25-jdk

# Root olmayan kullanıcı (tüm dil imajlarında UID 10001)
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV LANG=C.UTF-8 \
    HOME=/tmp

USER runner
WORKDIR /tmp

# Kullanıcının sınıfı "Main" adında olmalı (dosya: Main.java).
# Derleme:     javac -encoding UTF-8 -d /build /code/Main.java
# Çalıştırma:  java -Xmx160m -XX:+UseSerialGC -cp /build Main
#   -Xmx160m        : 256 MB konteyner sınırına çarpmadan Java'nın kendi OutOfMemoryError'ını vermesi için
#   -XX:+UseSerialGC: tek GC iş parçacığı (--pids-limit 64 ve 0.5 CPU için uygun)
#   -XX:-UsePerfData: /tmp'ye performans dosyası yazma
CMD ["java", "-version"]
