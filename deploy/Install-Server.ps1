# ===========================================================================
#  Online Compiler - Windows Server 2025 kurulumu (kurulum.bat çalıştırır, yönetici olarak)
#
#  Kurulan / yapılandırılanlar:
#    1. IIS (ASP.NET 4.8, WebSocket, Application Initialization) — .NET Framework 4.8.1 Server 2025'te hazır gelir
#    2. WSL2 + Ubuntu 24.04 ("OcDocker" dağıtımı) + Docker Engine; Windows'ta yalnızca docker.exe (komut satırı)
#    3. Docker'ı açılışta başlatan ve ayakta tutan zamanlanmış görev
#    4. SQL Server 2022 Express + veritabanı + uygulama havuzu için yetkiler + gece yedeği
#    5. IIS sitesi ve uygulama havuzu (AlwaysRunning, kullanıcı profili, boşta kapanmaz)
#    6. Let's Encrypt sertifikası (Posh-ACME, Cloudflare DNS doğrulaması) + otomatik yenileme
#    7. Güvenlik duvarı: 80/443 yalnızca Cloudflare IP'lerinden; Defender istisnası
#    8. Dil imajları (Python, C/C++, Java, C#, Node) + konteyner ↔ klasör testi
#    9. Bakım görevleri (yedek, sertifika, aylık imaj güncellemesi) ve son sağlık kontrolü
#
#  Tekrar çalıştırılabilir: tamamlanmış adımlar atlanır. Yeniden başlatma gerekirse 3010 koduyla çıkar.
#  Güncelleme için aynı script kullanılır (yeni site dosyaları kopyalanır, veritabanı scriptleri yeniden çalışır).
#
#  Parametreler:
#    -SkipImages   Docker imajlarını yeniden build etme (yalnızca site güncellemesi için hızlı yol)
#    -Reconfigure  Kaydedilmiş kurulum cevaplarını (Let's Encrypt e-postası, Cloudflare token, aydınlatma metni,
#                  Windows şifresi) yeniden sor. Sitenin gizli ayarlarına (Secrets.config) dokunmaz: o dosya yalnızca
#                  yoksa oluşturulur, varsa elle düzenlenir.
# ===========================================================================

