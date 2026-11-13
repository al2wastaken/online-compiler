# Online Compiler - SMTP test e-postası. Secrets.config'teki SMTP ayarlarıyla, sitenin kullandığı yöntemle
# (System.Net.Mail.SmtpClient + Message-ID ve Auto-Submitted başlıkları, quoted-printable gövde, gönderen adı yoksa
# "Online Compiler"; Security/Mailer.cs ile aynı) bir test e-postası gönderir.
# Python veya ek kütüphane gerekmez; sunucuda Windows PowerShell 5.1 ile çalışır.
#
# Kullanım (yönetici PowerShell; Secrets.config'i yalnızca yöneticiler okuyabilir):
#   powershell -ExecutionPolicy Bypass -File Send-TestEmail.ps1 -To adres@gmail.com
#   powershell -ExecutionPolicy Bypass -File Send-TestEmail.ps1 -To adres@gmail.com -SecretsPath D:\baska\Secrets.config
#
# Adımlar: 1) ayarları okur ve gösterir (şifre gizli)  2) SMTP sunucusuna TCP bağlantısı dener
#          3) e-postayı gönderir. Hata olursa iç hatalarıyla birlikte tam metni yazar.
# "Gönderildi" yalnızca SMTP sunucusunun postayı kabul ettiğini gösterir; Gmail'e teslim ayrı bir adımdır
# (spam klasörüne ve gönderen posta kutusundaki geri dönüş postalarına bakın).

param(
    [Parameter(Mandatory = $true)][string]$To,
    [string]$SecretsPath = 'C:\inetpub\OnlineCompiler\Secrets.config'
)

$ErrorActionPreference = 'Stop'

function Write-Step($text) { Write-Host ''; Write-Host "==> $text" -ForegroundColor Cyan }
function Write-Ok($text) { Write-Host "    [TAMAM] $text" -ForegroundColor Green }
function Write-Fail($text) { Write-Host "    [HATA] $text" -ForegroundColor Red }

# --- 1) Ayarlar ---------------------------------------------------------------------------------------------
Write-Step "Ayarlar okunuyor: $SecretsPath"
if (-not (Test-Path $SecretsPath)) { Write-Fail 'Secrets.config bulunamadı. -SecretsPath ile yolu verin.'; exit 1 }
try { [xml]$xml = Get-Content -Path $SecretsPath -Raw -Encoding UTF8 }
catch { Write-Fail "Dosya okunamadı (yönetici olarak çalıştırdınız mı?): $($_.Exception.Message)"; exit 1 }

$settings = @{}
foreach ($node in $xml.appSettings.add) { $settings[$node.key] = ([string]$node.value).Trim() }
function Get-Setting($key) { if ($settings.ContainsKey($key) -and $settings[$key] -ne '') { $settings[$key] } else { $null } }

$smtpHost = Get-Setting 'SmtpHost'
$smtpFrom = Get-Setting 'SmtpFrom'
$smtpUser = Get-Setting 'SmtpUser'
$smtpPassword = Get-Setting 'SmtpPassword'
$port = 0
if (-not [int]::TryParse([string](Get-Setting 'SmtpPort'), [ref]$port) -or $port -le 0) { $port = 587 }   # Mailer.cs ile aynı varsayılan
$enableSsl = (Get-Setting 'SmtpEnableSsl') -eq $null -or (Get-Setting 'SmtpEnableSsl').ToLowerInvariant() -ne 'false'

Write-Host "    SmtpHost      : $smtpHost"
Write-Host "    SmtpPort      : $port"
Write-Host "    SmtpEnableSsl : $enableSsl (STARTTLS)"
Write-Host "    SmtpUser      : $smtpUser"
Write-Host ("    SmtpPassword  : " + $(if ($smtpPassword) { "(dolu, $($smtpPassword.Length) karakter)" } else { '(boş)' }))
Write-Host "    SmtpFrom      : $smtpFrom"
Write-Host "    Alıcı         : $To"

if (-not $smtpHost -or -not $smtpFrom) { Write-Fail 'SmtpHost veya SmtpFrom boş: site e-posta gönderemez.'; exit 1 }
if ($port -eq 465) { Write-Host '    [UYARI] 465 (doğrudan SSL) SmtpClient ile çalışmaz; 587 + STARTTLS kullanın.' -ForegroundColor Yellow }
if ($smtpUser -and -not $smtpPassword) { Write-Host '    [UYARI] Kullanıcı adı var ama şifre boş.' -ForegroundColor Yellow }

