# Online Compiler - WSL'deki Docker motorunu ayakta tutar.
# Zamanlanmış görev "OnlineCompiler-DockerWSL" bunu sunucu açılınca (ve yönetici oturum açınca) çalıştırır.
#
# WSL2 dağıtımları, içlerinde çalışan bir işlem kalmayınca kapanır. Bu script dağıtımda "sleep infinity" çalıştırarak
# onu açık tutar; dağıtım açılınca systemd Docker'ı başlatır. wsl.exe herhangi bir nedenle biterse 15 sn sonra yeniden dener.
# Aynı anda iki kopyası çalışmasın diye bir kilit (mutex) kullanılır.

$ErrorActionPreference = 'Continue'
$distro = 'OcDocker'
$logDir = 'C:\ProgramData\OnlineCompiler\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'docker-wsl.log'

function Write-Log($text) {
    Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $text) -Encoding UTF8
}

$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Global\OnlineCompilerDockerWsl', [ref]$created)
if (-not $created) {
    Write-Log 'Zaten çalışıyor; bu kopya çıkıyor.'
    exit 0
}

# Eski günlük satırları büyümesin
if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.old" -Force }

while ($true) {
    Write-Log "WSL dağıtımı '$distro' başlatılıyor (Docker systemd ile açılır)"
    & wsl.exe -d $distro -u root -- /bin/sh -c 'systemctl start docker >/dev/null 2>&1; exec sleep infinity'
    Write-Log "wsl.exe sona erdi (çıkış kodu $LASTEXITCODE); 15 sn sonra yeniden denenecek"
    Start-Sleep -Seconds 15
}