#Requires -RunAsAdministrator
param(
    [switch]$SkipImages,
    [switch]$Reconfigure
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest ilerleme çubuğu indirmeleri çok yavaşlatır
$env:WSL_UTF8 = '1'                         # wsl.exe çıktısı UTF-16 yerine UTF-8 olsun (günlükte okunabilsin)
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# ---------------------------------------------------------------------------
# Sabitler
# ---------------------------------------------------------------------------
$Domain        = 'compiler.al2.dev'
$PackageDir    = $PSScriptRoot
$SiteDir       = 'C:\inetpub\OnlineCompiler'
$SiteName      = 'OnlineCompiler'
$AppPool       = 'OnlineCompiler'
$AppPoolUser   = "IIS AppPool\$AppPool"
$WorkDir       = 'C:\OcWork'
$BackupDir     = 'C:\OcBackups'
$ProgramDir    = 'C:\Program Files\OnlineCompiler'
$DockerCliDir  = Join-Path $ProgramDir 'docker'
$ImagesDir     = Join-Path $ProgramDir 'docker-images'
$ScriptsDir    = Join-Path $ProgramDir 'scripts'
$DataDir       = 'C:\ProgramData\OnlineCompiler'
$LogDir        = Join-Path $DataDir 'logs'
$DownloadDir   = Join-Path $DataDir 'downloads'
$WslInstallDir = 'C:\WSL\OcDocker'
$Distro        = 'OcDocker'
$DockerHost    = 'tcp://127.0.0.1:2375'
$SqlInstance   = '.\SQLEXPRESS'
$Database      = 'OnlineCompilerDb'

$UbuntuRootfsUrl = 'https://cloud-images.ubuntu.com/wsl/releases/24.04/current/ubuntu-noble-wsl-amd64-24.04lts.rootfs.tar.gz'
$UbuntuSumsUrl   = 'https://cloud-images.ubuntu.com/wsl/releases/24.04/current/SHA256SUMS'
$DockerCliUrl    = 'https://download.docker.com/win/static/stable/x86_64/docker-29.9.2.zip'
# SQL Server 2022 Express tam paketi (İngilizce, 16.0.1000.6). Küçük "SSEI" kurulum programı Türkçe Windows'ta
# "dil desteklenmiyor" sorusu sorup sessiz kurulumda 1009 koduyla çıktığı için doğrudan tam paket kullanılır.
$SqlExpressUrl   = 'https://download.microsoft.com/download/3/8/d/38de7036-2433-4207-8eae-06e247e17b25/SQLEXPR_x64_ENU.exe'

# Cloudflare IP aralıkları (https://www.cloudflare.com/ips/) — güncel liste indirilemezse bu kullanılır
$CloudflareFallback = @(
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
    '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
    '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'
)

New-Item -ItemType Directory -Force $DataDir, $LogDir, $DownloadDir | Out-Null
$transcript = Join-Path $LogDir ("kurulum_{0:yyyyMMdd_HHmmss}.log" -f (Get-Date))
Start-Transcript -Path $transcript | Out-Null

# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------
$script:StepNo = 0
function Step($title) {
    $script:StepNo++
    Write-Host ''
    Write-Host ("==[{0}] {1}" -f $script:StepNo, $title) -ForegroundColor Cyan
}
function Info($text) { Write-Host "    $text" }
function Ok($text) { Write-Host "    OK  $text" -ForegroundColor Green }
function Warn($text) { Write-Host "    !!  $text" -ForegroundColor Yellow }

function Stop-Setup($message, [int]$code = 1) {
    Write-Host ''
    Write-Host "HATA: $message" -ForegroundColor Red
    Write-Host "Kurulum günlüğü: $transcript"
    Stop-Transcript | Out-Null
    exit $code
}

function Request-Reboot($reason) {
    Write-Host ''
    Write-Host "YENİDEN BAŞLATMA GEREKİYOR: $reason" -ForegroundColor Yellow
    Write-Host 'Sunucuyu yeniden başlatın ve kurulum.bat dosyasını tekrar çalıştırın; kurulum kaldığı yerden devam eder.'
    Stop-Transcript | Out-Null
    exit 3010
}

function Get-File($url, $path) {
    if (Test-Path $path) { return }
    Info "İndiriliyor: $url"
    $tmp = "$path.part"
    Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing
    Move-Item $tmp $path -Force
}

# Bir adresteki metni indirir. Windows PowerShell 5.1, sunucu Content-Type göndermezse (ör. Ubuntu'nun SHA256SUMS
# dosyası) .Content'i metin yerine bayt dizisi olarak döndürür; bu yüzden ham baytları kendimiz UTF-8'e çeviriyoruz.
function Get-WebText($url) {
    $response = Invoke-WebRequest -Uri $url -UseBasicParsing
    return [Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray())
}

function ConvertTo-Plain([Security.SecureString]$secure) {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

# Native programı çalıştırır, çıktısını ekrana yazar (dönüş değerine karışmaz) ve çıkış kodunu döndürür.
# Windows PowerShell 5.1'de stderr'e yazan native komutlar "Stop" modunda gereksiz hata fırlatabilir; bu yüzden
# burada geçici olarak "Continue" kullanılır ve başarı yalnızca çıkış koduna göre belirlenir.
function Invoke-Native([string]$file, [string[]]$arguments, [switch]$AllowFail) {
    $ErrorActionPreference = 'Continue'
    # WSL içindeki Linux programları satırları yalnızca LF (ve ilerleme için CR) ile bitirir; bölmezsek konsolda
    # satırlar merdiven gibi kayar. Her parçayı satırlara ayırıp ayrı ayrı yazıyoruz.
    & $file @arguments 2>&1 | ForEach-Object {
        foreach ($line in ("$_" -split "`r`n|`n|`r")) {
            if ($line.Trim()) { Write-Host "    $line" }
        }
    }
    $code = $LASTEXITCODE
    if ($code -ne 0 -and -not $AllowFail) { throw "$file $($arguments -join ' ') başarısız (çıkış kodu $code)" }
    return $code
}

# SQL dosyasını "GO" satırlarından bölüp sırayla çalıştırır (sqlcmd gerektirmez)
function Invoke-SqlFile($connectionString, $path) {
    $text = [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
    $batches = [regex]::Split($text, '^\s*GO\s*$', [Text.RegularExpressions.RegexOptions]::Multiline -bor [Text.RegularExpressions.RegexOptions]::IgnoreCase)
    $connection = New-Object System.Data.SqlClient.SqlConnection($connectionString)
    $connection.Open()
    try {
        foreach ($batch in $batches) {
            if ($batch.Trim().Length -eq 0) { continue }
            $command = $connection.CreateCommand()
            $command.CommandText = $batch
            $command.CommandTimeout = 300
            [void]$command.ExecuteNonQuery()
        }
    }
    finally { $connection.Close() }
}

function Invoke-Sql($connectionString, $sql) {
    $connection = New-Object System.Data.SqlClient.SqlConnection($connectionString)
    $connection.Open()
    try {
        $command = $connection.CreateCommand()
        $command.CommandText = $sql
        $command.CommandTimeout = 120
        return $command.ExecuteScalar()
    }
    finally { $connection.Close() }
}

function Set-AppSetting([xml]$config, $key, $value) {
    $node = $config.configuration.appSettings.add | Where-Object { $_.key -eq $key }
    if (-not $node) {
        $node = $config.CreateElement('add')
        $node.SetAttribute('key', $key)
        [void]$config.configuration.appSettings.AppendChild($node)
    }
    $node.SetAttribute('value', $value)
}

function Grant-Access($path, $identity, $rights, [switch]$NoInherit) {
    $acl = Get-Acl $path
    $inherit = if ((Get-Item $path).PSIsContainer -and -not $NoInherit) { 'ContainerInherit,ObjectInherit' } else { 'None' }
    $rule = New-Object Security.AccessControl.FileSystemAccessRule($identity, $rights, $inherit, 'None', 'Allow')
    $acl.AddAccessRule($rule)
    Set-Acl $path $acl
}

function Test-DockerReady {
    $ErrorActionPreference = 'Continue'
    & (Join-Path $DockerCliDir 'docker.exe') -H $DockerHost version --format '{{.Server.Version}}' 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
}

# ---------------------------------------------------------------------------
Step 'Ön kontroller'
# ---------------------------------------------------------------------------
$os = Get-CimInstance Win32_OperatingSystem
Info "$($os.Caption) (derleme $($os.BuildNumber))"
if ([int]$os.BuildNumber -lt 26100) { Warn 'Bu script Windows Server 2025 (derleme 26100+) için hazırlandı.' }
foreach ($required in 'site\Web.config', 'docker\build-images.ps1', 'Database\01_create.sql', 'scripts\Start-DockerWsl.ps1', 'wsl\setup-docker.sh') {
    if (-not (Test-Path (Join-Path $PackageDir $required))) {
        Stop-Setup "Kurulum paketi eksik: $required bulunamadı. Paketi geliştirme bilgisayarında deploy\build-package.ps1 ile oluşturun ve tamamını kopyalayın."
    }
}
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$cores = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
$ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
Info "$cores mantıksal işlemci, $ramGb GB RAM"
if ($ramGb -lt 8) { Warn 'En az 8 GB RAM önerilir (WSL2 + Docker + SQL Server + IIS).' }
$freeGb = [math]::Round((Get-PSDrive C).Free / 1GB)
if ($freeGb -lt 25) { Stop-Setup "C: sürücüsünde en az 25 GB boş alan gerekli (şu an $freeGb GB): Docker imajları ~4 GB, WSL diski, SQL Server." }

# ---------------------------------------------------------------------------
Step 'Kurulum bilgileri'
# ---------------------------------------------------------------------------
# İki ayrı dosya vardır:
#   1) Kurulum cevapları: C:\ProgramData\OnlineCompiler\answers.xml (DPAPI ile şifreli; yalnızca bu Windows kullanıcısı
#      açabilir). Yalnızca kurulumun kendisinin kullandığı bilgiler: Let's Encrypt e-postası, Cloudflare token'ı,
#      aydınlatma metni bilgileri, Windows şifresi. -Reconfigure bunları yeniden sorar.
#   2) Sitenin gizli ayarları: C:\inetpub\OnlineCompiler\Secrets.config (Gemini, Turnstile, Google, SMTP).
#      Bu dosya YALNIZCA yoksa oluşturulur (sorular o zaman sorulur ve cevaplar answers.xml'e kaydedilmez).
#      Dosya varsa kurulum içeriğine hiç dokunmaz (-Reconfigure dahil); değiştirmek için dosya elle düzenlenir.
$answersFile = Join-Path $DataDir 'answers.xml'
$secretsPath = Join-Path $SiteDir 'Secrets.config'
$secretsExist = Test-Path $secretsPath
$answers = $null
if ((Test-Path $answersFile) -and -not $Reconfigure) { $answers = Import-Clixml $answersFile }
if ($answers) {
    # Eski sürümlerin cevap dosyasında gizli site ayarları da vardı; artık yalnızca Secrets.config'te durur
    $answers = $answers | Select-Object -Property * -ExcludeProperty GeminiKey, TurnstileSecret, GoogleClientId, GoogleClientSecret, Smtp*
}
else {
    Write-Host ''
    Write-Host '    Aşağıdaki kurulum bilgileri bir kez sorulur ve bu sunucuda şifreli olarak saklanır.' -ForegroundColor White
    Write-Host '    Ayrıntılar için kurulum paketindeki DEPLOY.md dosyasına bakın.'
    Write-Host ''
    $answers = [ordered]@{}
    $answers.Email           = Read-Host "    Let's Encrypt bildirim e-postası (sertifika süresi uyarıları için)"
    $answers.CloudflareToken = Read-Host '    Cloudflare API token (izin: Zone > DNS > Edit, al2.dev için)' -AsSecureString
    $answers.PrivacyOwner    = Read-Host '    Aydınlatma metni: veri sorumlusunun adı (ör. Ad Soyad)'
    $answers.PrivacyContact  = Read-Host '    Aydınlatma metni: iletişim e-postası'
    $answers.TaskUser        = "$env:USERDOMAIN\$env:USERNAME"
    $answers.TaskPassword    = Read-Host "    $($answers.TaskUser) hesabının Windows şifresi (Docker'ı açılışta başlatan görev için)" -AsSecureString
    $answers = [pscustomobject]$answers
}

# Sitenin gizli ayarları: yalnızca Secrets.config yoksa sorulur (cevaplar bellekte kalır, aşağıda dosyaya yazılır)
$secretAnswers = $null
if ($secretsExist) {
    Info "Secrets.config var; gizli ayarlar sorulmuyor ve dosya değiştirilmeyecek: $secretsPath"
}
else {
    Write-Host ''
    Write-Host "    Sitenin gizli ayarları ($secretsPath oluşturulacak; sonradan bu dosyayı elle düzenleyin):" -ForegroundColor White
    $secretAnswers = [ordered]@{}
    $secretAnswers.GeminiKey       = Read-Host '    Gemini API anahtarı (YENİ oluşturulmuş olmalı)' -AsSecureString
    $secretAnswers.TurnstileSecret = Read-Host '    Cloudflare Turnstile gizli anahtarı (Secret Key)' -AsSecureString
    Write-Host ''
    Write-Host '    Google ile giriş (isteğe bağlı; boş bırakırsanız "Google ile devam et" düğmesi gösterilmez).' -ForegroundColor White
    Write-Host "    Google Cloud Console'da izinli yönlendirme adresi: https://$Domain/GoogleLogin.ashx"
    $secretAnswers.GoogleClientId     = (Read-Host '    Google OAuth istemci kimliği (Client ID)').Trim()
    $secretAnswers.GoogleClientSecret = Read-Host '    Google OAuth istemci gizli anahtarı (Client secret)' -AsSecureString
    Write-Host ''
    Write-Host '    E-posta (SMTP) ayarları: hesapların e-posta adresini doğrulamak için kod gönderilir.' -ForegroundColor White
    Write-Host '    Boş bırakırsanız kod gönderilemez; kullanıcılar adreslerini doğrulayamaz ve site bir hata mesajı gösterir.'
    Write-Host '    Port 587 + STARTTLS kullanın; 465 (doğrudan SSL) desteklenmez.'
    $secretAnswers.SmtpHost = (Read-Host '    SMTP sunucusu (ör. smtp.ornek.com)').Trim()
    $smtpPort = (Read-Host '    SMTP portu [587]').Trim()
    $secretAnswers.SmtpPort = if ($smtpPort -match '^\d{1,5}$') { $smtpPort } else { '587' }
    $smtpSsl = (Read-Host '    STARTTLS kullanılsın mı? (E/h) [E]').Trim().ToLowerInvariant()
    $secretAnswers.SmtpEnableSsl = if ($smtpSsl -in 'h', 'hayır', 'hayir', 'n', 'no') { 'false' } else { 'true' }
    $secretAnswers.SmtpUser     = (Read-Host '    SMTP kullanıcı adı (boş: kimlik doğrulamasız)').Trim()
    $secretAnswers.SmtpPassword = Read-Host '    SMTP şifresi' -AsSecureString
    $secretAnswers.SmtpFrom     = (Read-Host "    Gönderen adresi (ör. Online Compiler <noreply@$Domain>)").Trim()
}

# Windows şifresini doğrula (yanlışsa zamanlanmış görev açılışta çalışamaz)
Add-Type -AssemblyName System.DirectoryServices.AccountManagement
# Yerel hesapsa bilgisayara, etki alanı hesabıysa etki alanına sor
$contextType = if ($env:USERDOMAIN -eq $env:COMPUTERNAME) { 'Machine' } else { 'Domain' }
$principalContext = New-Object DirectoryServices.AccountManagement.PrincipalContext($contextType)
if (-not $principalContext.ValidateCredentials($env:USERNAME, (ConvertTo-Plain $answers.TaskPassword))) {
    Remove-Item $answersFile -ErrorAction SilentlyContinue
    Stop-Setup "$($answers.TaskUser) için girilen Windows şifresi yanlış. kurulum.bat'ı tekrar çalıştırıp doğru şifreyi girin."
}
$answers | Export-Clixml $answersFile
# Cevap dosyasını yalnızca yöneticiler ve SYSTEM okuyabilsin
$acl = New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
foreach ($who in 'BUILTIN\Administrators', 'NT AUTHORITY\SYSTEM') {
    $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($who, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
}
Set-Acl $DataDir $acl
Ok 'Bilgiler kaydedildi'

# ---------------------------------------------------------------------------
Step 'Windows özellikleri: IIS, ASP.NET 4.8, WebSocket, WSL2'
# ---------------------------------------------------------------------------
$features = 'Web-Server', 'Web-Asp-Net45', 'Web-Net-Ext45', 'Web-ISAPI-Ext', 'Web-ISAPI-Filter', 'Web-WebSockets', 'Web-AppInit',
            'Web-Http-Logging', 'Web-Request-Monitor', 'Web-Stat-Compression', 'Web-Dyn-Compression', 'Web-Mgmt-Console',
            'NET-Framework-45-ASPNET'
# Install-WindowsFeature, her şey kurulu olsa bile bileşen deposunu baştan taradığı için dakikalar sürer.
# Önce hızlı Get-WindowsFeature ile bakılır; yalnızca eksik bileşen varsa kurulum yapılır (güncellemede atlanır).
$rebootNeeded = $false
$missing = @(Get-WindowsFeature -Name $features | Where-Object { -not $_.Installed } | ForEach-Object { $_.Name })
if ($missing.Count -gt 0) {
    Info ('Eksik bileşenler kuruluyor: ' + ($missing -join ', '))
    $result = Install-WindowsFeature -Name $missing
    $rebootNeeded = "$($result.RestartNeeded)" -eq 'Yes'
}
Ok 'IIS bileşenleri kurulu'

# WSL dağıtımı zaten kayıtlıysa WSL ve Sanal Makine Platformu açık demektir; yavaş DISM sorgusu (Get-WindowsOptionalFeature) atlanır.
$wslReady = & {
    $ErrorActionPreference = 'Continue'
    ((& wsl.exe --list --quiet 2>$null) -replace "`0", '' | Where-Object { $_ }) -contains $Distro
}
if (-not $wslReady) {
    foreach ($feature in 'Microsoft-Windows-Subsystem-Linux', 'VirtualMachinePlatform') {
        $state = (Get-WindowsOptionalFeature -Online -FeatureName $feature).State
        if ($state -ne 'Enabled') {
            Info "$feature açılıyor"
            $r = Enable-WindowsOptionalFeature -Online -FeatureName $feature -All -NoRestart
            if ($r.RestartNeeded) { $rebootNeeded = $true }
        }
    }
}
if ($rebootNeeded) { Request-Reboot 'Windows özellikleri (IIS / WSL / Sanal Makine Platformu) etkinleştirildi.' }
Ok 'WSL ve Sanal Makine Platformu açık'

# ---------------------------------------------------------------------------
Step 'WSL2 güncel sürümü'
# ---------------------------------------------------------------------------
$code = Invoke-Native 'wsl.exe' @('--update') -AllowFail
if ($code -ne 0) { Stop-Setup 'WSL güncellenemedi. "wsl --update" komutunu elle çalıştırıp hatayı inceleyin (internet bağlantısı gerekir).' }
[void](Invoke-Native 'wsl.exe' @('--set-default-version', '2') -AllowFail)
Ok 'WSL2 güncel' 

# WSL2 için ayarlar (bu kullanıcının profilinde): bellek sınırı ve localhost yönlendirmesi
$wslConfig = Join-Path $env:USERPROFILE '.wslconfig'
$wslMemoryGb = [math]::Max(4, [math]::Floor($ramGb * 0.6))
@"
# Online Compiler kurulumu tarafından yazıldı
[wsl2]
memory=${wslMemoryGb}GB
localhostForwarding=true
"@ | Set-Content -Path $wslConfig -Encoding ASCII
Info "WSL2 bellek sınırı: $wslMemoryGb GB (.wslconfig)"

# ---------------------------------------------------------------------------
Step "Ubuntu 24.04 dağıtımı ($Distro) ve Docker Engine"
# ---------------------------------------------------------------------------
$distros = & {
    $ErrorActionPreference = 'Continue'
    (& wsl.exe --list --quiet 2>$null) -replace "`0", '' | Where-Object { $_ }
}
if ($distros -notcontains $Distro) {
    $rootfs = Join-Path $DownloadDir 'ubuntu-24.04-wsl.rootfs.tar.gz'
    Get-File $UbuntuRootfsUrl $rootfs
    # İndirilen dosyanın bütünlüğünü Ubuntu'nun yayımladığı SHA256 özetiyle doğrula
    $sums = Get-WebText $UbuntuSumsUrl
    $expected = ($sums -split "`n" | Where-Object { $_ -match '\subuntu-noble-wsl-amd64-24\.04lts\.rootfs\.tar\.gz\s*$' } | Select-Object -First 1) -replace '\s.*$', ''
    if (-not $expected) {
        # Özet dosyası okunamadıysa indirilen imaj bozuk değildir; silmeden dur (tekrar indirmek gerekmesin)
        Stop-Setup "Ubuntu SHA256 özet dosyasında imajın satırı bulunamadı: $UbuntuSumsUrl"
    }
    $actual = (Get-FileHash $rootfs -Algorithm SHA256).Hash
    if ($actual -ne $expected.Trim().ToUpper()) {
        Remove-Item $rootfs -Force
        Stop-Setup "Ubuntu imajının SHA256 özeti uyuşmadı (bozuk indirme?). Beklenen $expected, hesaplanan $actual. Kurulumu tekrar çalıştırın."
    }
    Ok 'Ubuntu imajı doğrulandı (SHA256)'
    New-Item -ItemType Directory -Force $WslInstallDir | Out-Null
    $code = Invoke-Native 'wsl.exe' @('--import', $Distro, $WslInstallDir, $rootfs, '--version', '2') -AllowFail
    if ($code -ne 0) {
        Stop-Setup ("WSL2 dağıtımı oluşturulamadı. En olası neden: sanal sunucuda iç içe sanallaştırma (nested virtualization) " +
                    "kapalı. WSL2 ve Docker için sağlayıcınızın bu sunucuda nested virtualization'ı açması gerekir. " +
                    "Ayrıntı için DEPLOY.md > 'Sanallaştırma' bölümüne bakın.")
    }
    Ok "$Distro dağıtımı oluşturuldu"
}
else { Ok "$Distro dağıtımı zaten var" }

# Docker kurulum script'ini Windows satır sonlarından arındırıp dağıtımda çalıştır
$wslScript = Join-Path $DataDir 'setup-docker.sh'
$content = [IO.File]::ReadAllText((Join-Path $PackageDir 'wsl\setup-docker.sh')) -replace "`r`n", "`n"
[IO.File]::WriteAllText($wslScript, $content, (New-Object Text.UTF8Encoding($false)))
[void](Invoke-Native 'wsl.exe' @('-d', $Distro, '-u', 'root', '--', 'bash', '/mnt/c/ProgramData/OnlineCompiler/setup-docker.sh'))
[void](Invoke-Native 'wsl.exe' @('--terminate', $Distro) -AllowFail)   # wsl.conf (systemd, /mnt/c izinleri) yeniden açılışta uygulanır
Ok 'Docker Engine kurulu ve yapılandırıldı'

# ---------------------------------------------------------------------------
Step 'Windows için docker.exe (komut satırı aracı)'
# ---------------------------------------------------------------------------
New-Item -ItemType Directory -Force $DockerCliDir, $ScriptsDir | Out-Null
if (-not (Test-Path (Join-Path $DockerCliDir 'docker.exe'))) {
    $zip = Join-Path $DownloadDir 'docker-cli.zip'
    Get-File $DockerCliUrl $zip
    $extract = Join-Path $DownloadDir 'docker-cli'
    Expand-Archive $zip $extract -Force
    Copy-Item (Join-Path $extract 'docker\docker.exe') $DockerCliDir -Force
}
# Yöneticinin komut satırında da "docker" çalışsın
[Environment]::SetEnvironmentVariable('DOCKER_HOST', $DockerHost, 'Machine')
$machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
if ($machinePath -notlike "*$DockerCliDir*") {
    [Environment]::SetEnvironmentVariable('Path', "$machinePath;$DockerCliDir", 'Machine')
}
$env:DOCKER_HOST = $DockerHost
$env:Path = "$DockerCliDir;$env:Path"
Ok "docker.exe: $DockerCliDir"

# ---------------------------------------------------------------------------
Step "Docker'ı açılışta başlatan görev"
# ---------------------------------------------------------------------------
Copy-Item (Join-Path $PackageDir 'scripts\*.ps1') $ScriptsDir -Force
$keepAlive = Join-Path $ScriptsDir 'Start-DockerWsl.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$keepAlive`""
$triggers = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogOn -User $answers.TaskUser))
$triggers[0].Delay = 'PT30S'   # ağ ve Hyper-V hazır olsun
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'OnlineCompiler-DockerWSL' -Action $action -Trigger $triggers -Settings $settings `
    -User $answers.TaskUser -Password (ConvertTo-Plain $answers.TaskPassword) -RunLevel Highest -Force | Out-Null
Start-ScheduledTask -TaskName 'OnlineCompiler-DockerWSL'

Info 'Docker motoru bekleniyor (en fazla 3 dakika)'
$deadline = (Get-Date).AddMinutes(3)
while (-not (Test-DockerReady)) {
    if ((Get-Date) -gt $deadline) {
        Stop-Setup ("Docker motoru $DockerHost adresinde cevap vermedi. Günlük: $LogDir\docker-wsl.log. " +
                    "Elle deneme: wsl -d $Distro -u root -- systemctl status docker")
    }
    Start-Sleep -Seconds 5
}
Ok "Docker motoru çalışıyor: $(& docker version --format '{{.Server.Version}}')"

# ---------------------------------------------------------------------------
Step 'SQL Server 2022 Express'
# ---------------------------------------------------------------------------
if (-not (Get-Service 'MSSQL$SQLEXPRESS' -ErrorAction SilentlyContinue)) {
    # 1) Tam paketi indir ve Microsoft imzasını doğrula
    $package = Join-Path $DownloadDir 'SQLEXPR_x64_ENU.exe'
    Get-File $SqlExpressUrl $package
    $signature = Get-AuthenticodeSignature $package
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
        Remove-Item $package -Force
        Stop-Setup "SQL Server Express paketinin imzası geçersiz ($($signature.Status)). Kurulumu tekrar çalıştırın."
    }

    # 2) Paketi klasöre aç (kendiliğinden açılan arşiv)
    $media = Join-Path $DownloadDir 'sqlexpr'
    if (-not (Test-Path (Join-Path $media 'setup.exe'))) {
        Info 'SQL Server Express paketi açılıyor'
        Remove-Item $media -Recurse -Force -ErrorAction SilentlyContinue
        $p = Start-Process $package -ArgumentList '/q', "/x:`"$media`"" -Wait -PassThru
        if (-not (Test-Path (Join-Path $media 'setup.exe'))) { Stop-Setup "SQL Server Express paketi açılamadı (çıkış kodu $($p.ExitCode))." }
    }

    # 3) Sessiz kurulum. /ENU: Türkçe Windows'ta İngilizce SQL Server kur (dil sorusu sorulmaz).
    #    Yalnızca veritabanı motoru; ağdan erişim kapalı (site aynı sunucudan "shared memory" ile bağlanır).
    #    Yöneticiler sysadmin olur (kurulum script'i ve yedek görevi Windows kimliğiyle bağlanır).
    Info 'SQL Server Express kuruluyor (5-15 dakika sürebilir)'
    $setupArgs = '/Q', '/ACTION=Install', '/ENU', '/IACCEPTSQLSERVERLICENSETERMS', '/SUPPRESSPRIVACYSTATEMENTNOTICE',
                 '/FEATURES=SQLEngine', '/INSTANCENAME=SQLEXPRESS', '/SQLSVCSTARTUPTYPE=Automatic',
                 '/SQLSYSADMINACCOUNTS="BUILTIN\Administrators"', '/TCPENABLED=0', '/NPENABLED=0', '/UPDATEENABLED=False'
    $p = Start-Process (Join-Path $media 'setup.exe') -ArgumentList $setupArgs -Wait -PassThru -NoNewWindow
    $sqlLog = 'C:\Program Files\Microsoft SQL Server\160\Setup Bootstrap\Log\Summary.txt'
    $serviceExists = [bool](Get-Service 'MSSQL$SQLEXPRESS' -ErrorAction SilentlyContinue)
    if ($p.ExitCode -eq 3010) {
        # 3010 = kuruldu ama yeniden başlatma öneriliyor; hizmet varsa devam edilebilir
        if (-not $serviceExists) { Request-Reboot 'SQL Server Express kurulumu yeniden başlatma istiyor.' }
        Warn 'SQL Server kurulumu yeniden başlatma önerdi; kurulum bitince sunucuyu bir kez yeniden başlatın.'
    }
    elseif ($p.ExitCode -ne 0 -or -not $serviceExists) {
        Stop-Setup "SQL Server Express kurulamadı (çıkış kodu $($p.ExitCode)). Özet günlük: $sqlLog"
    }
    Remove-Item $media -Recurse -Force -ErrorAction SilentlyContinue
}
Set-Service 'MSSQL$SQLEXPRESS' -StartupType Automatic
Start-Service 'MSSQL$SQLEXPRESS'
Ok 'SQL Server Express çalışıyor'

