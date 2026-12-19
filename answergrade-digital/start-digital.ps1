# Starts AnswerGrade Digital (the copy that cleans a sheet to digital paper and splits it by question).
#   Right-click > Run with PowerShell, or:  powershell -ExecutionPolicy Bypass -File start-digital.ps1
# It runs beside the original AnswerGrade: its own ports (API 3030, web 3001) and its own database.
# Each server opens in its own window; close those windows to stop them.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Only what holds this copy's own ports is stopped; the original app is left alone.
foreach ($port in 3030, 3031, 3001) {
  Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
Start-Sleep -Seconds 2

Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\backend'; `$host.UI.RawUI.WindowTitle = 'AnswerGrade Digital backend'; node --env-file=.env dist/main.js"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\frontend'; `$host.UI.RawUI.WindowTitle = 'AnswerGrade Digital frontend'; pnpm start"

Write-Host 'Starting...'
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  try {
    $api = Invoke-RestMethod -Uri 'http://localhost:3030/api/v1/health' -TimeoutSec 3
    $web = Invoke-WebRequest -Uri 'http://localhost:3001/login' -UseBasicParsing -TimeoutSec 5
    if ($api.status -eq 'ok' -and $api.database -eq 'ok' -and $web.StatusCode -eq 200) { $ok = $true; break }
  } catch { }
}
if ($ok) {
  Write-Host ''
  Write-Host 'READY:  open http://localhost:3001   (teacher@school.test / ChangeMe123!)' -ForegroundColor Green
  Start-Process 'http://localhost:3001'
} else {
  Write-Host 'Something did not start. Look at the two server windows for the error.' -ForegroundColor Red
  Write-Host 'Is PostgreSQL running? (Services > postgresql)'
}
Read-Host 'Press Enter to close this window (the servers keep running)'
