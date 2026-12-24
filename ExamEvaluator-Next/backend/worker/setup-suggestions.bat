@echo off
setlocal
echo Paperbench optional local marking suggestions
where ollama >nul 2>&1
if errorlevel 1 (
 echo Install Ollama for Windows from https://ollama.com/download/windows
 echo Start Ollama and open this setup file again.
 pause
 exit /b 1
)
echo Downloading Qwen3-VL 2B Instruct, about 1.9 GB. No student files are sent.
ollama pull qwen3-vl:2b-instruct
if errorlevel 1 (
 echo Check your internet connection, available disk space and Ollama installation.
 pause
 exit /b 1
)
echo Ready. Keep Ollama running for local suggestions. You can now disconnect.
pause
