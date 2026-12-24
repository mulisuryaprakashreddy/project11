#!/bin/sh
set -eu
command -v ollama >/dev/null 2>&1 || { echo 'Install and start Ollama first. See https://ollama.com/download'; exit 1; }
echo 'Downloading Qwen3-VL 2B Instruct, about 1.9 GB.'
ollama pull qwen3-vl:2b-instruct
echo 'Ready. Keep Ollama running locally for suggestions.'