$masterCs = "Data Source=$SqlInstance;Initial Catalog=master;Integrated Security=True;Encrypt=False"
$dbCs = "Data Source=$SqlInstance;Initial Catalog=$Database;Integrated Security=True;Encrypt=False"
Invoke-SqlFile $masterCs (Join-Path $PackageDir 'Database\01_create.sql')
Invoke-SqlFile $masterCs (Join-Path $PackageDir 'Database\02_seed.sql')
Ok 'Veritabanı tabloları ve başlangıç verileri hazır'

# ---------------------------------------------------------------------------
Step 'IIS uygulama havuzu ve site dosyaları'
# ---------------------------------------------------------------------------
Import-Module WebAdministration
if (-not (Test-Path "IIS:\AppPools\$AppPool")) { New-WebAppPool -Name $AppPool | Out-Null }
$poolPath = "IIS:\AppPools\$AppPool"
Set-ItemProperty $poolPath -Name managedRuntimeVersion -Value 'v4.0'
Set-ItemProperty $poolPath -Name managedPipelineMode -Value 'Integrated'
Set-ItemProperty $poolPath -Name startMode -Value 'AlwaysRunning'                 # sunucu açılınca hemen başlasın
Set-ItemProperty $poolPath -Name processModel.loadUserProfile -Value $true          # geçici klasörler / DPAPI için
Set-ItemProperty $poolPath -Name processModel.idleTimeout -Value ([TimeSpan]::Zero) # boşta kapanmasın (bellekteki sınırlar korunur)
Set-ItemProperty $poolPath -Name recycling.periodicRestart.time -Value ([TimeSpan]::Zero)
Clear-ItemProperty $poolPath -Name recycling.periodicRestart.schedule
New-ItemProperty $poolPath -Name recycling.periodicRestart.schedule -Value @{ value = '04:30:00' } | Out-Null   # her gece 04:30'da tazele
Ok "Uygulama havuzu: $AppPool"

