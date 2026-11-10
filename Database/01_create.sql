/*
    Online Compiler - veritabanı ve tabloları oluşturur.
    Tekrar çalıştırılabilir: var olan veritabanı/tablolara dokunmaz.

    Çalıştırma (LocalDB):
        sqlcmd -S "(localdb)\MSSQLLocalDB" -f 65001 -b -i Database\01_create.sql
*/
IF DB_ID(N'OnlineCompilerDb') IS NULL
BEGIN
    -- LocalDB bazen (düzgün kapanmazsa) veritabanı kaydını kaybeder ama .mdf dosyası diskte kalır.
    -- Bu durumda yeni veritabanı oluşturmak "dosya zaten var" hatası verir; bunun yerine var olan
    -- dosyayı geri bağlarız (ATTACH), böylece kullanıcılar ve workspace'ler kaybolmaz.
    DECLARE @mdf NVARCHAR(400) = CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS NVARCHAR(300)) + N'OnlineCompilerDb.mdf';
    DECLARE @mdfExists INT = 0;
    EXEC master.dbo.xp_fileexist @mdf, @mdfExists OUTPUT;

    IF @mdfExists = 1
    BEGIN
        PRINT N'Var olan veritabanı dosyası geri bağlanıyor: ' + @mdf;
        DECLARE @sql NVARCHAR(MAX) =
            N'CREATE DATABASE OnlineCompilerDb ON (FILENAME = N''' + REPLACE(@mdf, N'''', N'''''') + N''') FOR ATTACH;';
        EXEC (@sql);
    END
    ELSE
        CREATE DATABASE OnlineCompilerDb;
END
GO

USE OnlineCompilerDb;
GO

-- sqlcmd bu ayarı varsayılan olarak kapalı açar; filtreli indeksler (AiUsage) için açık olmalıdır
SET QUOTED_IDENTIFIER ON;
GO

-- Kullanıcılar. Şifreler PBKDF2 (HMAC-SHA256) ile hash'lenir; düz metin asla saklanmaz.
IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
CREATE TABLE dbo.Users
(
    Id            INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Users PRIMARY KEY,
    KullaniciAdi  NVARCHAR(50)      NOT NULL CONSTRAINT UQ_Users_KullaniciAdi UNIQUE,
    SifreHash     VARBINARY(32)     NOT NULL,
    SifreSalt     VARBINARY(16)     NOT NULL,
    Iterasyon     INT               NOT NULL,   -- PBKDF2 tekrar sayısı (ileride artırılabilsin diye saklanır)
    KayitTarihi   DATETIME2(0)      NOT NULL CONSTRAINT DF_Users_KayitTarihi DEFAULT SYSDATETIME()
);
GO

-- Diller. Yeni dil eklemek = bu tabloya satır eklemek (+ Docker imajını build etmek).
-- Komutlar boşluklardan bölünüp doğrudan "docker run <imaj> <komut...>" olarak çalıştırılır (kabuk yok).
IF OBJECT_ID(N'dbo.Languages', N'U') IS NULL
CREATE TABLE dbo.Languages
(
    Id              INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Languages PRIMARY KEY,
    Ad              NVARCHAR(50)      NOT NULL CONSTRAINT UQ_Languages_Ad UNIQUE,
    DockerImage     NVARCHAR(100)     NOT NULL,
    DosyaAdi        NVARCHAR(50)      NOT NULL,   -- örn. main.py; konteynerde /code/main.py
    DerleKomutu     NVARCHAR(400)     NULL,       -- derlenmeyen dillerde NULL; çıktı /build'e yazılır
    CalistirKomutu  NVARCHAR(400)     NOT NULL,
    Aktif           BIT               NOT NULL CONSTRAINT DF_Languages_Aktif DEFAULT 1,
    SiraNo          INT               NOT NULL CONSTRAINT DF_Languages_SiraNo DEFAULT 0  -- listede görünme sırası
);
GO

-- Workspace'te kullanılabilecek dosya uzantıları (örn. '.c,.h,.txt'). Ana dosyanın uzantısıyla aynı
-- olan dosyalar derleme komutundaki {kaynaklar} yer tutucusuna eklenir. Sonradan eklenen sütun.
IF COL_LENGTH(N'dbo.Languages', N'IzinliUzantilar') IS NULL
    ALTER TABLE dbo.Languages ADD IzinliUzantilar NVARCHAR(200) NULL;
