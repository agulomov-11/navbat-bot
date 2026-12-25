# Mini app'ni internetga ochadi: Telegram faqat https manzilni qabul qiladi.
# Cloudflare tunnel (akkauntsiz) har safar yangi manzil beradi, u data\webapp-url.txt ga yoziladi.
# Bot shu fayldan manzilni o'qiydi va chatdagi "Navbat" tugmasini yangilaydi.
# cloudflared: https://github.com/cloudflare/cloudflared/releases -> data\bin\cloudflared.exe

$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
Set-Location $root
$cloudflared = Join-Path $root 'data\bin\cloudflared.exe'
$urlFile     = Join-Path $root 'data\webapp-url.txt'
$log         = Join-Path $root 'data\tunnel.log'
$local       = 'http://127.0.0.1:8790'
if (-not (Test-Path $cloudflared)) {
    Write-Host 'data\bin\cloudflared.exe topilmadi: mini app ochilmaydi.'
    exit
}

# Tunnel allaqachon ishlayotgan bo'lsa, chiqib ketamiz. Manzil faylini O'CHIRMAYMIZ:
# u ishlab turgan tunnelniki (shuning uchun o'chirish shu tekshiruvdan keyin).
$mutex = New-Object System.Threading.Mutex($false, 'Local\PoliklinikaTunnel')
$owned = $false
try { $owned = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $owned = $true }
if (-not $owned) { exit }
Remove-Item $urlFile -ErrorAction SilentlyContinue

# Manzilni 1.1.1.1 dan so'raymiz: oddiy DNS juda erta so'ralsa, "manzil yo'q" deb eslab qoladi.
function Test-App($url) {
    $answer = & curl.exe -s -m 10 --doh-url https://1.1.1.1/dns-query "$url/health"
    return ($answer -like '*"service":"poliklinika"*')
}

$tunnel = $null
try {
    while ($true) {
        $tunnel = Start-Process $cloudflared -ArgumentList "tunnel --no-autoupdate --url $local" -PassThru -NoNewWindow `
            -RedirectStandardError $log -RedirectStandardOutput (Join-Path $root 'data\tunnel-out.log')

        # Manzil chiqishini va ishlashini kutamiz
        $url = $null
        $ready = $false
        for ($i = 0; $i -lt 45 -and -not $ready -and -not $tunnel.HasExited; $i++) {
            Start-Sleep -Seconds 2
            if ($null -eq $url) {
                $found = Select-String -Path $log -Pattern 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($found) { $url = $found.Matches[0].Value }
            } else {
                $ready = Test-App $url
            }
        }

        if ($ready) {
            [System.IO.File]::WriteAllText($urlFile, $url)
            Write-Host "Mini app manzili: $url"
            $fails = 0
            while ($fails -lt 3 -and -not $tunnel.HasExited) {
                Start-Sleep -Seconds 30
                if (Test-App $url) { $fails = 0 } else { $fails++ }
            }
        }

        # Tunnel uzildi yoki ochilmadi: qaytadan urinamiz
        Remove-Item $urlFile -ErrorAction SilentlyContinue
        if (-not $tunnel.HasExited) { $tunnel.Kill() }
        Start-Sleep -Seconds 15
    }
} finally {
    Remove-Item $urlFile -ErrorAction SilentlyContinue
    if ($tunnel -and -not $tunnel.HasExited) { $tunnel.Kill() }
    $mutex.ReleaseMutex()
}
