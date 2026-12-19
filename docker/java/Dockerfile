# Online Compiler - Java çalışma ortamı
# Build:  docker build -t onlinecompiler-java docker/java
FROM eclipse-temurin:25-jdk

# Hazır kütüphaneler (konteynerde ağ yok; Maven/Gradle kullanılmaz). Jar'lar Maven Central'dan sabit sürümle
# indirilir, SHA-256 ile doğrulanır. Derleme ve çalıştırma classpath'i: /build:/opt/java/lib/*
#   Gson, Jackson (databind/core/annotations), Apache Commons Lang3 / Math3 / IO, Guava, JUnit 6 (konsol başlatıcı)
ADD --checksum=sha256:96d3dd843dc2911de01cdabcd50064cb9e860353102a0a78c96fd833d396fc7d https://repo1.maven.org/maven2/com/google/code/gson/gson/2.15.0/gson-2.15.0.jar /opt/java/lib/
ADD --checksum=sha256:cf26cec378c03dd1608031508327240b1c639d12d0a9d1570120ce4c5e3cfb14 https://repo1.maven.org/maven2/com/fasterxml/jackson/core/jackson-databind/2.23.1/jackson-databind-2.23.1.jar /opt/java/lib/
ADD --checksum=sha256:1c12e69c46a89eef0d503b7e34bf9c9571e7e1d1b01e700b64bfea6f09c9b0c2 https://repo1.maven.org/maven2/com/fasterxml/jackson/core/jackson-core/2.23.1/jackson-core-2.23.1.jar /opt/java/lib/
ADD --checksum=sha256:e5b60c3088e0887b290ff9226394354589a1dad583743944b7f5538661056b4c https://repo1.maven.org/maven2/com/fasterxml/jackson/core/jackson-annotations/2.23/jackson-annotations-2.23.jar /opt/java/lib/
ADD --checksum=sha256:2ea88052c8662bf51874f4159467ba24b040b22dfd54d2596e11936896c76192 https://repo1.maven.org/maven2/org/apache/commons/commons-lang3/3.22.0/commons-lang3-3.22.0.jar /opt/java/lib/
ADD --checksum=sha256:1e56d7b058d28b65abd256b8458e3885b674c1d588fa43cd7d1cbb9c7ef2b308 https://repo1.maven.org/maven2/org/apache/commons/commons-math3/3.6.1/commons-math3-3.6.1.jar /opt/java/lib/
ADD --checksum=sha256:2b9a7b1f726fb86216dbd2c8321eabe0221dbd5b1be81c18e1cb53811b104758 https://repo1.maven.org/maven2/commons-io/commons-io/2.22.0/commons-io-2.22.0.jar /opt/java/lib/
ADD --checksum=sha256:97b79ec3f2c0a6313a0c2df51ce1abdf8907e6531803467b81efcaaf99b35161 https://repo1.maven.org/maven2/com/google/guava/guava/33.8.0-jre/guava-33.8.0-jre.jar /opt/java/lib/
ADD --checksum=sha256:cbfc3906b19b8f55dd7cfd6dfe0aa4532e834250d7f080bd8d211a3e246b59cb https://repo1.maven.org/maven2/com/google/guava/failureaccess/1.0.3/failureaccess-1.0.3.jar /opt/java/lib/
ADD --checksum=sha256:e62b96ac475dbcde8599ea905d088f65d90778f86e259b856a49fa5c4ea256ec https://repo1.maven.org/maven2/org/junit/platform/junit-platform-console-standalone/6.1.3/junit-platform-console-standalone-6.1.3.jar /opt/java/lib/
RUN chmod 755 /opt/java/lib && chmod 644 /opt/java/lib/*.jar

# Root olmayan kullanıcı (tüm dil imajlarında UID 10001)
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

ENV LANG=C.UTF-8 \
    HOME=/tmp

USER runner
WORKDIR /tmp

# Kullanıcının sınıfı "Main" adında olmalı (dosya: Main.java).
# Derleme:     javac -encoding UTF-8 -cp '/opt/java/lib/*' -d /build /code/Main.java
# Çalıştırma:  java -Xmx160m -XX:+UseSerialGC -cp '/build:/opt/java/lib/*' Main
#   -Xmx160m        : 256 MB konteyner sınırına çarpmadan Java'nın kendi OutOfMemoryError'ını vermesi için
#   -XX:+UseSerialGC: tek GC iş parçacığı (--pids-limit 64 ve 0.5 CPU için uygun)
#   -XX:-UsePerfData: /tmp'ye performans dosyası yazma
CMD ["java", "-version"]
