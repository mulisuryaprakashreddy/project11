@echo off
setlocal
set "PYTHONUTF8=1"
cd /d "%~dp0"
title Paperbench - keep this open
if not exist ".venv\Scripts\python.exe" (
 echo Run setup.bat first.
 pause
 exit /b 1
)
echo Local address is http://127.0.0.1:8765
echo Leave this window open while working. Press Ctrl+C to stop.
".venv\Scripts\python.exe" server.py
if errorlevel 1 pause
