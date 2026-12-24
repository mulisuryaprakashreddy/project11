# Paperbench with NestJS

On this Windows computer, double-click **start.bat** here. The app opens at http://127.0.0.1:8765 with the shared teacher and administrator sign-in page. Close any other Paperbench server using that port first. Keep the console open while marking. Press Ctrl+C to end the session. Run `node database.cjs stop` after closing the app to stop the private PostgreSQL server. It restarts on the next launch.

The application is already built. Use **setup.bat** to reinstall dependencies and rebuild both projects with internet access. This version uses Node.js, PostgreSQL 18 binaries and the Python 3.12 environment under worker. Set PG_BIN if the PostgreSQL programs are installed elsewhere. Recreate the Python environment using worker/setup.bat if moving to another computer. The Windows AI runtime and weights are in worker/local_ai.

## Accounts

Use **Register as a teacher** on the sign-in page to create a teacher account. Usernames are case insensitive. Teachers only see evaluations belonging to their own account. The initial teacher owns the evaluations imported during conversion.

Administrators sign in on the same page and see the teacher list. They can create teachers and delete teacher accounts. Deletion revokes access and leaves existing evaluations in storage without an owner. They do not transfer to a future account with the same username. Administration does not grant access to the marking workspace.

Setup runs the Prisma seed in src/seed.ts. To run it separately, use `npm.cmd run seed` in backend. On a new database it creates **teacher** and **admin** and prints unique passwords once. Subsequent runs leave accounts unchanged, including intentional deletions. Keep the issued passwords private.

With the server closed and database running, `node accounts.test.cjs` checks registration, access control, admin operations and session revocation with disposable accounts.

## Storage and backups

The private PostgreSQL cluster is in .postgres, listening only on 127.0.0.1 port 55439. Its connection string is in .env. Prisma migrations are under prisma/migrations. On a fresh database the first launch imports existing records from worker/data once. PostgreSQL then owns saved options, parent and student relationships, revisions, question rows, regions, marks, remarks and suggestions. The complete variable document state is stored as JSONB. PDF and PNG files, model files, initial analysis snapshots and logs stay on disk. The worker's state.json and advice.json files are initial or imported snapshots and do not track later edits.

Keep .env, .postgres, the legacy worker/.teacher and worker/data private. The current login uses PostgreSQL accounts. For a complete local backup, stop both servers and copy the whole project with hidden files. Do not restore by reimporting just worker/data. Only run one backend against the database at a time.

## Implementation

- src/controllers exposes session, evaluation and document routes. src/services manages teacher sign-in, processing, optimistic revisions and Prisma. src/models defines evaluation types, matching metadata, totals and review status.
- The NestJS process serves the Next.js static export and is the only application HTTP API. It calls worker/bridge.py through private pipes and runs worker/engine.py for each PDF analysis. The Python library retains the original OCR, handwritten digit models, segmentation, image clipping, grading prompts and CSV and ZIP formatting. It uses FastAPI response and exception types internally. It runs no FastAPI server.
- worker contains the original demonstration, studies and documentation. Use this README for startup and database instructions.
- Run `npm.cmd run build` here after TypeScript changes. Run `npm.cmd test` for the processing suite. With the application closed and the database running, run `node smoke.cjs` for the Chrome workflow test or `node smoke.cjs --ai` to exercise a real local suggestion. The test creates temporary exam and student records and removes them on completion. The default test simulates the AI response.