# Site dosyaları: App_Data (günlükler) ve Secrets.config korunur
New-Item -ItemType Directory -Force $SiteDir, $WorkDir, $BackupDir | Out-Null
if (Test-Path "IIS:\Sites\$SiteName") { Stop-WebAppPool -Name $AppPool -ErrorAction SilentlyContinue; Start-Sleep 3 }
& robocopy.exe (Join-Path $PackageDir 'site') $SiteDir /MIR /XD App_Data /XF Secrets.config /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Stop-Setup "Site dosyaları kopyalanamadı (robocopy $LASTEXITCODE)." }
New-Item -ItemType Directory -Force (Join-Path $SiteDir 'App_Data\Logs') | Out-Null

# Docker imaj tanımları (aylık güncelleme görevi kullanır)
& robocopy.exe (Join-Path $PackageDir 'docker') $ImagesDir /MIR /XD __pycache__ /NFL /NDL /NJH /NJS /NP | Out-Null

# Gizli ayarlar: Secrets.config (yalnızca yöneticiler, SYSTEM ve uygulama havuzu okuyabilir).
# Dosya varsa içeriğine DOKUNULMAZ (-Reconfigure dahil): yalnızca okunup kontrol edilir. Değiştirmek için dosyayı elle
# düzenleyip uygulama havuzunu yeniden başlatın. Baştan oluşturmak için dosyayı silip kurulumu tekrar çalıştırın.
$secretKeys = 'GeminiApiKey', 'TurnstileSecret', 'GoogleClientId', 'GoogleClientSecret',
              'SmtpHost', 'SmtpPort', 'SmtpUser', 'SmtpPassword', 'SmtpFrom', 'SmtpEnableSsl'
