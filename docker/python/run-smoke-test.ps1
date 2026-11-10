# Python imajının duman testi.
# smoke_test.py dosyasını, web uygulamasının kullandığı güvenlik kısıtlarıyla çalıştırır;
# "SMOKE_OK" çıktısını ve iki PNG grafiğin oluştuğunu kontrol eder.
# Kullanım:  powershell -ExecutionPolicy Bypass -File docker\python\run-smoke-test.ps1

$ErrorActionPreference = 'Stop'
$image = 'onlinecompiler-python'

$work = Join-Path $env:LOCALAPPDATA ("OnlineCompiler\smoke_" + [guid]::NewGuid().ToString('N'))
$codeDir = Join-Path $work 'code'
$outDir = Join-Path $work 'out'
New-Item -ItemType Directory -Force $codeDir, $outDir | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'smoke_test.py') (Join-Path $codeDir 'main.py')

try {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $output = & docker run --rm --pull never --network none `
        --memory 256m --memory-swap 256m --cpus 0.5 --pids-limit 64 `
        --cap-drop ALL --security-opt no-new-privileges --read-only `
        --tmpfs /tmp:rw,size=64m --user 10001:10001 `
        --mount "type=bind,source=$codeDir,target=/code,readonly" `
        --mount "type=bind,source=$outDir,target=/out" `
        $image python /opt/runner/runner.py /code/main.py 2>&1
    $exit = $LASTEXITCODE
    $sw.Stop()

    $output | ForEach-Object { "  $_" }
    $pngs = @(Get-ChildItem $outDir -Filter 'figure_*.png')
    "Çıkış kodu: $exit | Süre: $($sw.ElapsedMilliseconds) ms | PNG sayısı: $($pngs.Count)"

    if ($exit -eq 0 -and ($output -join "`n") -match 'SMOKE_OK' -and $pngs.Count -eq 2) {
        Write-Host 'SMOKE TEST BAŞARILI' -ForegroundColor Green
    } else {
        Write-Host 'SMOKE TEST BAŞARISIZ' -ForegroundColor Red
        exit 1
    }
}
finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
