# Botni Windows kompyuterda doimiy ishlatadi (kompyuter = server):
#  - mini app uchun tunnelni yoqadi (tunnel.ps1)
#  - bot to'xtab qolsa, 5 soniyadan keyin qayta yoqadi
#  - ishlab turganda kompyuterni uyquga ketkazmaydi
#  - ikki marta ochilsa, ikkinchisi ishga tushmaydi (bazani buzmaslik uchun)
# To'xtatish: oynani yoping yoki Ctrl + C

$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
Set-Location $root
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = 'Poliklinika navbat boti - YOPMANG'

# Bot serverga ko'chirilgan bo'lsa, kompyuterda yoqilmaydi: bitta token ikki joyda ishlay olmaydi,
# kompyuterdagi eski baza ham serverdagi yangi bazani "eskirtirib" yuboradi.
if (Test-Path (Join-Path $root 'data\serverda.txt')) {
    Write-Host 'Bot serverda ishlayapti, kompyuterda yoqilmaydi (data\serverda.txt).'
    Start-Sleep -Seconds 10
    exit
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\PoliklinikaNavbatBot')
$owned = $false
try { $owned = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $owned = $true }
if (-not $owned) {
    Write-Host 'Bot allaqachon ishlab turibdi.'
    Start-Sleep -Seconds 5
    exit
}

if (-not (Test-Path (Join-Path $root 'node_modules'))) {
    Write-Host 'Kutubxonalar o''rnatilmoqda (bir marta)...'
    & npm.cmd install --no-fund --no-audit
}

$power = Add-Type -Name Power -Namespace Navbat -PassThru -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
public static extern uint SetThreadExecutionState(uint flags);
'@
# ES_CONTINUOUS + ES_SYSTEM_REQUIRED: ekran o'chadi, lekin kompyuter uxlamaydi
[void]$power::SetThreadExecutionState([uint32]2147483649)

# Mini app uchun https manzil (Cloudflare tunnel). Shu oyna yopilsa u ham to'xtaydi.
Start-Process powershell -NoNewWindow -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\tunnel.ps1`""

try {
    while ($true) {
        & node --import tsx src/main.ts
        Write-Host "Bot to'xtadi, 5 soniyadan keyin qayta yoqiladi..."
        Start-Sleep -Seconds 5
    }
} finally {
    [void]$power::SetThreadExecutionState([uint32]2147483648)
    $mutex.ReleaseMutex()
}
