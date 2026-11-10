# ===========================================================================
#  Online Compiler - sunucu kurulum paketini oluşturur (GELİŞTİRME bilgisayarında çalıştırılır)
#
#  Siteyi Release ayarlarıyla (Web.Release.config: Cloudflare, SQL Server, WSL Docker, HTTPS) yayımlar ve sunucuda
#  gereken her şeyi tek bir zip dosyasında toplar:
#
#    OnlineCompiler-kurulum-<tarih>.zip
#      kurulum.bat, Install-Server.ps1   → sunucuda çalıştırılır
#      site\                              → yayımlanmış web uygulaması (Secrets.config YOK; kurulum oluşturur)
#      docker\                            → dil imajlarının Dockerfile'ları
#      Database\                          → veritabanı scriptleri
#      scripts\, wsl\                     → bakım görevleri, WSL içinde Docker kurulumu
#      DEPLOY.md                          → kurulum rehberi
#
#  Kullanım (proje kök klasöründe):  powershell -ExecutionPolicy Bypass -File deploy\build-package.ps1
#  Çıktı: deploy\out\OnlineCompiler-kurulum-<tarih>.zip  → sunucuya kopyalayıp açın, kurulum.bat'ı çalıştırın.
# ===========================================================================

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$out = Join-Path $PSScriptRoot 'out'
$package = Join-Path $out 'package'

# MSBuild'i bul (Visual Studio 2022+ veya Build Tools)
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) { throw 'Visual Studio bulunamadı (vswhere.exe yok).' }
$msbuild = & $vswhere -latest -requires Microsoft.Component.MSBuild -find 'MSBuild\**\Bin\MSBuild.exe' | Select-Object -First 1
if (-not $msbuild) { throw 'MSBuild bulunamadı.' }

Write-Host "==> Temizleniyor: $out" -ForegroundColor Cyan
Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $package | Out-Null

Write-Host '==> Site Release olarak yayımlanıyor' -ForegroundColor Cyan
# SkipSetup: geliştirme kurulumu (Docker/LocalDB) Release'te zaten çalışmaz; yine de açıkça kapatılır
& $msbuild (Join-Path $repo 'OnlineCompiler\OnlineCompiler.csproj') -nologo -v:minimal -restore `
    -p:Configuration=Release -p:SkipSetup=true -p:DeployOnBuild=true -p:DeployDefaultTarget=WebPublish `
    -p:WebPublishMethod=FileSystem -p:AutoParameterizationWebConfigConnectionStrings=false `
    -p:publishUrl="$package\site" -p:DeleteExistingFiles=true -p:ExcludeApp_Data=true
if ($LASTEXITCODE -ne 0) { throw 'Yayımlama başarısız.' }

# Güvenlik: gizli dosyalar pakete girmemeli
foreach ($secret in 'Secrets.config') {
    $path = Join-Path "$package\site" $secret
    if (Test-Path $path) { Remove-Item $path -Force; Write-Host "    $secret paketten çıkarıldı" -ForegroundColor Yellow }
}
$webConfig = Get-Content "$package\site\Web.config" -Raw
if ($webConfig -match 'debug="true"') { throw 'Yayımlanan Web.config hâlâ debug="true" içeriyor (Release dönüşümü uygulanmadı).' }
if ($webConfig -notmatch 'TrustedProxies" value="cloudflare"') { throw 'Yayımlanan Web.config Release ayarlarını içermiyor.' }
if ($webConfig -match 'ReplacableToken' -or $webConfig -notmatch 'SQLEXPRESS') { throw 'Yayımlanan Web.config bağlantı dizesi dönüştürülmedi (SQLEXPRESS eksik).' }

Write-Host '==> Docker, veritabanı ve kurulum dosyaları kopyalanıyor' -ForegroundColor Cyan
& robocopy.exe (Join-Path $repo 'docker') "$package\docker" /E /XD __pycache__ /NFL /NDL /NJH /NJS /NP | Out-Null
& robocopy.exe (Join-Path $repo 'Database') "$package\Database" /E /NFL /NDL /NJH /NJS /NP | Out-Null
& robocopy.exe (Join-Path $PSScriptRoot 'scripts') "$package\scripts" /E /NFL /NDL /NJH /NJS /NP | Out-Null
& robocopy.exe (Join-Path $PSScriptRoot 'wsl') "$package\wsl" /E /NFL /NDL /NJH /NJS /NP | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'kurulum.bat'), (Join-Path $PSScriptRoot 'Install-Server.ps1') $package
if (Test-Path (Join-Path $repo 'DEPLOY.md')) { Copy-Item (Join-Path $repo 'DEPLOY.md') $package }

# Linux script'i Unix satır sonlarıyla kalsın (Install-Server.ps1 ayrıca dönüştürür)
$sh = "$package\wsl\setup-docker.sh"
[IO.File]::WriteAllText($sh, ([IO.File]::ReadAllText($sh) -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))

$zip = Join-Path $out ("OnlineCompiler-kurulum-{0:yyyyMMdd-HHmm}.zip" -f (Get-Date))
Compress-Archive -Path "$package\*" -DestinationPath $zip
Write-Host ''
Write-Host "Paket hazır: $zip ($([math]::Round((Get-Item $zip).Length / 1MB, 1)) MB)" -ForegroundColor Green
Write-Host 'Sunucuya kopyalayın, bir klasöre açın ve kurulum.bat dosyasını çalıştırın.'