if (-not (Test-Path $secretsPath)) {
    # Yalnızca ilk kurulumda (veya dosya silindiyse): yukarıda sorulan cevaplardan oluştur
    $secretValues = [ordered]@{
        GeminiApiKey       = ConvertTo-Plain $secretAnswers.GeminiKey
        TurnstileSecret    = ConvertTo-Plain $secretAnswers.TurnstileSecret
        GoogleClientId     = [string]$secretAnswers.GoogleClientId
        GoogleClientSecret = ConvertTo-Plain $secretAnswers.GoogleClientSecret
        SmtpHost           = [string]$secretAnswers.SmtpHost
        SmtpPort           = [string]$secretAnswers.SmtpPort
        SmtpUser           = [string]$secretAnswers.SmtpUser
        SmtpPassword       = ConvertTo-Plain $secretAnswers.SmtpPassword
        SmtpFrom           = [string]$secretAnswers.SmtpFrom
        SmtpEnableSsl      = [string]$secretAnswers.SmtpEnableSsl
    }
    $esc = { param($s) [Security.SecurityElement]::Escape($s) }
    $lines = foreach ($key in $secretKeys) { "  <add key=`"$key`" value=`"$(& $esc $secretValues[$key])`" />" }
    $secrets = "<?xml version=`"1.0`" encoding=`"utf-8`"?>`r`n" +
               "<!-- Online Compiler gizli ayarları. Kurulum bu dosyayı yalnızca yoksa oluşturur, sonra hiç değiştirmez. -->`r`n" +
               "<!-- Elle düzenledikten sonra uygulama havuzunu yeniden başlatın. Kimseyle paylaşmayın. -->`r`n" +
               "<appSettings>`r`n" + ($lines -join "`r`n") + "`r`n</appSettings>`r`n"
    [IO.File]::WriteAllText($secretsPath, $secrets, (New-Object Text.UTF8Encoding($false)))
    Ok "Secrets.config oluşturuldu: $secretsPath"
}
else { Ok "Secrets.config var, değiştirilmedi: $secretsPath" }

# Kontrol (yalnızca okuma): dosya bozuksa, anahtar eksikse veya SMTP ayarı sorunluysa uyar
$finalSecrets = @{}
try {
    foreach ($node in ([xml][IO.File]::ReadAllText($secretsPath, [Text.Encoding]::UTF8)).appSettings.add) { $finalSecrets[$node.key] = [string]$node.value }
}
catch { Warn "Secrets.config okunamadı (XML bozuk olabilir): $($_.Exception.Message). Site açılmayabilir; dosyayı düzeltin." }
$missingKeys = @($secretKeys | Where-Object { -not $finalSecrets.ContainsKey($_) })
if ($finalSecrets.Count -gt 0 -and $missingKeys.Count -gt 0) {
    Warn "Secrets.config'te olmayan ayarlar: $($missingKeys -join ', '). Gerekirse elle ekleyin (örnek: Secrets.config.example)."
}
if (-not $finalSecrets['SmtpHost'] -or -not $finalSecrets['SmtpFrom']) {
    Warn "SMTP ayarlı değil: e-posta doğrulama kodları gönderilemez. $secretsPath dosyasında SmtpHost ve SmtpFrom'u doldurun."
}
else {
    Ok "E-posta gönderimi: $($finalSecrets['SmtpHost']):$($finalSecrets['SmtpPort']) (STARTTLS: $($finalSecrets['SmtpEnableSsl']))"
    if ($finalSecrets['SmtpPort'] -eq '465') { Warn 'SmtpPort 465: SmtpClient doğrudan SSL desteklemez, 587 + STARTTLS kullanın.' }
    if ($finalSecrets['SmtpEnableSsl'] -eq 'false') { Warn 'SmtpEnableSsl=false: çoğu sunucu şifresiz bağlantıda giriş kabul etmez.' }
}

# Sunucuya özel ayarlar web.config'e: eşzamanlı konteyner sayısı (CPU'ya göre) ve aydınlatma metni bilgileri
$maxRuns = [math]::Max(3, [math]::Min(8, [math]::Floor($cores / 2)))
$webConfigPath = Join-Path $SiteDir 'Web.config'
[xml]$webConfig = Get-Content $webConfigPath -Raw -Encoding UTF8
Set-AppSetting $webConfig 'MaxConcurrentRuns' "$maxRuns"
Set-AppSetting $webConfig 'PrivacyOwner' $answers.PrivacyOwner
Set-AppSetting $webConfig 'PrivacyContact' $answers.PrivacyContact
# Google girişinin dönüş adresi: Cloudflare arkasında isteğin adresinden üretmek yerine sabit (Console'dakiyle aynı)
Set-AppSetting $webConfig 'GoogleRedirectUri' "https://$Domain/GoogleLogin.ashx"
$webConfig.Save($webConfigPath)
Info "Aynı anda en fazla $maxRuns konteyner (MaxConcurrentRuns)"

# Dosya izinleri
Grant-Access $SiteDir $AppPoolUser 'ReadAndExecute'
Grant-Access (Join-Path $SiteDir 'App_Data') $AppPoolUser 'Modify'
Grant-Access $WorkDir $AppPoolUser 'Modify'
$acl = Get-Acl $secretsPath
$acl.SetAccessRuleProtection($true, $false)
foreach ($who in 'BUILTIN\Administrators', 'NT AUTHORITY\SYSTEM') {
    $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($who, 'FullControl', 'Allow')))
}
$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($AppPoolUser, 'Read', 'Allow')))
Set-Acl $secretsPath $acl
Ok 'Site dosyaları, gizli ayarlar ve izinler hazır'

