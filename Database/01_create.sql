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

-- Eski sürümdeki kurtarma kodu sütunları kaldırıldı: şifre artık e-postaya gönderilen kodla sıfırlanır/değiştirilir
-- (dbo.SifreKodlari). Kullanılmayan kod özetleri saklanmasın diye eski kurulumlarda sütunlar silinir.
IF COL_LENGTH(N'dbo.Users', N'KurtarmaHash') IS NOT NULL
    ALTER TABLE dbo.Users DROP COLUMN KurtarmaHash, KurtarmaSalt, KurtarmaIterasyon;
GO

-- Google ile giriş (Security/GoogleAuth.cs). GoogleSub, Google hesabının değişmeyen kimliğidir ("sub"); e-posta
-- değişebileceği için eşleştirme yalnızca bununla yapılır. GoogleEposta yalnızca Hesabım sayfasında hangi Google
-- hesabının bağlı olduğunu göstermek için saklanır. Bir Google hesabı en fazla bir kullanıcıya bağlanabilir.
IF COL_LENGTH(N'dbo.Users', N'GoogleSub') IS NULL
    ALTER TABLE dbo.Users ADD GoogleSub VARCHAR(255) NULL, GoogleEposta NVARCHAR(320) NULL;
GO

-- Sitenin teması (Scripts/theme.js; ör. 'monokai', 'system'). Giriş yapılmışsa seçim hesapta saklanır, başka cihazda
-- da aynı tema gelir. NULL: hiç seçilmedi (tarayıcıdaki seçim / sistem tercihi kullanılır). Geçerli değerler
-- Data/ThemeRepository.cs'teki listededir.
IF COL_LENGTH(N'dbo.Users', N'Tema') IS NULL
    ALTER TABLE dbo.Users ADD Tema VARCHAR(32) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_Users_GoogleSub')
    CREATE UNIQUE INDEX UX_Users_GoogleSub ON dbo.Users (GoogleSub) WHERE GoogleSub IS NOT NULL;
GO

-- Doğrulanmış e-posta adresi (Security/EmailVerification.cs). Adres küçük harfe çevrilip saklanır. Aynı adres yalnızca
-- BİR hesapta doğrulanmış olabilir (benzersiz indeks yalnızca doğrulanmış satırlarda): doğrulanmamış bir adres başka
-- bir hesabın kaydını engellemez, adresi ilk doğrulayan hesap alır. EpostaDogrulandi = 0 olan kullanıcı giriş yapınca
-- EpostaDogrula sayfasına yönlendirilir.
IF COL_LENGTH(N'dbo.Users', N'Eposta') IS NULL
    ALTER TABLE dbo.Users ADD
        Eposta            NVARCHAR(254) NULL,
        EpostaDogrulandi  BIT           NOT NULL CONSTRAINT DF_Users_EpostaDogrulandi DEFAULT 0;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_Users_Eposta')
    CREATE UNIQUE INDEX UX_Users_Eposta ON dbo.Users (Eposta) WHERE EpostaDogrulandi = 1;
GO

-- E-posta doğrulama kodları: kullanıcı başına en fazla bir bekleyen kod. Kodun kendisi değil PBKDF2 özeti saklanır.
-- Kod 15 dakika geçerlidir, doğrulanınca silinir (tek kullanımlık); Deneme hatalı girişleri sayar, sınır dolunca kod
-- silinir. GonderimTarihi "kodu tekrar gönder" için bekleme süresini ölçer. Tarihler UTC.
IF OBJECT_ID(N'dbo.EpostaKodlari', N'U') IS NULL
CREATE TABLE dbo.EpostaKodlari
(
    UserId          INT               NOT NULL CONSTRAINT PK_EpostaKodlari PRIMARY KEY
                                      CONSTRAINT FK_EpostaKodlari_Users REFERENCES dbo.Users(Id) ON DELETE CASCADE,
    Eposta          NVARCHAR(254)     NOT NULL,   -- kodun gönderildiği adres (adres değişirse kod geçersizdir)
    KodHash         VARBINARY(32)     NOT NULL,
    KodSalt         VARBINARY(16)     NOT NULL,
    Deneme          INT               NOT NULL CONSTRAINT DF_EpostaKodlari_Deneme DEFAULT 0,
    GonderimTarihi  DATETIME2(0)      NOT NULL,
    SonGecerlilik   DATETIME2(0)      NOT NULL
);
GO

-- Şifre sıfırlama / değiştirme kodları (Security/PasswordReset.cs). EpostaKodlari'ndan ayrıdır: e-posta doğrulama kodu
-- şifre değiştirmek için kullanılamasın. Akış iki adımlıdır:
--   1. 6 haneli kod doğrulanmış adrese gönderilir (KodHash = PBKDF2 özeti, 15 dk, en fazla 5 deneme).
--   2. Kod doğrulanınca kod geçersiz olur ve yerine rastgele bir jeton verilir (JetonOzeti = SHA-256 özeti, 15 dk).
--      Yeni şifre yalnızca bu jetonla yazılabilir; şifre yazılınca satır silinir ve kullanıcının tüm oturumları kapatılır.
-- Tarihler UTC.
IF OBJECT_ID(N'dbo.SifreKodlari', N'U') IS NULL
CREATE TABLE dbo.SifreKodlari
(
    UserId              INT               NOT NULL CONSTRAINT PK_SifreKodlari PRIMARY KEY
                                          CONSTRAINT FK_SifreKodlari_Users REFERENCES dbo.Users(Id) ON DELETE CASCADE,
    Eposta              NVARCHAR(254)     NOT NULL,   -- kodun gönderildiği adres (adres değişirse kod geçersizdir)
    KodHash             VARBINARY(32)     NULL,       -- kod doğrulanınca NULL olur (tek kullanımlık)
    KodSalt             VARBINARY(16)     NULL,
    Deneme              INT               NOT NULL CONSTRAINT DF_SifreKodlari_Deneme DEFAULT 0,
    GonderimTarihi      DATETIME2(0)      NOT NULL,
    SonGecerlilik       DATETIME2(0)      NOT NULL,
    JetonOzeti          CHAR(64)          NULL,
    JetonSonGecerlilik  DATETIME2(0)      NULL
);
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

