# Installing and running AnswerGrade

This is for the person who puts AnswerGrade on a server for a school. It covers both parts: the backend
(this folder) and the web app (`student_avaluator_frontend`).

## What the server needs

| | |
| --- | --- |
| Machine | 4 processor cores and 16 GB of memory are enough. No graphics card is needed. |
| Disk | About 2 GB for the programs and models, plus the uploads: roughly 1 MB per scanned page. |
| Operating system | Windows 10/11, Windows Server, or Linux. |
| Node.js | Version 22 or newer, with `pnpm` (`npm install -g pnpm`). |
| Python | Version 3.12. |
| PostgreSQL | Version 14 or newer, with an empty database for AnswerGrade. |
| Internet | Only during the install (packages and model files). Afterwards the server works offline. |

Run **one** backend process. Reading jobs wait in a queue inside that process, one at a time; two processes
would not share it.

## First install

### 1. Backend

```bash
cd student_avaluator_backend
pnpm install
cp .env.example .env                 # then edit .env, see "Production settings"
pnpm exec prisma migrate deploy      # creates the tables
pnpm exec prisma generate
python -m venv .venv                 # Python 3.12
.venv/Scripts/python -m pip install -r ai/requirements-models.txt    # Linux: .venv/bin/python
.venv/Scripts/python ai/setup_models.py layout                       # downloads the layout model once (133 MB)
pnpm build
pnpm seed                            # the first admin and one teacher
```

`pnpm seed` creates `admin@school.test` and `teacher@school.test` with the password `ChangeMe123!` (or the
value of `SEED_PASSWORD`). **Run it before anybody else can reach the server**: while the database has no
account at all, `POST /api/v1/auth/register` lets anyone create the first one. Sign in as the admin, change
the password ("Change password" in the top bar), create the real teacher accounts on the Teachers page and
delete or re-password the seeded teacher.

The OCR model files (about 30 MB, and about 10 MB for each Indian script) are downloaded the first time a
scanned paper or a sheet is read. Upload one scanned paper while the server still has the internet.

### 2. Web app

```bash
cd student_avaluator_frontend
pnpm install
cp .env.example .env.local           # set NEXT_PUBLIC_API_URL, see below
pnpm build
```

`NEXT_PUBLIC_API_URL` is built into the web app. After changing it, run `pnpm build` again.

## Production settings

Backend `.env` (all names are explained in the backend README):

```ini
NODE_ENV=production
PORT=3020
DATABASE_URL="postgresql://answergrade:a-strong-password@localhost:5432/answergrade?schema=public"
JWT_ACCESS_SECRET=<at least 32 random characters>
CORS_ORIGIN=https://marks.school.example
UPLOAD_DIR=D:/answergrade/uploads
```

- With `NODE_ENV=production` the server refuses to start until `JWT_ACCESS_SECRET` (32 characters or more,
  not the placeholder), `DATABASE_URL` and `CORS_ORIGIN` are set. The message says which one is missing.
- A random secret: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
  Changing it signs everybody out.
- `CORS_ORIGIN` is the address the teachers type into the browser, without a slash at the end.
- Put `UPLOAD_DIR` on a disk with room and include it in the backup. Give it as a full path.
- Swagger (`/docs`) and the request inspector are off in production. `SWAGGER=true` turns Swagger on.

Web app `.env.local`:

```ini
NEXT_PUBLIC_API_URL=https://marks.school.example/api/v1
```

## Running both behind one address

Teachers should see one address, for example `https://marks.school.example`. A reverse proxy (nginx, Caddy,
IIS with ARR, Apache) answers there with HTTPS and passes

- everything under `/api/` to the backend on `http://127.0.0.1:3020`,
- everything else to the web app on `http://127.0.0.1:3000`.

Two things the proxy must allow:

- **Large uploads.** A paper is up to 20 MB per file. A student's sheet is one PDF of up to 20 MB, or up to
  30 page images of up to 20 MB each. Allow at least 100 MB per request, 650 MB if teachers upload large
  page photos.
- **Slow uploads.** Allow two minutes for a request. Reading itself does not keep a request open: the web
  app asks for the progress every two seconds.

nginx, as an example:

```nginx
server {
  listen 443 ssl;
  server_name marks.school.example;
  # ssl_certificate ...; ssl_certificate_key ...;
  client_max_body_size 650m;

  location /api/ {
    proxy_pass http://127.0.0.1:3020;
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;
    proxy_request_buffering off;
  }
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
  }
}
```

Use HTTPS. The sign-in token travels with every request, and the pages show students' work.

### As services on Linux (systemd)

`/etc/systemd/system/answergrade-api.service`:

```ini
[Unit]
Description=AnswerGrade API
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/answergrade/student_avaluator_backend
ExecStart=/usr/bin/node --env-file=.env dist/main.js
Restart=always
User=answergrade

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/answergrade-web.service`:

```ini
[Unit]
Description=AnswerGrade web app
After=network.target

[Service]
WorkingDirectory=/opt/answergrade/student_avaluator_frontend
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start --port 3000 --hostname 127.0.0.1
Restart=always
User=answergrade

[Install]
WantedBy=multi-user.target
```

