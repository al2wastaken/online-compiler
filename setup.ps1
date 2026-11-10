# Online Compiler - tek adımda kurulum.
#
# Yaptıkları (hepsi tekrar çalıştırılabilir, var olan şeyi bozmaz):
#   1) Docker Desktop çalışıyor mu bakar; kapalıysa başlatır ve hazır olmasını bekler.
#   2) LocalDB'yi başlatır (takılı kaldıysa yeniden başlatır), Database\01_create.sql ve
#      02_seed.sql dosyalarını çalıştırır.
#   3) Dil imajlarını build eder (docker\build-images.ps1).
#
# Visual Studio bu scripti her build'den önce kendisi çağırır (OnlineCompiler.csproj içindeki
# "OnlineCompilerSetup" hedefi) ve -StampFile verir: 1. ve 2. adım her seferinde çalışır (1-2 sn),
# yavaş olan 3. adım ise Dockerfile'lar / scriptler damga dosyasından sonra değişmediyse atlanır.
#
# Elle çalıştırmak için:
#   powershell -ExecutionPolicy Bypass -File setup.ps1
#   powershell -ExecutionPolicy Bypass -File setup.ps1 -SmokeTest     # sonunda Python duman testi
#   powershell -ExecutionPolicy Bypass -File setup.ps1 -SkipImages    # sadece Docker + veritabanı

param(
    [switch]$SkipImages,
    [switch]$SmokeTest,
    [string]$StampFile
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$instance = 'MSSQLLocalDB'
$sqlServer = "(localdb)\$instance"

# Docker build çıktısı Visual Studio Output penceresinde okunabilir olsun (renkli ilerleme çubuğu yerine düz metin)
$env:BUILDKIT_PROGRESS = 'plain'

# 32-bit MSBuild altında $env:ProgramFiles "Program Files (x86)" olur; 64-bit klasörü ProgramW6432'dir.
$programFiles = if ($env:ProgramW6432) { $env:ProgramW6432 } else { $env:ProgramFiles }

function Write-Step($text) { Write-Host "[setup] $text" -ForegroundColor Cyan }

# Bir programı önce PATH'te, bulunamazsa bilinen kurulum klasörlerinde arar.
function Find-Tool($name, [string[]]$candidates) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($c in $candidates) {
        $found = Get-Item $c -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found) { return $found.FullName }
    }
    throw "$name bulunamadı. README'deki 'Gereksinimler' bölümüne bakın."
}

function Test-DockerReady {
    # Docker kapalıyken stderr'e yazar; bu bir hata değil, sadece "henüz hazır değil" demek
    $ErrorActionPreference = 'Continue'
    & docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}

function Test-SqlReady {
    $ErrorActionPreference = 'Continue'
    & $script:sqlcmd -S $sqlServer -l 10 -b -Q 'SELECT 1' 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}

# Damga dosyası yoksa veya Dockerfile / SQL / bu script ondan sonra değiştiyse imajlar yeniden build edilmeli.
function Test-ImagesOutdated {
    if (-not $StampFile -or -not (Test-Path $StampFile)) { return $true }
    $stampTime = (Get-Item $StampFile).LastWriteTimeUtc
    $newer = Get-ChildItem (Join-Path $root 'docker'), (Join-Path $root 'Database'), $PSCommandPath -Recurse -File |
        Where-Object { $_.FullName -notmatch '\\__pycache__\\' -and $_.LastWriteTimeUtc -gt $stampTime } |
        Select-Object -First 1
    return [bool]$newer
}

$sw = [Diagnostics.Stopwatch]::StartNew()

# ---------------------------------------------------------------
# 1) Docker
# ---------------------------------------------------------------
Write-Step '1/3 Docker kontrol ediliyor...'
Find-Tool 'docker' @("$programFiles\Docker\Docker\resources\bin\docker.exe") | Out-Null

if (-not (Test-DockerReady)) {
    $desktop = "$programFiles\Docker\Docker\Docker Desktop.exe"
    if (-not (Test-Path $desktop)) { throw 'Docker çalışmıyor ve Docker Desktop bulunamadı.' }

    Write-Step 'Docker Desktop kapalı, başlatılıyor (ilk açılış 1-2 dakika sürebilir)...'
    Start-Process $desktop
    $deadline = (Get-Date).AddMinutes(3)
    while (-not (Test-DockerReady)) {
        if ((Get-Date) -gt $deadline) { throw 'Docker Desktop 3 dakikada hazır olmadı. Elle açıp tekrar deneyin.' }
        Start-Sleep -Seconds 3
    }
}
Write-Step 'Docker hazır.'

