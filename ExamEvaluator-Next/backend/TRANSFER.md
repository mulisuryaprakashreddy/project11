# Move Paperbench to another Windows PC

Install Git for Windows, 64-bit Node.js 22.12 or newer with npm, 64-bit CPython 3.12 with the Python launcher, and PostgreSQL 18 including the command-line tools. The app creates a separate local database on port 55439. For a nonstandard PostgreSQL installation, set PG_BIN to the directory containing pg_ctl.exe.

Use a short path such as C:\Work. In PowerShell, run these commands in a fresh directory.

```powershell
git clone --depth 1 --filter=blob:none --sparse https://github.com/mulisuryaprakashreddy/project11.git
cd project11
git sparse-checkout set ExamEvaluator-Next
cd ExamEvaluator-Next\backend
node transfer\restore.cjs
node download-models.cjs
.\setup.bat
.\start.bat
```

Enter the transfer key from the private conversation when prompted. Keep the key out of GitHub. Run the restore command before setup. It authenticates the archive, restores the database into a fresh cluster with a new local database password, and copies the papers and legacy teacher file. It refuses to overwrite existing data. Sign in at http://127.0.0.1:8765 using the previous administrator or teacher credentials.

To start with an empty installation instead, skip the restore command. Setup will generate new passwords on first seed. Save them privately. If setup pauses after installing the Python environment, press a key to continue.

The two GGUFs exceed the Git file size limit. The download script fetches 3.34 GB from the Ollama registry and verifies each SHA-256 digest against the original files. You can instead copy both files from the original backend\worker\local_ai directory. The script skips verified files. The model is [Qwen3-VL 4B Instruct](https://ollama.com/library/qwen3-vl:4b-instruct) under Apache 2.0.

The encrypted profile contains the original local credentials, a PostgreSQL 18 physical snapshot, a portable SQL database dump in PostgreSQL custom format, and saved evaluations. The encrypted runtime archive contains both node_modules trees, the Python virtual environment, and the Next.js cache. Setup installs fresh dependencies for this computer. For an exact runtime extraction into a clean checkout, use `node transfer\restore.cjs --runtime` before setup. Original runtime paths may depend on the source PC. Use `--verify` with either archive command for a verification-only run.

This is a point-in-time transfer. Later edits on the source computer are not synchronized.
