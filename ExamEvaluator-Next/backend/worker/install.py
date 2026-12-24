"""Create an isolated installation with the selected CPython. No global pip changes."""

import os
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent
ENV = ROOT / ".venv"
ON_WINDOWS = os.name == "nt"
PYTHON = ENV / ("Scripts/python.exe" if ON_WINDOWS else "bin/python")
CHECK = """import sys,sysconfig
sys.exit(0 if (sys.implementation.name == 'cpython' and sys.maxsize > 2**32
               and (3, 10) <= sys.version_info[:2] <= (3, 14)
               and not sysconfig.get_config_var('Py_GIL_DISABLED')) else 1)
"""


def main():
    if subprocess.call([sys.executable, "-c", CHECK]):
        raise SystemExit("Use standard 64-bit CPython 3.10 through 3.14.")
    os.chdir(ROOT)
    print("Selected", sys.version.split()[0], sys.executable, flush=True)
    if ENV.exists():
        if not (ENV / "pyvenv.cfg").is_file():
            raise SystemExit(
                "A non-environment .venv folder already exists. Extract to a fresh folder."
            )
        try:
            result = subprocess.check_output(
                [str(PYTHON), "-c", "import sys; print(sys.implementation.cache_tag)"],
                stderr=subprocess.DEVNULL,
                text=True,
            ).strip()
        except (OSError, subprocess.CalledProcessError):
            result = None
        if result != sys.implementation.cache_tag:
            backup = ROOT / (".venv.previous-" + str(time.time_ns()))
            ENV.rename(backup)
            print("Preserved previous environment in", backup.name)
    subprocess.check_call([sys.executable, "-m", "venv", str(ENV)])

    def run(*args):
        subprocess.check_call([str(PYTHON), *args])

    run("-m", "pip", "install", "--upgrade", "pip")
    run("-m", "pip", "install", "--only-binary=:all:", "-r", "requirements.txt")
    run("-m", "pip", "check")
    run("readers.py")
    run("-m", "unittest", "discover", "-s", "tests")
    print(
        "Ready. You can now disconnect and run",
        "start.bat" if ON_WINDOWS else "sh start.sh",
    )


if __name__ == "__main__":
    main()