GO

-- Hazır örnek programlar
IF OBJECT_ID(N'dbo.Ornekler', N'U') IS NULL
CREATE TABLE dbo.Ornekler
(
    Id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ornekler PRIMARY KEY,
    LanguageId  INT               NOT NULL CONSTRAINT FK_Ornekler_Languages REFERENCES dbo.Languages(Id) ON DELETE CASCADE,
    Baslik      NVARCHAR(100)     NOT NULL,
    Kod         NVARCHAR(MAX)     NOT NULL,
    Stdin       NVARCHAR(MAX)     NULL,       -- örnek girdi bekliyorsa
    SiraNo      INT               NOT NULL CONSTRAINT DF_Ornekler_SiraNo DEFAULT 0
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Ornekler_LanguageId')
    CREATE INDEX IX_Ornekler_LanguageId ON dbo.Ornekler (LanguageId, SiraNo);
GO

-- Workspace'ler: kullanıcının çok dosyalı projeleri. Dil, workspace oluşturulurken seçilir.
-- (Giriş yapmamış kullanıcıların workspace'leri yalnızca tarayıcıda, localStorage'da tutulur.)
IF OBJECT_ID(N'dbo.Workspaces', N'U') IS NULL
CREATE TABLE dbo.Workspaces
(
    Id                INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Workspaces PRIMARY KEY,
    UserId            INT               NOT NULL CONSTRAINT FK_Workspaces_Users REFERENCES dbo.Users(Id) ON DELETE CASCADE,
    LanguageId        INT               NOT NULL CONSTRAINT FK_Workspaces_Languages REFERENCES dbo.Languages(Id),
    Ad                NVARCHAR(60)      NOT NULL,
    AktifDosya        NVARCHAR(80)      NULL,       -- editörde en son açık olan dosya
    OlusturmaTarihi   DATETIME2(0)      NOT NULL CONSTRAINT DF_Workspaces_Olusturma DEFAULT SYSDATETIME(),
    GuncellemeTarihi  DATETIME2(0)      NOT NULL CONSTRAINT DF_Workspaces_Guncelleme DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Workspaces_UserId')
    CREATE INDEX IX_Workspaces_UserId ON dbo.Workspaces (UserId, Id);
GO

-- Yapay zekânın workspace için yazdığı öğretici anlatım (Markdown). Sonradan tekrar okunabilsin diye workspace ile
-- birlikte saklanır. AnlatimKodOzeti: anlatım yazıldığı andaki dosyaların özeti; kod sonradan değiştiyse arayüz
-- "anlatım eski olabilir" uyarısı gösterir. Var olan veritabanlarına da eklenir (tekrar çalıştırmak güvenlidir).
IF COL_LENGTH(N'dbo.Workspaces', N'Anlatim') IS NULL
    ALTER TABLE dbo.Workspaces ADD Anlatim NVARCHAR(MAX) NULL, AnlatimTarihi DATETIME2(0) NULL, AnlatimKodOzeti VARCHAR(16) NULL;
GO

-- Workspace dosyaları. Dosya adı sunucuda beyaz listeyle doğrulanır (bkz. WorkspaceRules.cs).
IF OBJECT_ID(N'dbo.WorkspaceFiles', N'U') IS NULL
CREATE TABLE dbo.WorkspaceFiles
(
    Id           INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_WorkspaceFiles PRIMARY KEY,
    WorkspaceId  INT               NOT NULL CONSTRAINT FK_WorkspaceFiles_Workspaces REFERENCES dbo.Workspaces(Id) ON DELETE CASCADE,
    DosyaAdi     NVARCHAR(80)      NOT NULL,
    Icerik       NVARCHAR(MAX)     NOT NULL,
    SiraNo       INT               NOT NULL,
    CONSTRAINT UQ_WorkspaceFiles_Ad UNIQUE (WorkspaceId, DosyaAdi)
);
GO

-- Şifre kurtarma kodu (e-posta olmadan "şifremi unuttum"): kullanıcı Hesabım sayfasında bir kod oluşturur, şifresini
-- unutursa kullanıcı adı + bu kodla yeni şifre belirler. Kod şifre gibi PBKDF2 ile saklanır ve tek kullanımlıktır.
IF COL_LENGTH(N'dbo.Users', N'KurtarmaHash') IS NULL
    ALTER TABLE dbo.Users ADD KurtarmaHash VARBINARY(32) NULL, KurtarmaSalt VARBINARY(16) NULL, KurtarmaIterasyon INT NULL;
GO

-- Açık oturumlar (Security/CurrentUser.cs). Giriş çerezinde kullanıcı Id'sinin yanında rastgele bir oturum anahtarı
-- taşınır; her istekte anahtar bu tabloda aranır. Çıkış yapınca satır silinir, böylece çalınmış veya eski bir çerez
-- süresi dolmadan da geçersiz olur. Veritabanında anahtarın kendisi değil SHA-256 özeti saklanır.
IF OBJECT_ID(N'dbo.Oturumlar', N'U') IS NULL
CREATE TABLE dbo.Oturumlar
(
    AnahtarOzeti     CHAR(64)          NOT NULL CONSTRAINT PK_Oturumlar PRIMARY KEY,
    UserId           INT               NOT NULL CONSTRAINT FK_Oturumlar_Users REFERENCES dbo.Users(Id) ON DELETE CASCADE,
    OlusturmaTarihi  DATETIME2(0)      NOT NULL CONSTRAINT DF_Oturumlar_Olusturma DEFAULT SYSUTCDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Oturumlar_UserId')
    CREATE INDEX IX_Oturumlar_UserId ON dbo.Oturumlar (UserId);
GO

-- Yapay zekâ kullanım kaydı ve kotası (Ai/AiQuota.cs).
--   Giriş yapmamış kullanıcı: IpAdresi, ParmakIzi veya CihazAnahtari'ndan biri daha önce kullanıldıysa yeni istek reddedilir.
--   Giriş yapmış kullanıcı: son N dakikadaki kullanım sayısı sınırlanır.
-- Durum: 0 = sürüyor (yer ayrıldı), 1 = başarılı, 2 = başarısız (hakkı yemez).
IF OBJECT_ID(N'dbo.AiUsage', N'U') IS NULL
CREATE TABLE dbo.AiUsage
(
    Id             BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AiUsage PRIMARY KEY,
    UserId         INT               NULL CONSTRAINT FK_AiUsage_Users REFERENCES dbo.Users(Id) ON DELETE CASCADE,
    IpAdresi       NVARCHAR(45)      NOT NULL,   -- IPv4, IPv6 ise /64 ön eki (adres değiştirerek atlatılmasın)
    ParmakIzi      CHAR(64)          NULL,       -- tarayıcı parmak izinin SHA-256 özeti (hex)
    CihazAnahtari  CHAR(32)          NULL,       -- tarayıcıya verilen HttpOnly çerezdeki rastgele anahtar
    Durum          TINYINT           NOT NULL CONSTRAINT DF_AiUsage_Durum DEFAULT 0,
    Model          NVARCHAR(60)      NULL,
    Tarih          DATETIME2(0)      NOT NULL CONSTRAINT DF_AiUsage_Tarih DEFAULT SYSUTCDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiUsage_User')
    CREATE INDEX IX_AiUsage_User ON dbo.AiUsage (UserId, Tarih);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiUsage_Ip')
    CREATE INDEX IX_AiUsage_Ip ON dbo.AiUsage (IpAdresi) WHERE UserId IS NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiUsage_ParmakIzi')
    CREATE INDEX IX_AiUsage_ParmakIzi ON dbo.AiUsage (ParmakIzi) WHERE UserId IS NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiUsage_Cihaz')
    CREATE INDEX IX_AiUsage_Cihaz ON dbo.AiUsage (CihazAnahtari) WHERE UserId IS NULL;
GO

-- Not: Eski sürümdeki çalıştırma geçmişi (dbo.Submissions) artık kullanılmıyor. Eski bir kurulumda
-- tablo duruyorsa elle silinebilir:  DROP TABLE dbo.Submissions;

PRINT N'Tablolar hazır.';
