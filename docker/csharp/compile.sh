#!/bin/sh
# C# derleme betiği.
# Roslyn derleyicisi (csc.dll) doğrudan çalıştırılır: proje dosyası ve NuGet gerekmez.
# Girdi:  derlenecek .cs dosyaları argüman olarak (/code/Main.cs /code/Yardimci.cs ...)
#         Argüman verilmezse yalnızca /code/Main.cs derlenir (eski kullanım).
# Çıktı:  /build/main.dll + /build/main.runtimeconfig.json
set -e

if [ "$#" -eq 0 ]; then
    set -- /code/Main.cs
fi

dotnet /opt/csharp/roslyn/csc.dll \
    -nologo -target:exe -langversion:latest -optimize+ \
    -out:/build/main.dll \
    @/opt/csharp/references.rsp \
    -r:/opt/csharp/lib/Newtonsoft.Json.dll -r:/opt/csharp/lib/MathNet.Numerics.dll \
    /opt/csharp/GlobalUsings.cs "$@"

# "dotnet main.dll" hangi .NET sürümüyle çalışacağını bu dosyadan öğrenir
cp /opt/csharp/main.runtimeconfig.json /build/main.runtimeconfig.json

# Hazır kütüphaneler uygulama klasöründe aranır; kopyalamak yerine bağlantı verilir (/build küçük tmpfs)
ln -sf /opt/csharp/lib/*.dll /build/