# --- 2) Bağlantı ---------------------------------------------------------------------------------------------
Write-Step "SMTP sunucusuna bağlanılıyor: ${smtpHost}:$port"
$tcp = New-Object Net.Sockets.TcpClient
try {
    $connect = $tcp.BeginConnect($smtpHost, $port, $null, $null)
    if (-not $connect.AsyncWaitHandle.WaitOne(10000)) { throw 'Bağlantı 10 saniyede kurulamadı (port kapalı veya güvenlik duvarı engelliyor).' }
    $tcp.EndConnect($connect)
    if ($port -ne 465) {
        $stream = $tcp.GetStream(); $stream.ReadTimeout = 10000
        $greeting = (New-Object IO.StreamReader($stream)).ReadLine()
        Write-Ok "Sunucu yanıtı: $greeting"
    }
    else { Write-Ok 'Bağlantı kuruldu (465: karşılama TLS içinde olduğu için okunmadı).' }
}
catch { Write-Fail $(if ($_.Exception.InnerException) { $_.Exception.InnerException.Message } else { $_.Exception.Message }); exit 1 }
finally { $tcp.Close() }

# --- 3) Gönderim ---------------------------------------------------------------------------------------------
Write-Step 'Test e-postası gönderiliyor'
# Site (.NET 4.8, httpRuntime 4.8) işletim sisteminin TLS sürümlerini kullanır; PowerShell 5.1 eski varsayılanlarla
# başlayabildiği için TLS 1.2 (ve destekleniyorsa 1.3) açıkça seçilir.
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]12288 }
catch { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }

$message = $null; $client = $null
try {
    $from = New-Object Net.Mail.MailAddress($smtpFrom)
    if ([string]::IsNullOrWhiteSpace($from.DisplayName)) { $from = New-Object Net.Mail.MailAddress($from.Address, 'Online Compiler') }
    $message = New-Object Net.Mail.MailMessage($from, (New-Object Net.Mail.MailAddress($To)))
    $messageId = '<' + [Guid]::NewGuid().ToString('N') + '@' + $from.Host + '>'
    $message.Headers.Add('Message-ID', $messageId)
    $message.Headers.Add('Auto-Submitted', 'auto-generated')
    $message.BodyTransferEncoding = [Net.Mime.TransferEncoding]::QuotedPrintable
    $message.Subject = 'Online Compiler SMTP testi'
    $message.Body = "Merhaba,`r`n`r`nBu e-posta Online Compiler sunucusundaki SMTP ayarlarını denemek için gönderildi.`r`n" +
                    "Gönderim zamanı: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`r`nSunucu: $env:COMPUTERNAME`r`n"
    $message.SubjectEncoding = [Text.Encoding]::UTF8
    $message.BodyEncoding = [Text.Encoding]::UTF8
    $message.IsBodyHtml = $false

    $client = New-Object Net.Mail.SmtpClient($smtpHost, $port)
    $client.EnableSsl = $enableSsl
    $client.DeliveryMethod = [Net.Mail.SmtpDeliveryMethod]::Network
    $client.Timeout = 15000
    if ($smtpUser) {
        $client.UseDefaultCredentials = $false
        $client.Credentials = New-Object Net.NetworkCredential($smtpUser, [string]$smtpPassword)
    }

    $started = Get-Date
    $client.Send($message)
    Write-Ok ("SMTP sunucusu postayı kabul etti ({0:N1} sn)." -f ((Get-Date) - $started).TotalSeconds)
    Write-Host "    Message-ID: $messageId"
    Write-Host ''
    Write-Host "    $To gelen kutusuna ve spam klasörüne bakın (Gmail araması: in:anywhere subject:`"SMTP testi`")."
    Write-Host '    Gelmezse sunucu yöneticisine yukarıdaki Message-ID ve gönderim saatini iletin; posta günlüğünde bununla bulunur.'
    exit 0
}
catch {
    Write-Fail 'Gönderilemedi. Hata zinciri:'
    $ex = $_.Exception
    # PowerShell'in kendi sarmalayıcısını (MethodInvocationException) atla, asıl hatadan başla
    if ($ex -is [Management.Automation.MethodInvocationException] -and $ex.InnerException) { $ex = $ex.InnerException }
    while ($ex) {
        $line = "      - $($ex.GetType().FullName): $($ex.Message)"
        if ($ex -is [Net.Mail.SmtpException]) { $line += " (StatusCode: $($ex.StatusCode))" }
        Write-Host $line -ForegroundColor Red
        $ex = $ex.InnerException
    }
    Write-Host ''
    Write-Host '    İpuçları: "5.7.x Authentication" = kullanıcı adı/şifre yanlış; "remote certificate is invalid" = sertifika adı' -ForegroundColor Yellow
    Write-Host '    SmtpHost ile eşleşmiyor; "timed out" = port kapalı veya 465 kullanılıyor; "5.7.1 ... sender" = SmtpFrom ile' -ForegroundColor Yellow
    Write-Host '    SmtpUser farklı alan adında.' -ForegroundColor Yellow
    exit 1
}
finally {
    if ($message) { $message.Dispose() }
    if ($client) { $client.Dispose() }
}
