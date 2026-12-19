# Starts AnswerGrade for a session: backend (with the marking model loaded), frontend, then checks both.
#   Right-click > Run with PowerShell, or:  powershell -ExecutionPolicy Bypass -File start-demo.ps1
# Each server opens in its own window; close those windows to stop them.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Anything left from an earlier session would hold the ports or the CPU.
Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -eq 'node.exe' -and ($_.CommandLine -like '*dist/main.js*' -or $_.CommandLine -like '*next*start*' -or $_.CommandLine -like '*next\dist*')) -or
  ($_.Name -eq 'python.exe' -and ($_.CommandLine -like '*worker.py*' -or $_.CommandLine -like '*vl_eval*' -or $_.CommandLine -like '*vl_train*')) -or
  $_.Name -eq 'llama-server.exe'
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\backend'; `$host.UI.RawUI.WindowTitle = 'AnswerGrade backend'; node --env-file=.env dist/main.js"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\frontend'; `$host.UI.RawUI.WindowTitle = 'AnswerGrade frontend'; pnpm start"

Write-Host 'Starting... (the marking model takes about 10 seconds)'
$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Seconds 3
  try {
    $api = Invoke-RestMethod -Uri 'http://localhost:3020/api/v1/health' -TimeoutSec 3
    $judge = Invoke-RestMethod -Uri 'http://127.0.0.1:3022/health' -TimeoutSec 3
    $web = Invoke-WebRequest -Uri 'http://localhost:3000/login' -UseBasicParsing -TimeoutSec 5
    if ($api.status -eq 'ok' -and $api.database -eq 'ok' -and $judge.status -eq 'ok' -and $web.StatusCode -eq 200) { $ok = $true; break }
  } catch { }
}
if ($ok) {
  Write-Host ''
  Write-Host 'READY:  open http://localhost:3000   (teacher@school.test / ChangeMe123!)' -ForegroundColor Green
  Start-Process 'http://localhost:3000'
} else {
  Write-Host 'Something did not start. Look at the two server windows for the error.' -ForegroundColor Red
  Write-Host 'Is PostgreSQL running? (Services > postgresql)'
}
Read-Host 'Press Enter to close this window (the servers keep running)'