# ---------------------------------------------------------------------------
Step 'Veritabanı yetkileri'
# ---------------------------------------------------------------------------
# Uygulama havuzu yalnızca okuma/yazma yapabilir; SYSTEM (gece yedeği) yedek alabilir
$grant = @"
IF SUSER_ID(N'$AppPoolUser') IS NULL CREATE LOGIN [$AppPoolUser] FROM WINDOWS;
USE [$Database];
IF USER_ID(N'$AppPoolUser') IS NULL CREATE USER [$AppPoolUser] FOR LOGIN [$AppPoolUser];
ALTER ROLE db_datareader ADD MEMBER [$AppPoolUser];
ALTER ROLE db_datawriter ADD MEMBER [$AppPoolUser];
IF SUSER_ID(N'NT AUTHORITY\SYSTEM') IS NULL CREATE LOGIN [NT AUTHORITY\SYSTEM] FROM WINDOWS;
IF USER_ID(N'NT AUTHORITY\SYSTEM') IS NULL CREATE USER [NT AUTHORITY\SYSTEM] FOR LOGIN [NT AUTHORITY\SYSTEM];
ALTER ROLE db_backupoperator ADD MEMBER [NT AUTHORITY\SYSTEM];
"@
[void](Invoke-Sql $masterCs $grant)
# SQL Server hizmeti yedek klasörüne yazabilsin
Grant-Access $BackupDir 'NT Service\MSSQL$SQLEXPRESS' 'Modify'
Ok "${AppPoolUser}: db_datareader + db_datawriter"

