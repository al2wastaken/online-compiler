@echo off
rem ===========================================================================
rem  Online Compiler - Windows Server 2025 ilk kurulum
rem
rem  Bu dosya kurulum paketinin (deploy\build-package.ps1 ile oluşturulan zip) içinden, sunucuda çalıştırılır.
rem  Yönetici yetkisi ister ve Install-Server.ps1'i çalıştırır. Kurulum yeniden başlatma isterse sunucuyu yeniden
rem  başlatıp bu dosyayı tekrar çalıştırın; tamamlanan adımlar atlanır (tekrar çalıştırmak güvenlidir).
rem
rem  Güncelleme (yeni sürüm yayınlamak) için de aynı dosya kullanılır: yeni paketi açıp kurulum.bat'ı çalıştırın.
rem ===========================================================================
chcp 65001 >nul

rem Yönetici değilsek kendimizi yönetici olarak yeniden başlat
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Yonetici izni isteniyor...
    if "%~1"=="" (
        powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    ) else (
        powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%*' -Verb RunAs"
    )
    exit /b
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Server.ps1" %*
set RESULT=%errorlevel%
echo.
if %RESULT% equ 0 (
    echo Kurulum script'i tamamlandi. Yukaridaki ozeti okuyun.
) else if %RESULT% equ 3010 (
    echo Sunucunun yeniden baslatilmasi gerekiyor. Yeniden baslattiktan sonra kurulum.bat'i tekrar calistirin.
) else (
    echo Kurulum bir hatayla durdu ^(kod %RESULT%^). Ayrintilar: C:\ProgramData\OnlineCompiler\logs\
)
pause
exit /b %RESULT%