Then `systemctl enable --now answergrade-api answergrade-web`.

### As services on Windows

Use a service wrapper such as NSSM, or two tasks in Task Scheduler that run "at startup" and "whether the
user is logged on or not":

| | Program | Arguments | Start in |
| --- | --- | --- | --- |
| API | `C:\Program Files\nodejs\node.exe` | `--env-file=.env dist\main.js` | `...\student_avaluator_backend` |
| Web app | `C:\Program Files\nodejs\node.exe` | `node_modules\next\dist\bin\next start --port 3000 --hostname 127.0.0.1` | `...\student_avaluator_frontend` |

The "Start in" folder matters for the API: it finds `ai\worker.py`, `.venv` and a relative `UPLOAD_DIR` from
the folder it is started in.

## Is it working

`GET https://marks.school.example/api/v1/health` needs no sign-in.

| Answer | Meaning |
| --- | --- |
| 200 `{"status":"ok","database":"ok","worker":"ok","jobsWaiting":0}` | Everything a teacher needs is there. |
| 503 with `"database":"unreachable"` | PostgreSQL is down or `DATABASE_URL` is wrong. Nobody can sign in. |
| 503 with `"worker":"Python for the workers was not found (see OCR_PYTHON)"` | The `.venv` is missing or `OCR_PYTHON` points nowhere. Sign-in works, but no paper or sheet can be read. |
| no answer | The API process is not running, or the proxy does not reach it. |

`jobsWaiting` is the number of papers and sheets that are being read or wait their turn. A sheet takes about
8 seconds a page, so 40 students with 6 pages each are about half an hour of queue. A number that stays the
same for more than ten minutes means a stuck job; the server stops such a job by itself
(`WORKER_IDLE_MS`, `WORKER_MAX_MS`) and marks the sheet "Failed", with a Retry button for the teacher.

The health route checks that Python is there, not that every package is installed. After an install or an
upgrade, upload one paper and one sheet to see the whole path work.

## What a restart does

Restarting is safe at any time.

- Sheets that were being read, or waiting, are read again by themselves. The teacher sees "Waiting to be read
  again after a restart" and has nothing to do.
- Papers that were being read go back to "upload the papers" with a message; the teacher uploads them again.
- Saved corrections, ticks, marks and approvals are in the database and are not affected.
- Teachers stay signed in (their token is still valid); the pause on an email after 8 wrong passwords is forgotten.

## Backups

Two things hold the data, and they belong together:

1. **The database**: accounts, the academic structure, every paper and every sheet as it was read and marked.
2. **The uploads folder** (`UPLOAD_DIR`): the original files and the page images the screens show.

Back them up at the same time, at a quiet hour:

```bash
pg_dump --format=custom --file=answergrade-2026-11-10.dump "postgresql://answergrade:...@localhost:5432/answergrade"
tar -czf uploads-2026-11-10.tar.gz -C /path/to uploads        # Windows: robocopy D:\answergrade\uploads E:\backup\uploads /MIR
```

Also keep a copy of the backend `.env` somewhere safe (it holds the database password and the signing key).

To restore: stop both services, `pg_restore --clean --if-exists --dbname=... answergrade-2026-11-10.dump`, put
the uploads folder back, start the services. A database without its uploads folder still shows every mark,
but no page image; an uploads folder without its database is of no use.

Try a restore once on another machine before relying on the backup.

## Upgrading

```bash
# 1. stop both services, 2. make a backup (above), then:
cd student_avaluator_backend
# put the new code in place (git pull, or copy the folder over; keep .env, .venv, uploads and ai/model-storage)
pnpm install
pnpm exec prisma migrate deploy      # applies new migrations; does nothing when there are none
pnpm exec prisma generate
.venv/Scripts/python -m pip install -r ai/requirements-models.txt
pnpm build

cd ../student_avaluator_frontend
pnpm install
pnpm build
# 3. start both services, 4. open /api/v1/health, sign in, open one subject
```

If something is wrong after an upgrade, stop the services, restore the backup and start the old version.
Migrations are not undone by hand.

## When something does not work

| What the teacher sees | Where to look |
| --- | --- |
| "Cannot reach the server" on every screen | The API service is not running, or `NEXT_PUBLIC_API_URL` was wrong when the web app was built. |
| Sign-in works on the server itself, not from other computers | `CORS_ORIGIN` is not the address typed in the browser, or the proxy does not pass `/api/`. |
| "Python was not found" after uploading | `.venv` is missing in the backend folder, or `OCR_PYTHON` is wrong. `/api/v1/health` says the same. |
| A sheet stays "Waiting for 3 other sheet(s)" | Normal while earlier sheets are read: one at a time. |
| "Reading took too long and was stopped" | A very large or damaged scan. Retry; if it repeats, scan at 300 dpi or split the file. |
| Uploading a large scan fails at once | The proxy's upload limit (`client_max_body_size`) is too low. |
| The server does not start in production | Read the first lines it prints: it names the setting that is missing. |

The backend writes its log to standard output; systemd keeps it in the journal (`journalctl -u answergrade-api`).