-- Token tabanlı kota (AI Chat). Her satır bir Gemini çağrısıdır; Birim, token sayılarından hesaplanan ağırlıklı
-- maliyettir (bkz. Ai/AiCost.cs). Kullanıcı bütçesi SUM(Birim) ile, modelin günlük istek sınırı COUNT(*) ile ölçülür.
-- Eski (istek başına kota) satırlarda Birim 0'dır.
IF COL_LENGTH(N'dbo.AiUsage', N'Birim') IS NULL
    ALTER TABLE dbo.AiUsage ADD
        Birim          INT NOT NULL CONSTRAINT DF_AiUsage_Birim DEFAULT 0,
        GirdiToken     INT NULL,
        OnbellekToken  INT NULL,   -- girdinin Gemini önbelleğinden gelen kısmı (daha ucuz sayılır)
        CiktiToken     INT NULL,
        DusunceToken   INT NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiUsage_Model')
    CREATE INDEX IX_AiUsage_Model ON dbo.AiUsage (Model, Tarih);
GO

-- AI Chat sohbetleri. Her sohbet bir workspace'e aittir (bağlam o workspace'in dosyaları ve o sohbetin mesajlarıdır).
-- Sahiplik Workspaces.UserId üzerinden kontrol edilir; workspace silinince sohbetleri de silinir.
-- (Misafirlerin workspace'i veritabanında olmadığı için onların sohbetleri yalnızca tarayıcıda tutulur.)
IF OBJECT_ID(N'dbo.AiSohbetler', N'U') IS NULL
CREATE TABLE dbo.AiSohbetler
(
    Id                BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AiSohbetler PRIMARY KEY,
    WorkspaceId       INT               NOT NULL CONSTRAINT FK_AiSohbetler_Workspaces REFERENCES dbo.Workspaces(Id) ON DELETE CASCADE,
    Baslik            NVARCHAR(100)     NOT NULL,
    OlusturmaTarihi   DATETIME2(0)      NOT NULL CONSTRAINT DF_AiSohbetler_Olusturma DEFAULT SYSUTCDATETIME(),
    GuncellemeTarihi  DATETIME2(0)      NOT NULL CONSTRAINT DF_AiSohbetler_Guncelleme DEFAULT SYSUTCDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiSohbetler_Workspace')
    CREATE INDEX IX_AiSohbetler_Workspace ON dbo.AiSohbetler (WorkspaceId, GuncellemeTarihi);
GO

-- Sohbet mesajları. Rol: 'user' (kullanıcı) veya 'model' (yapay zekâ).
--   Dusunce : modelin düşünme özeti (arayüzde açılıp okunabilir)
--   Adimlar : turdaki araç çağrıları ve sonuçları (JSON: dosya yazma, çalıştırma çıktısı ...)
--   Degisiklikler : yapay zekânın önerdiği dosya değişiklikleri (JSON); Uygulandi kullanıcı "Uygula" dediyse 1
IF OBJECT_ID(N'dbo.AiMesajlar', N'U') IS NULL
CREATE TABLE dbo.AiMesajlar
(
    Id             BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AiMesajlar PRIMARY KEY,
    SohbetId       BIGINT            NOT NULL CONSTRAINT FK_AiMesajlar_Sohbetler REFERENCES dbo.AiSohbetler(Id) ON DELETE CASCADE,
    Rol            VARCHAR(10)       NOT NULL,
    Metin          NVARCHAR(MAX)     NOT NULL,
    Dusunce        NVARCHAR(MAX)     NULL,
    Adimlar        NVARCHAR(MAX)     NULL,
    Degisiklikler  NVARCHAR(MAX)     NULL,
    Uygulandi      BIT               NULL,
    Model          NVARCHAR(60)      NULL,
    GirdiToken     INT               NULL,
    CiktiToken     INT               NULL,
    DusunceToken   INT               NULL,
    Birim          INT               NULL,
    Tarih          DATETIME2(0)      NOT NULL CONSTRAINT DF_AiMesajlar_Tarih DEFAULT SYSUTCDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_AiMesajlar_Sohbet')
    CREATE INDEX IX_AiMesajlar_Sohbet ON dbo.AiMesajlar (SohbetId, Id);
GO

-- Not: Workspaces.Anlatim* sütunları eski "Anlat" özelliğinden kalmıştır; AI Chat ile birlikte kullanılmıyor.
-- Veri kaybolmasın diye silinmedi. İstenirse elle silinebilir:
--   ALTER TABLE dbo.Workspaces DROP COLUMN Anlatim, AnlatimTarihi, AnlatimKodOzeti;

-- Not: Eski sürümdeki çalıştırma geçmişi (dbo.Submissions) artık kullanılmıyor. Eski bir kurulumda
-- tablo duruyorsa elle silinebilir:  DROP TABLE dbo.Submissions;

PRINT N'Tablolar hazır.';
