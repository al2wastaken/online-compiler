# Online Compiler - C# (.NET 10) çalışma ortamı
# Build:  docker build -t onlinecompiler-csharp docker/csharp
#
# "dotnet build" proje dosyası ve NuGet geri yüklemesi ister, ağsız konteynerde yavaş ve sorunludur.
# Bunun yerine SDK içindeki C# derleyicisi (csc.dll) doğrudan çağrılır; bkz. compile.sh
#
# DOTNET_EnableWriteXorExecute=0: .NET'in W^X özelliği bellekte büyük bir eşlenmiş dosya (memfd) açar;
# konteynerdeki "--ulimit fsize" (dosya boyutu sınırı) buna takılır ve hem csc hem kullanıcı programı
# "Out of memory" ile çöker. Kod zaten yalıtılmış konteynerde çalıştığı için bu özellik kapatılır.
FROM mcr.microsoft.com/dotnet/sdk:10.0

ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 \
    DOTNET_NOLOGO=1 \
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1 \
    DOTNET_EnableDiagnostics=0 \
    DOTNET_EnableWriteXorExecute=0 \
    LANG=C.UTF-8 \
    HOME=/tmp

COPY compile.sh GlobalUsings.cs main.runtimeconfig.json /opt/csharp/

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
