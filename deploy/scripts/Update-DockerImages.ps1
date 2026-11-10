# Online Compiler - dil imajlarını güvenlik güncellemeleri için yeniden build eder.
# Zamanlanmış görev "OnlineCompiler-ImageUpdate" ayda bir çalıştırır. Taban imajlar (python:3.12-slim, node:24-slim ...)
# yeniden indirilir, imajlar yeniden oluşturulur, sonra kullanılmayan eski imajlar ve build önbelleği silinerek disk açılır.
# Build başarısız olursa eski imajlar yerinde kalır (site çalışmaya devam eder).

param([string]$DockerDir = 'C:\Program Files\OnlineCompiler\docker-images')

$ErrorActionPreference = 'Stop'
$env:DOCKER_HOST = 'tcp://127.0.0.1:2375'
$env:Path = 'C:\Program Files\OnlineCompiler\docker;' + $env:Path
$logDir = 'C:\ProgramData\OnlineCompiler\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'image-update.log'

Start-Transcript -Path $log -Append | Out-Null
try {
    & (Join-Path $DockerDir 'build-images.ps1') -Pull
    & docker image prune -f
    & docker builder prune -f --filter 'until=720h'
    Write-Host 'İmajlar güncellendi.'
}
catch {
    Write-Host "HATA: $($_.Exception.Message)"
    exit 1
}
finally {
    Stop-Transcript | Out-Null
}