# ---------------------------------------------------------------
# 2) Veritabanı (LocalDB)
# ---------------------------------------------------------------
Write-Step '2/3 Veritabanı hazırlanıyor...'
$sqllocaldb = Find-Tool 'sqllocaldb' @("$programFiles\Microsoft SQL Server\*\Tools\Binn\SqlLocalDB.exe")
$sqlcmd = Find-Tool 'sqlcmd' @(
    "$programFiles\Microsoft SQL Server\Client SDK\ODBC\*\Tools\Binn\SQLCMD.EXE",
    "$programFiles\Microsoft SQL Server\*\Tools\Binn\SQLCMD.EXE")

& $sqllocaldb start $instance | Out-Null
if ($LASTEXITCODE -ne 0) { throw "LocalDB ($instance) başlatılamadı." }

if (-not (Test-SqlReady)) {
    # LocalDB düzgün kapanmadığında "Stopped" görünüp arkada sahipsiz bir sqlservr.exe bırakabiliyor;
    # bu süreç bağlantı kabul etmez. O süreci kapatıp LocalDB'yi temiz başlatıyoruz (veri kaybolmaz).
    Write-Step 'LocalDB yanıt vermiyor, yeniden başlatılıyor...'
    & $sqllocaldb stop $instance -k 2>$null | Out-Null
    $instanceDir = Join-Path $env:LOCALAPPDATA "Microsoft\Microsoft SQL Server Local DB\Instances\$instance"
    Get-CimInstance Win32_Process -Filter "Name = 'sqlservr.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains($instanceDir) } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Start-Sleep -Seconds 2
    & $sqllocaldb start $instance | Out-Null
    if (-not (Test-SqlReady)) { throw "LocalDB ($instance) yanıt vermiyor. 'sqllocaldb stop $instance -k' deneyin." }

    # Açık kalan IIS Express, LocalDB'nin eski adresini (pipe adını) önbellekte tuttuğu için yeniden
    # başlatılana kadar "Veritabanına bağlanılamadı" der. Bu projeye ait IIS Express'i kapatıyoruz;
    # Visual Studio F5'te yenisini açar.
    Get-CimInstance Win32_Process -Filter "Name = 'iisexpress.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.Contains($root) } |
        ForEach-Object {
            Write-Step "  Eski IIS Express kapatılıyor (PID $($_.ProcessId))"
            Stop-Process -Id $_.ProcessId -Force
        }
}

foreach ($file in '01_create.sql', '02_seed.sql') {
    Write-Step "  $file"
    # -f 65001: dosyalar UTF-8 (Türkçe karakterler), -b: hata olursa çıkış kodu 1 döner
    & $sqlcmd -S $sqlServer -f 65001 -b -i (Join-Path $root "Database\$file")
    if ($LASTEXITCODE -ne 0) { throw "$file çalıştırılırken hata oluştu." }
}
Write-Step 'Veritabanı hazır.'

# ---------------------------------------------------------------
# 3) Docker imajları
# ---------------------------------------------------------------
if ($SkipImages) {
    Write-Step '3/3 İmajlar atlandı (-SkipImages).'
} elseif (-not (Test-ImagesOutdated)) {
    Write-Step '3/3 İmajlar güncel, build atlandı (zorlamak için: Build > Rebuild Solution).'
} else {
    Write-Step '3/3 Docker imajları build ediliyor...'
    & (Join-Path $root 'docker\build-images.ps1')
    if ($StampFile) {
        New-Item -ItemType Directory -Force (Split-Path $StampFile) | Out-Null
        Set-Content -Path $StampFile -Value (Get-Date -Format o)
    }
}

if ($SmokeTest) {
    Write-Step 'Python duman testi...'
    & (Join-Path $root 'docker\python\run-smoke-test.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Duman testi başarısız.' }
}

$sw.Stop()
Write-Step ("Kurulum tamamlandı ({0:N0} sn)." -f $sw.Elapsed.TotalSeconds)
