@echo off
setlocal
cd /d "%~dp0"
title Paperbench - NestJS
set "CHECKPOINT_DISABLE=1"
set "PRISMA_HIDE_UPDATE_MESSAGE=1"
if not exist "dist\main.js" goto setup
if not exist "..\frontend\out\index.html" goto setup
if not exist "node_modules\.bin\prisma.cmd" goto setup
node database.cjs || goto failed
call node_modules\.bin\prisma.cmd migrate deploy || goto failed
node dist\main.js --open
if errorlevel 1 goto failed
exit /b
:setup
echo Run backend\setup.bat first.
:failed
pause
exit /b 1