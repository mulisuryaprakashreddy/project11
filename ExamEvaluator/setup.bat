@echo off
setlocal
set "PYTHONUTF8=1"
cd /d "%~dp0"
title Paperbench - one-time CPU setup
echo This installs local dependencies and verifies all five bundled AI models.
echo Keep the internet connected for this initial setup.
set "CHECK=import sys,sysconfig; sys.exit(0 if sys.implementation.name=='cpython' and sys.maxsize.bit_length()==63 and (3,10) <= sys.version_info[:2] <= (3,14) and not sysconfig.get_config_var('Py_GIL_DISABLED') else 1)"
if defined PAPERBENCH_PYTHON goto explicit
where py.exe >nul 2>&1
if errorlevel 1 goto path
py -3 -c "%CHECK%" >nul 2>&1
if not errorlevel 1 (
  py -3 install.py
  goto result
)
for %%V in (3.14 3.13 3.12 3.11 3.10) do (
  py -%%V -c "%CHECK%" >nul 2>&1
  if not errorlevel 1 (
    py -%%V install.py
    goto result
  )
)
:path
for %%P in (python.exe python3.exe python3.14.exe python3.13.exe python3.12.exe python3.11.exe python3.10.exe) do (
  %%P -c "%CHECK%" >nul 2>&1
  if not errorlevel 1 (
    %%P install.py
    goto result
  )
)
echo No supported interpreter found. Use 64-bit CPython 3.10 through 3.14.
echo See README.txt to select a python.exe directly.
pause
exit /b 1
:explicit
"%PAPERBENCH_PYTHON%" install.py
:result
if errorlevel 1 (
  echo Setup was interrupted or failed. See the error above and README.txt.
  pause
  exit /b 1
)
pause
exit /b 0
