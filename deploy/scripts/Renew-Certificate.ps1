# Online Compiler - Let's Encrypt sertifikasını yeniler. Zamanlanmış görev "OnlineCompiler-Certificate" her gün çalıştırır.
# Posh-ACME sertifikayı yalnızca süresinin bitmesine 30 günden az kaldığında yeniler (Let's Encrypt sınırlarına takılmaz).
# Doğrulama Cloudflare DNS kaydıyla yapılır (Cloudflare proxy açıkken de çalışır). Yeni sertifika IIS'e bağlanır,
# eskisi silinir.

param(
    [string]$Domain = 'compiler.al2.dev',
    [string]$SiteName = 'OnlineCompiler'
)

$ErrorActionPreference = 'Stop'
$env:POSHACME_HOME = 'C:\ProgramData\Posh-ACME'
$logDir = 'C:\ProgramData\OnlineCompiler\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'certificate.log'
function Write-Log($text) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $text) -Encoding UTF8 }

try {
    Import-Module Posh-ACME
    Import-Module WebAdministration
    Set-PAServer LE_PROD
    Set-PAOrder -MainDomain $Domain | Out-Null

    $cert = Submit-Renewal -MainDomain $Domain -WarningAction SilentlyContinue
    if (-not $cert) {
        Write-Log 'Yenileme gerekmedi.'
        exit 0
    }

    # Yeni sertifikayı makine deposuna kur ve IIS'teki HTTPS bağlamasına ata
    Install-PACertificate -PACertificate $cert -StoreLocation LocalMachine -StoreName My
    $binding = Get-WebBinding -Name $SiteName -Protocol https -HostHeader $Domain
    $old = $binding.certificateHash
    if ($old -and $old -ne $cert.Thumbprint) {
        try { $binding.RemoveSslCertificate() } catch { }
    }
    if ($old -ne $cert.Thumbprint) {
        $binding.AddSslCertificate($cert.Thumbprint, 'My')
    }
    Write-Log "Sertifika yenilendi: $($cert.Thumbprint) (bitiş $($cert.NotAfter))"

    if ($old -and $old -ne $cert.Thumbprint) {
        Get-ChildItem "Cert:\LocalMachine\My\$old" -ErrorAction SilentlyContinue | Remove-Item
        Write-Log "Eski sertifika silindi: $old"
    }
}
catch {
    Write-Log "HATA: $($_.Exception.Message)"
    exit 1
}
