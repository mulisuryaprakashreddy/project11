#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -n "${PYTHON:-}" ]; then
  exec "$PYTHON" install.py
fi
for exe in python3.14 python3.13 python3.12 python3.11 python3.10 python3 python; do
  if command -v "$exe" >/dev/null 2>&1 && "$exe" -c "import sys,sysconfig; sys.exit(0 if sys.implementation.name=='cpython' and sys.maxsize.bit_length()==63 and (3,10) <= sys.version_info[:2] <= (3,14) and not sysconfig.get_config_var('Py_GIL_DISABLED') else 1)"; then
    exec "$exe" install.py
  fi
done
echo "Use 64-bit CPython 3.10 through 3.14." >&2
exit 1
