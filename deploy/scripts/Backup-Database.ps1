# Online Compiler - veritabanı yedeği. Zamanlanmış görev "OnlineCompiler-Backup" her gece çalıştırır (SYSTEM).
# C:\OcBackups\OnlineCompilerDb_yyyyMMdd_HHmm.bak oluşturur, 14 günden eskileri siler.
# ÖNEMLİ: Yedekler aynı diskte durur; sunucu tamamen kaybolursa yedekler de gider. Düzenli olarak başka bir yere
# (ör. bulut depolama, başka bir sunucu) kopyalayın.

param(
    [string]$Server = '.\SQLEXPRESS',
    [string]$Database = 'OnlineCompilerDb',
    [string]$BackupDir = 'C:\OcBackups',
    [int]$KeepDays = 14
)

$ErrorActionPreference = 'Stop'
$logDir = 'C:\ProgramData\OnlineCompiler\logs'
New-Item -ItemType Directory -Force $logDir, $BackupDir | Out-Null
$log = Join-Path $logDir 'backup.log'
function Write-Log($text) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $text) -Encoding UTF8 }

try {
    $file = Join-Path $BackupDir ("{0}_{1:yyyyMMdd_HHmm}.bak" -f $Database, (Get-Date))
    $connection = New-Object System.Data.SqlClient.SqlConnection("Data Source=$Server;Initial Catalog=master;Integrated Security=True;Encrypt=False")
    $connection.Open()
    $command = $connection.CreateCommand()
    # Veritabanı adı sabittir (parametre olamaz); dosya yolu parametredir
    $command.CommandText = "BACKUP DATABASE [$Database] TO DISK = @file WITH INIT, CHECKSUM"
    $command.CommandTimeout = 600
    [void]$command.Parameters.AddWithValue('@file', $file)
    [void]$command.ExecuteNonQuery()
    $connection.Close()
    Write-Log "Yedek alındı: $file ($([math]::Round((Get-Item $file).Length / 1MB, 1)) MB)"

    Get-ChildItem $BackupDir -Filter "$Database*.bak" |
        Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
        ForEach-Object { Remove-Item $_.FullName -Force; Write-Log "Eski yedek silindi: $($_.Name)" }
}
catch {
    Write-Log "HATA: $($_.Exception.Message)"
    exit 1
}
