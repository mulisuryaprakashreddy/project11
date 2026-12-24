@echo off
setlocal
cd /d "%~dp0"
set "NEXT_TELEMETRY_DISABLED=1"
set "CHECKPOINT_DISABLE=1"
if not exist "worker\.venv\Scripts\python.exe" call worker\setup.bat
if not exist "worker\.venv\Scripts\python.exe" goto failed
node database.cjs || goto failed
call npm.cmd ci --no-audit --no-fund || goto failed
call node_modules\.bin\prisma.cmd generate || goto failed
call node_modules\.bin\prisma.cmd migrate deploy || goto failed
call npm.cmd run build || goto failed
node dist\seed.js || goto failed
call npm.cmd test || goto failed
cd ..\frontend
call npm.cmd ci --no-audit --no-fund || goto failed
call npm.cmd run build || goto failed
echo Ready. Run backend\start.bat.
pause
exit /b 0
:failed
echo Setup did not finish. Check the message above.
pause
exit /b 1