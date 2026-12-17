<#
.SYNOPSIS
    Eski Windows/SQL Server OnlineCompilerDb veritabanını JSON olarak dışa aktarır.
    Çıktı dosyası yeni Linux sunucusunda "pnpm --filter @oc/server db:import-legacy <dosya.json>" ile içeri alınır.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File deploy\export-sqlserver.ps1 -OutputPath C:\Temp\oc-export.json
#>
param(
    [string]$ConnectionString = 'Server=.\SQLEXPRESS;Database=OnlineCompilerDb;Integrated Security=True;TrustServerCertificate=True;',
    [string]$OutputPath = '.\onlinecompiler-export.json',
    [int]$AiUsageDays = 90
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Read-Query {
    param(
        [System.Data.SqlClient.SqlConnection]$Conn,
        [string]$Sql,
        [scriptblock]$Map
    )
    $cmd = $Conn.CreateCommand()
    $cmd.CommandText = $Sql
    $cmd.CommandTimeout = 120
    $reader = $cmd.ExecuteReader()
    $items = New-Object System.Collections.Generic.List[object]
    try {
        while ($reader.Read()) {
            $items.Add((& $Map $reader))
        }
    } finally {
        $reader.Close()
    }
    return ,$items.ToArray()
}

function Table-Exists {
    param([System.Data.SqlClient.SqlConnection]$Conn, [string]$Name)
    $cmd = $Conn.CreateCommand()
    $cmd.CommandText = "SELECT CASE WHEN OBJECT_ID(@name, N'U') IS NULL THEN 0 ELSE 1 END"
    [void]$cmd.Parameters.AddWithValue('@name', $Name)
    return ([int]$cmd.ExecuteScalar()) -eq 1
}

function Get-NullableString($r, [int]$i) {
    if ($r.IsDBNull($i)) { return $null }
    return $r.GetString($i)
}

function Get-NullableInt($r, [int]$i) {
    if ($r.IsDBNull($i)) { return $null }
    return [int]$r.GetValue($i)
}

function Get-NullableBool($r, [int]$i) {
    if ($r.IsDBNull($i)) { return $null }
    return [bool]$r.GetValue($i)
}

function Format-Utc($dt) {
    return ([DateTime]::SpecifyKind([DateTime]$dt, [DateTimeKind]::Utc)).ToString('o')
}

$conn = New-Object System.Data.SqlClient.SqlConnection $ConnectionString
$conn.Open()
try {
    Write-Host 'SQL Server baglantisi acildi, tablolar okunuyor...'

    $languages = Read-Query $conn 'SELECT Id, Ad FROM dbo.Languages ORDER BY Id' {
        param($r)
        @{ id = $r.GetInt32(0); name = $r.GetString(1) }
    }

    $users = Read-Query $conn 'SELECT Id, KullaniciAdi, SifreHash, SifreSalt, Iterasyon, Eposta, EpostaDogrulandi, GoogleSub, GoogleEposta, Tema, KayitTarihi FROM dbo.Users ORDER BY Id' {
        param($r)
        @{
            id                 = $r.GetInt32(0)
            username           = $r.GetString(1)
            passwordHashBase64 = [Convert]::ToBase64String([byte[]]$r.GetValue(2))
            passwordSaltBase64 = [Convert]::ToBase64String([byte[]]$r.GetValue(3))
            iterations         = $r.GetInt32(4)
            email              = Get-NullableString $r 5
            emailVerified      = [bool]$r.GetValue(6)
            googleSub          = Get-NullableString $r 7
            googleEmail        = Get-NullableString $r 8
            theme              = Get-NullableString $r 9
            createdAt          = Format-Utc $r.GetDateTime(10)
        }
    }

    $workspaces = Read-Query $conn 'SELECT Id, UserId, LanguageId, Ad, AktifDosya, OlusturmaTarihi, GuncellemeTarihi FROM dbo.Workspaces ORDER BY Id' {
        param($r)
        @{
            id         = $r.GetInt32(0)
            userId     = $r.GetInt32(1)
            languageId = $r.GetInt32(2)
            name       = $r.GetString(3)
            activeFile = Get-NullableString $r 4
            createdAt  = Format-Utc $r.GetDateTime(5)
            updatedAt  = Format-Utc $r.GetDateTime(6)
        }
    }

    $workspaceFiles = Read-Query $conn 'SELECT Id, WorkspaceId, DosyaAdi, Icerik, SiraNo FROM dbo.WorkspaceFiles ORDER BY Id' {
        param($r)
        @{
            id          = $r.GetInt32(0)
            workspaceId = $r.GetInt32(1)
            name        = $r.GetString(2)
            content     = $r.GetString(3)
            sortOrder   = $r.GetInt32(4)
        }
    }

    $aiConversations = @()
    if (Table-Exists $conn 'dbo.AiSohbetler') {
        $aiConversations = Read-Query $conn 'SELECT Id, WorkspaceId, Baslik, OlusturmaTarihi, GuncellemeTarihi FROM dbo.AiSohbetler ORDER BY Id' {
            param($r)
            @{
                id          = [string]$r.GetInt64(0)
                workspaceId = $r.GetInt32(1)
                title       = $r.GetString(2)
                createdAt   = Format-Utc $r.GetDateTime(3)
                updatedAt   = Format-Utc $r.GetDateTime(4)
            }
        }
    }

    $aiMessages = @()
    if (Table-Exists $conn 'dbo.AiMesajlar') {
        $aiMessages = Read-Query $conn 'SELECT Id, SohbetId, Rol, Metin, Dusunce, Adimlar, Degisiklikler, Uygulandi, Model, GirdiToken, CiktiToken, DusunceToken, Birim, Tarih FROM dbo.AiMesajlar ORDER BY Id' {
            param($r)
            @{
                id             = [string]$r.GetInt64(0)
                conversationId = [string]$r.GetInt64(1)
                role           = $r.GetString(2)
                text           = $r.GetString(3)
                thoughts       = Get-NullableString $r 4
                steps          = Get-NullableString $r 5
                changes        = Get-NullableString $r 6
                applied        = Get-NullableBool $r 7
                model          = Get-NullableString $r 8
                inputTokens    = Get-NullableInt $r 9
                outputTokens   = Get-NullableInt $r 10
                thoughtTokens  = Get-NullableInt $r 11
                units          = Get-NullableInt $r 12
                createdAt      = Format-Utc $r.GetDateTime(13)
            }
        }
    }

    $aiUsage = @()
    if (Table-Exists $conn 'dbo.AiUsage') {
        $sqlUsage = "SELECT Id, UserId, IpAdresi, ParmakIzi, CihazAnahtari, Durum, Model, Birim, GirdiToken, OnbellekToken, CiktiToken, DusunceToken, Tarih FROM dbo.AiUsage WHERE Tarih >= DATEADD(day, -$AiUsageDays, SYSUTCDATETIME()) ORDER BY Id"
        $aiUsage = Read-Query $conn $sqlUsage {
            param($r)
            @{
                id            = [string]$r.GetInt64(0)
                userId        = Get-NullableInt $r 1
                ip            = $r.GetString(2)
                fingerprint   = Get-NullableString $r 3
                deviceKey     = Get-NullableString $r 4
                status        = [int]$r.GetByte(5)
                model         = Get-NullableString $r 6
                units         = $r.GetInt32(7)
                inputTokens   = Get-NullableInt $r 8
                cachedTokens  = Get-NullableInt $r 9
                outputTokens  = Get-NullableInt $r 10
                thoughtTokens = Get-NullableInt $r 11
                createdAt     = Format-Utc $r.GetDateTime(12)
            }
        }
    }

    $payload = @{
        version         = 1
        exportedAt      = [DateTime]::UtcNow.ToString('o')
        languages       = $languages
        users           = $users
        workspaces      = $workspaces
        workspaceFiles  = $workspaceFiles
        aiConversations = $aiConversations
        aiMessages      = $aiMessages
        aiUsage         = $aiUsage
    }

    $json = $payload | ConvertTo-Json -Depth 10 -Compress
    $fullPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
    $utf8NoBom = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($fullPath, $json, $utf8NoBom)

    Write-Host "Disa aktarma tamamlandi: $fullPath"
    Write-Host "  Kullanici: $($users.Count), Workspace: $($workspaces.Count), Dosya: $($workspaceFiles.Count), Sohbet: $($aiConversations.Count), Mesaj: $($aiMessages.Count), AI kayit: $($aiUsage.Count)"
} finally {
    $conn.Close()
}
