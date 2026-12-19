# Online Compiler - C# (.NET 10) çalışma ortamı
# Build:  docker build -t onlinecompiler-csharp docker/csharp
#
# "dotnet build" proje dosyası ve NuGet geri yüklemesi ister, ağsız konteynerde yavaş ve sorunludur.
# Bunun yerine SDK içindeki C# derleyicisi (csc.dll) doğrudan çağrılır; bkz. compile.sh
#
# DOTNET_EnableWriteXorExecute=0: .NET'in W^X özelliği bellekte büyük bir eşlenmiş dosya (memfd) açar;
# konteynerdeki "--ulimit fsize" (dosya boyutu sınırı) buna takılır ve hem csc hem kullanıcı programı
# "Out of memory" ile çöker. Kod zaten yalıtılmış konteynerde çalıştığı için bu özellik kapatılır.
# Hazır kütüphaneler: NuGet paketleri sabit sürümle indirilir, SHA-256 ile doğrulanır ve yalnızca net6.0 dll'leri
# alınır (NuGet geri yüklemesi yok). compile.sh bunları -r: ile referans verir ve /build'e bağlar.
#   Newtonsoft.Json 13.0.4, MathNet.Numerics 5.0.0
FROM busybox:1.37 AS nuget
ADD --checksum=sha256:f09081d457405baf35a973fa0c50d6bf272ed683f2568c5a620a49da952f6529 https://api.nuget.org/v3-flatcontainer/newtonsoft.json/13.0.4/newtonsoft.json.13.0.4.nupkg /pkg/newtonsoft.nupkg
ADD --checksum=sha256:44724254ce8ec6ab8917b9f931b7bfa0d6ee7016e481ee942dc6c07333a0995a https://api.nuget.org/v3-flatcontainer/mathnet.numerics/5.0.0/mathnet.numerics.5.0.0.nupkg /pkg/mathnet.nupkg
RUN mkdir -p /lib-out \
 && unzip -p /pkg/newtonsoft.nupkg lib/net6.0/Newtonsoft.Json.dll > /lib-out/Newtonsoft.Json.dll \
 && unzip -p /pkg/mathnet.nupkg lib/net6.0/MathNet.Numerics.dll > /lib-out/MathNet.Numerics.dll

FROM mcr.microsoft.com/dotnet/sdk:10.0

ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 \
    DOTNET_NOLOGO=1 \
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1 \
    DOTNET_EnableDiagnostics=0 \
    DOTNET_EnableWriteXorExecute=0 \
    LANG=C.UTF-8 \
    HOME=/tmp

COPY compile.sh GlobalUsings.cs main.runtimeconfig.json /opt/csharp/
COPY --from=nuget /lib-out/ /opt/csharp/lib/

# - csc.dll'nin bulunduğu klasöre sabit bir yol (/opt/csharp/roslyn) ver
# - .NET referans derlemelerini (System.*.dll) bir "response file"a yaz: -r:/.../System.Runtime.dll ...
# - Windows'ta düzenlenmiş olabilecek betikteki CRLF satır sonlarını temizle
RUN set -e \
 && CSC_DIR=$(dirname "$(ls -d /usr/share/dotnet/sdk/*/Roslyn/bincore/csc.dll | head -n 1)") \
 && ln -s "$CSC_DIR" /opt/csharp/roslyn \
 && REF_DIR=$(ls -d /usr/share/dotnet/packs/Microsoft.NETCore.App.Ref/*/ref/net10.0 | head -n 1) \
 && for f in "$REF_DIR"/*.dll; do echo "-r:$f"; done > /opt/csharp/references.rsp \
 && sed -i 's/\r$//' /opt/csharp/compile.sh \
 && chmod -R a+rX /opt/csharp \
 && chmod a+x /opt/csharp/compile.sh

# Root olmayan kullanıcı (tüm dil imajlarında UID 10001)
RUN groupadd --gid 10001 runner \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /tmp --shell /usr/sbin/nologin runner

USER runner
WORKDIR /tmp

# Derleme:     /opt/csharp/compile.sh          (çıktı: /build/main.dll)
# Çalıştırma:  dotnet /build/main.dll
CMD ["dotnet", "--info"]