# ---------------------------------------------------------------------------
Step 'IIS sitesi'
# ---------------------------------------------------------------------------
if (Get-Website -Name 'Default Web Site' -ErrorAction SilentlyContinue) {
    Stop-Website -Name 'Default Web Site' -ErrorAction SilentlyContinue
    Set-ItemProperty 'IIS:\Sites\Default Web Site' -Name serverAutoStart -Value $false
}
if (-not (Get-Website -Name $SiteName -ErrorAction SilentlyContinue)) {
    New-Website -Name $SiteName -PhysicalPath $SiteDir -ApplicationPool $AppPool -HostHeader $Domain -Port 80 | Out-Null
}
Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $SiteDir
Set-ItemProperty "IIS:\Sites\$SiteName" -Name applicationPool -Value $AppPool
Set-ItemProperty "IIS:\Sites\$SiteName" -Name applicationDefaults.preloadEnabled -Value $true
Start-WebAppPool -Name $AppPool -ErrorAction SilentlyContinue
Start-Website -Name $SiteName -ErrorAction SilentlyContinue
Ok "Site: $SiteName (http://$Domain, HTTPS bir sonraki adımda)"

# ---------------------------------------------------------------------------
Step "Let's Encrypt sertifikası (Cloudflare DNS doğrulaması)"
# ---------------------------------------------------------------------------
[Environment]::SetEnvironmentVariable('POSHACME_HOME', 'C:\ProgramData\Posh-ACME', 'Machine')
$env:POSHACME_HOME = 'C:\ProgramData\Posh-ACME'
New-Item -ItemType Directory -Force $env:POSHACME_HOME | Out-Null
if (-not (Get-Module -ListAvailable Posh-ACME)) {
    Info 'Posh-ACME modülü kuruluyor (PowerShell Gallery)'
    Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Force -Scope AllUsers | Out-Null
    Set-PSRepository -Name PSGallery -InstallationPolicy Trusted
    Install-Module Posh-ACME -Scope AllUsers -Force
}
Import-Module Posh-ACME
Set-PAServer LE_PROD
if (-not (Get-PAAccount)) {
    New-PAAccount -Contact $answers.Email -AcceptTOS | Out-Null
}
# Eklenti bilgileri (Cloudflare token) başka kullanıcı / görev tarafından da çözülebilsin
Set-PAAccount -UseAltPluginEncryption | Out-Null

$cert = Get-PACertificate -MainDomain $Domain -ErrorAction SilentlyContinue
if (-not $cert -or $cert.NotAfter -lt (Get-Date).AddDays(30)) {
    Info 'Sertifika isteniyor (DNS kaydının yayılması 1-2 dakika sürebilir)'
    $cert = New-PACertificate $Domain -Plugin Cloudflare -PluginArgs @{ CFToken = $answers.CloudflareToken } -AcceptTOS -Force
}
elseif ($Reconfigure -and (Get-PAOrder -MainDomain $Domain -ErrorAction SilentlyContinue)) {
    # Sertifika hâlâ geçerliyken token yenilendiyse Posh-ACME kaydını da güncelle
    Set-PAOrder -MainDomain $Domain -Plugin Cloudflare -PluginArgs @{ CFToken = $answers.CloudflareToken } | Out-Null
}
if (-not $cert) { Stop-Setup "Sertifika alınamadı. Cloudflare API token'ının izinlerini (Zone > DNS > Edit) kontrol edin." }
Install-PACertificate -PACertificate $cert -StoreLocation LocalMachine -StoreName My

$https = Get-WebBinding -Name $SiteName -Protocol https -HostHeader $Domain
if (-not $https) {
    New-WebBinding -Name $SiteName -Protocol https -Port 443 -HostHeader $Domain -SslFlags 1 | Out-Null   # SNI
    $https = Get-WebBinding -Name $SiteName -Protocol https -HostHeader $Domain
}
if ($https.certificateHash -ne $cert.Thumbprint) {
    if ($https.certificateHash) {
        try { $https.RemoveSslCertificate() } catch { }
    }
    $https.AddSslCertificate($cert.Thumbprint, 'My')
}
Ok "Sertifika: $($cert.Subject), bitiş $($cert.NotAfter.ToString('d'))"

# ---------------------------------------------------------------------------
Step 'Güvenlik duvarı ve Defender'
# ---------------------------------------------------------------------------
$ranges = @()
try {
    $ranges += ((Get-WebText 'https://www.cloudflare.com/ips-v4') -split "`n") | Where-Object { $_.Trim() }
    $ranges += ((Get-WebText 'https://www.cloudflare.com/ips-v6') -split "`n") | Where-Object { $_.Trim() }
}
catch { $ranges = @() }
if ($ranges.Count -lt 10) { $ranges = $CloudflareFallback; Warn 'Cloudflare IP listesi indirilemedi; yerleşik liste kullanıldı.' }
$ranges = $ranges | ForEach-Object { $_.Trim() }

# IIS'in "herkese açık" varsayılan kurallarını kapat; 80/443 yalnızca Cloudflare'dan
# (Kural adları sabittir; görünen adlar Windows diline göre değişir)
Get-NetFirewallRule -Name 'IIS-WebServerRole-HTTP-In-TCP', 'IIS-WebServerRole-HTTPS-In-TCP', 'IIS-WebServerRole-QUIC-In-UDP' -ErrorAction SilentlyContinue |
    Disable-NetFirewallRule
