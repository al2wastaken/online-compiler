# Tüm dil imajlarını build eder.
# Kullanım:  powershell -ExecutionPolicy Bypass -File docker\build-images.ps1
# Tek imaj:  powershell -ExecutionPolicy Bypass -File docker\build-images.ps1 -Only python
# Birkaçı:   powershell -ExecutionPolicy Bypass -File docker\build-images.ps1 -Only python,gcc

# Güncelleme:  ... build-images.ps1 -Pull   (taban imajların en yeni sürümünü indirir; güvenlik güncellemeleri için)

param([string[]]$Only, [switch]$Pull)

$ErrorActionPreference = 'Stop'

# klasör adı -> imaj adı (Languages tablosundaki DockerImage sütunuyla aynı olmalı)
$images = [ordered]@{
    'python' = 'onlinecompiler-python'
    'gcc'    = 'onlinecompiler-gcc'      # C ve C++
    'java'   = 'onlinecompiler-java'
    'csharp' = 'onlinecompiler-csharp'
    'node'   = 'onlinecompiler-node'
    'rust'   = 'onlinecompiler-rust'
    'sql'    = 'onlinecompiler-sql'
}

foreach ($folder in $images.Keys) {
    if ($Only -and ($Only -notcontains $folder)) { continue }
    $name = $images[$folder]
    Write-Host "==> $name build ediliyor ($folder)" -ForegroundColor Cyan
    if ($Pull) { docker build --pull -t $name (Join-Path $PSScriptRoot $folder) }
    else { docker build -t $name (Join-Path $PSScriptRoot $folder) }
    if ($LASTEXITCODE -ne 0) { throw "$name build edilemedi." }
}

Write-Host 'Tamamlandı.' -ForegroundColor Green
docker images --filter 'reference=onlinecompiler-*'
