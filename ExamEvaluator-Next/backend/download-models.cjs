// Windows 10/11, Node.js, and the system curl.exe. No Ollama installation needed.
const path = require("node:path"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const dir = path.join(__dirname, "worker", "local_ai");
const files = [
  [
    "4b-instruct-model.gguf",
    2497888288,
    "3a859c4dca6883593e389a08987f04762f2a374d475cabc1538360473a72b1da",
  ],
  [
    "4b-instruct-projector.gguf",
    839325760,
    "70ac570fd36b65a64fbb99883c34d5196368c1cf8f63d8402802a34a0ed2b363",
  ],
];
async function valid(file, size, digest) {
  if (!fs.existsSync(file) || fs.statSync(file).size !== size) return false;
  const hash = crypto.createHash("sha256");
  for await (const block of fs.createReadStream(file)) hash.update(block);
  return hash.digest("hex") === digest;
}
async function download() {
  fs.mkdirSync(dir, { recursive: true });
  // Qwen3-VL 4B Instruct, Q4_K_M. Both hashes are pinned to this application.
  for (const [name, size, digest] of files) {
    const file = path.join(dir, name),
      temp = file + ".part";
    if (fs.existsSync(file)) {
      if (!(await valid(file, size, digest)))
        throw Error("Unexpected existing file. Move it aside first: " + file);
      console.log(name, "already verified");
      continue;
    }
    if (!fs.existsSync(temp) || fs.statSync(temp).size < size) {
      console.log("Downloading", name);
      execFileSync(
        "curl.exe",
        [
          "--fail",
          "--location",
          "--retry",
          "5",
          "--continue-at",
          "-",
          "--output",
          temp,
          "https://registry.ollama.ai/v2/library/qwen3-vl/blobs/sha256:" +
            digest,
        ],
        { stdio: "inherit", windowsHide: true },
      );
    }
    if (!(await valid(temp, size, digest)))
      throw Error(
        "Verification failed. Move this file aside and retry: " + temp,
      );
    fs.renameSync(temp, file);
    console.log(name, "verified");
  }
}
download().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