Remove-NetFirewallRule -Name 'OnlineCompiler-Web-Cloudflare', 'OnlineCompiler-Block-DockerApi' -ErrorAction SilentlyContinue
New-NetFirewallRule -Name 'OnlineCompiler-Web-Cloudflare' -DisplayName 'Online Compiler: HTTP/HTTPS yalnızca Cloudflare' `
    -Direction Inbound -Protocol TCP -LocalPort 80, 443 -RemoteAddress $ranges -Action Allow | Out-Null
# Loopback (127.0.0.0/8 ve ::1) hariç tüm dış adreslerden 2375'i kapat (aksi halde WSL2 localhostForwarding de engellenebilir)
$nonLoopback = '0.0.0.0-126.255.255.255', '128.0.0.0-255.255.255.255', '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'
New-NetFirewallRule -Name 'OnlineCompiler-Block-DockerApi' -DisplayName 'Online Compiler: Docker API (2375) dışarıya kapalı' `
    -Direction Inbound -Protocol TCP -LocalPort 2375 -RemoteAddress $nonLoopback -Action Block | Out-Null
Ok "80/443 yalnızca Cloudflare'ın $($ranges.Count) IP aralığından açık; 2375 kapalı"

if (Get-Command Add-MpPreference -ErrorAction SilentlyContinue) {
    try {
        Add-MpPreference -ExclusionPath $WorkDir
        Ok "Defender: $WorkDir taramadan hariç (kullanıcı kodu antivirüse takılmasın)"
    }
    catch { Warn "Defender istisnası eklenemedi: $($_.Exception.Message)" }
}

# ---------------------------------------------------------------------------
Step 'Dil imajları'
# ---------------------------------------------------------------------------
if ($SkipImages) { Info 'Atlandı (-SkipImages)' }
else {
    Info 'Build ediliyor; ilk kurulumda 10-20 dakika sürebilir'
    & (Join-Path $ImagesDir 'build-images.ps1')
    Ok 'İmajlar hazır'
}

# Konteyner ↔ klasör testi: WSL'deki Docker, C:\OcWork'teki dosyayı /mnt/c/OcWork üzerinden okuyup /out'a yazabiliyor mu?
$testDir = Join-Path $WorkDir 'kurulum-testi'
Remove-Item $testDir -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force (Join-Path $testDir 'code'), (Join-Path $testDir 'out') | Out-Null
Set-Content (Join-Path $testDir 'code\main.py') "open('/out/ok.txt','w').write('ok'); print('Merhaba Dünya')" -Encoding UTF8
$linuxTest = '/mnt/c/OcWork/kurulum-testi'
$output = & {
    $ErrorActionPreference = 'Continue'
    # -i: CodeRunner gibi stdin'i bağla. Bu sunucuda (docker.exe → WSL'deki motor, tcp) -i olmadan çıktı boş geliyor.
    $null | & docker run --rm -i --network none --read-only --user 10001:10001 --pull never `
        --mount "type=bind,source=$linuxTest/code,target=/code,readonly" --mount "type=bind,source=$linuxTest/out,target=/out" `
        onlinecompiler-python python /code/main.py 2>&1 | ForEach-Object { "$_" }
}
if (-not (Test-Path (Join-Path $testDir 'out\ok.txt'))) {
    Stop-Setup "Konteyner ↔ klasör testi başarısız: $output"
}
Remove-Item $testDir -Recurse -Force -ErrorAction SilentlyContinue
Ok "Konteyner testi geçti: $output"

# ---------------------------------------------------------------------------
Step 'Bakım görevleri'
# ---------------------------------------------------------------------------
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 3)
function Register-PsTask($name, $scriptName, $trigger, [switch]$AsSystem) {
    $a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $ScriptsDir $scriptName)`""
    if ($AsSystem) {
        Register-ScheduledTask -TaskName $name -Action $a -Trigger $trigger -Settings $taskSettings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
    }
    else {
        Register-ScheduledTask -TaskName $name -Action $a -Trigger $trigger -Settings $taskSettings `
            -User $answers.TaskUser -Password (ConvertTo-Plain $answers.TaskPassword) -RunLevel Highest -Force | Out-Null
    }
}
Register-PsTask 'OnlineCompiler-Backup' 'Backup-Database.ps1' (New-ScheduledTaskTrigger -Daily -At '03:00') -AsSystem
Register-PsTask 'OnlineCompiler-Certificate' 'Renew-Certificate.ps1' (New-ScheduledTaskTrigger -Daily -At '03:30')
Register-PsTask 'OnlineCompiler-ImageUpdate' 'Update-DockerImages.ps1' (New-ScheduledTaskTrigger -Weekly -WeeksInterval 4 -DaysOfWeek Sunday -At '04:00')
Start-ScheduledTask -TaskName 'OnlineCompiler-Backup'
Ok 'Gece yedeği (03:00, 14 gün), sertifika yenileme (03:30), imaj güncelleme (4 haftada bir, Pazar 04:00)'

# ---------------------------------------------------------------------------
Step 'Son kontrol'
# ---------------------------------------------------------------------------
Restart-WebAppPool -Name $AppPool
Start-Sleep -Seconds 5
$health = & curl.exe -sS --max-time 90 --resolve "${Domain}:443:127.0.0.1" "https://$Domain/Health.ashx" 2>&1
Info "Sağlık: $health"
if ($health -notmatch '"status":"ok"') {
    Warn "Sağlık kontrolü 'ok' dönmedi. Günlük: $SiteDir\App_Data\Logs"
}
else { Ok 'Site, veritabanı, Docker ve disk sağlıklı' }

Write-Host ''
Write-Host '============================================================================' -ForegroundColor Green
Write-Host ' Kurulum tamamlandı.' -ForegroundColor Green
Write-Host '============================================================================' -ForegroundColor Green
Write-Host @"

 Cloudflare panelinde yapılacaklar (bir kez, DEPLOY.md'de ayrıntılı):
   1. DNS: "compiler" A kaydı → bu sunucunun genel IP adresi, Proxy durumu: Proxied (turuncu bulut)
   2. SSL/TLS → Overview: "Full (strict)"
   3. SSL/TLS → Edge Certificates: "Always Use HTTPS" açık
   4. Network: WebSockets açık (varsayılan açık)
   5. Turnstile → sitenizin "Hostname" listesinde $Domain olmalı

 Sonra tarayıcıdan: https://$Domain

 Sunucu yeniden başladığında Docker'ın kendiliğinden açıldığını bir kez deneyin:
   yeniden başlatın, oturum AÇMADAN 2-3 dakika bekleyin, https://$Domain/Health.ashx "docker":"ok" göstermeli.
   Göstermiyorsa DEPLOY.md > "Sorun giderme: Docker açılışta başlamıyor" bölümüne bakın.

 Günlükler: $LogDir ve $SiteDir\App_Data\Logs
 Kurulum günlüğü: $transcript
"@
Stop-Transcript | Out-Null
exit 0
