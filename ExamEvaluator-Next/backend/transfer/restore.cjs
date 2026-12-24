// Run in a fresh checkout before setup.bat. No third-party Node packages needed.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { createDecipheriv } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { pipeline } = require("node:stream/promises");
const { createInterface } = require("node:readline/promises");
const backend = path.dirname(__dirname);
process.chdir(backend);
const pg = process.env.PG_BIN || "C:\\Program Files\\PostgreSQL\\18\\bin";
const run = (cmd, args, env = process.env) =>
  execFileSync(cmd, args, { stdio: "inherit", windowsHide: true, env });
async function unpack(name, key, dir) {
  const info = JSON.parse(
    fs.readFileSync(path.join(__dirname, name + ".json")),
  );
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(info.iv, "hex"),
  );
  decipher.setAuthTag(Buffer.from(info.tag, "hex"));
  const bundle = path.join(dir, name + ".tar.gz");
  async function* parts() {
    for (const file of info.parts)
      yield* fs.createReadStream(path.join(__dirname, file));
  }
  await pipeline(
    parts(),
    decipher,
    fs.createWriteStream(bundle, { flags: "wx" }),
  );
  // Authenticate the entire payload before extracting.
  run("tar.exe", ["-xzf", bundle, "-C", dir]);
  fs.unlinkSync(bundle);
}
async function restore() {
  const runtime = process.argv.includes("--runtime");
  const verify = process.argv.includes("--verify");
  if (!verify) {
    const paths = runtime
      ? [
          "node_modules",
          "worker/.venv",
          "../frontend/node_modules",
          "../frontend/.next",
        ]
      : [".env", ".postgres", "worker/.teacher", "worker/data"];
    for (const file of paths)
      if (fs.existsSync(file))
        throw Error("Use a fresh checkout. Already present: " + file);
  }
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const answer = await prompt.question("Transfer key: ");
  prompt.close();
  const key = Buffer.from(answer.trim(), "base64url");
  if (key.length !== 32) throw Error("Invalid transfer key");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paperbench-"));
  try {
    await unpack(runtime ? "runtime" : "profile", key, dir);
    if (runtime) {
      if (!verify) {
        for (const name of [
          "backend/node_modules",
          "backend/worker/.venv",
          "frontend/node_modules",
          "frontend/.next",
        ]) {
          fs.cpSync(path.join(dir, name), path.resolve("..", name), {
            recursive: true,
            force: false,
            errorOnExist: true,
          });
        }
      }
    } else {
      const dump = path.join(dir, "paperbench.dump");
      execFileSync(path.join(pg, "pg_restore.exe"), ["--list", dump], {
        windowsHide: true,
      });
      if (!verify) {
        run(process.execPath, ["database.cjs"]);
        const url = new URL(
          fs.readFileSync(".env", "utf8").trim().slice("DATABASE_URL=".length),
        );
        run(
          path.join(pg, "pg_restore.exe"),
          [
            "--single-transaction",
            "--no-owner",
            "-w",
            "-h",
            url.hostname,
            "-U",
            url.username,
            "-p",
            url.port,
            "-d",
            "postgres",
            dump,
          ],
          { ...process.env, PGPASSWORD: url.password },
        );
        for (const name of ["worker/.teacher", "worker/data"])
          fs.cpSync(path.join(dir, name), name, {
            recursive: true,
            force: false,
            errorOnExist: true,
          });
      }
    }
    console.log(
      verify
        ? "Archive verified."
        : runtime
          ? "Original runtime copied."
          : "Restored accounts, evaluations and documents. Run setup.bat next.",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
restore().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
