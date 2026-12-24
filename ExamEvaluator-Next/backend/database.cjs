const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path");
process.chdir(__dirname);
const bin = process.env.PG_BIN || "C:\\Program Files\\PostgreSQL\\18\\bin";
const dir = path.resolve(".postgres");
const port = "55439";
function run(command, ...args) {
  execFileSync(path.join(bin, command + ".exe"), args, {
    stdio: "inherit",
    windowsHide: true,
  });
}
if (process.argv[2] === "stop") {
  if (fs.existsSync(dir + "/postmaster.pid"))
    run("pg_ctl", "-D", dir, "-m", "fast", "stop");
  process.exit();
}
if (!fs.existsSync(".env")) {
  if (fs.existsSync(dir))
    throw Error("Restore the original .env for this cluster.");
  const password = require("node:crypto").randomBytes(30).toString("hex");
  const pw = path.resolve(".init-password");
  fs.writeFileSync(pw, password, { flag: "wx" });
  try {
    run(
      "initdb",
      "-D",
      dir,
      "-U",
      "paperbench",
      "--auth=scram-sha-256",
      "--encoding=UTF8",
      "--locale=C",
      "--pwfile=" + pw,
    );
    fs.writeFileSync(
      ".env",
      "DATABASE_URL=postgresql://paperbench:" +
        password +
        "@127.0.0.1:" +
        port +
        "/postgres?schema=paperbench\n",
      { flag: "wx" },
    );
  } finally {
    fs.unlinkSync(pw);
  }
}
if (
  !fs.existsSync(dir) &&
  fs
    .readFileSync(".env", "utf8")
    .includes("@127.0.0.1:" + port + "/postgres?schema=paperbench")
) {
  throw Error(
    "The private database folder is missing. Restore .postgres from the same backup as .env.",
  );
}
if (
  fs.existsSync(dir) &&
  spawnSync(path.join(bin, "pg_ctl.exe"), ["-D", dir, "status"], {
    windowsHide: true,
  }).status !== 0
) {
  run(
    "pg_ctl",
    "-D",
    dir,
    "-l",
    dir + "/server.log",
    "-o",
    "-h 127.0.0.1 -p " + port,
    "-w",
    "start",
  );
}
