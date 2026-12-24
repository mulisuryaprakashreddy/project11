import { Injectable, OnModuleDestroy } from "@nestjs/common";
import {
  spawn,
  ChildProcessWithoutNullStreams,
  ChildProcess,
} from "node:child_process";
import { createInterface } from "node:readline";
import { check, data, python, worker } from "../models/evaluation";
import fs from "node:fs";
import path from "node:path";
const env = { ...process.env, PYTHONUTF8: "1", EXAM_DATA: data };
delete (env as NodeJS.ProcessEnv).DATABASE_URL;
class Pipe {
  child?: ChildProcessWithoutNullStreams;
  private chain: Promise<unknown> = Promise.resolve();
  call(request: object) {
    const next = this.chain.then(() => this.send(request));
    this.chain = next.catch(() => {});
    return next;
  }
  private async send(request: object) {
    if (!this.child) {
      this.child = spawn(python, ["-B", "bridge.py"], {
        cwd: worker,
        windowsHide: true,
        env,
      });
      this.child.stderr.pipe(process.stderr, { end: false });
      this.child.stdin.on("error", () => this.child?.kill());
      this.child.once("close", () => {
        this.child = undefined;
      });
    }
    const child = this.child;
    const result = await new Promise<any>((resolve, reject) => {
      const reader = createInterface({ input: child.stdout });
      const fail = () => {
        reader.close();
        reject(Error("Document worker stopped"));
      };
      child.once("close", fail);
      child.once("error", fail);
      reader.once("line", (line) => {
        reader.close();
        child.off("close", fail);
        child.off("error", fail);
        try {
          resolve(JSON.parse(line));
        } catch (err) {
          reject(err);
        }
      });
      child.stdin.write(JSON.stringify(request) + "\n");
    });
    check(!result.error, result.error, result.status);
    return result.value;
  }
}
@Injectable()
export class WorkerService implements OnModuleDestroy {
  active = "";
  private documents = new Pipe();
  private vision = new Pipe();
  private analysis?: ChildProcess;
  call(op: string, id: string, records: unknown[], params: object = {}) {
    return (op === "suggest" ? this.vision : this.documents).call({
      op,
      id,
      records,
      ...params,
    });
  }
  run(folder: string) {
    const fd = fs.openSync(path.join(folder, "worker.log"), "w");
    return new Promise<void>((resolve, reject) => {
      try {
        this.analysis = spawn(python, ["-B", "engine.py", folder], {
          cwd: worker,
          windowsHide: true,
          env,
          stdio: ["ignore", fd, fd],
        });
        this.analysis.once("error", reject);
        this.analysis.once("close", (code) => {
          this.analysis = undefined;
          code === 0 ? resolve() : reject(Error("Analysis failed"));
        });
      } finally {
        fs.closeSync(fd);
      }
    });
  }
  onModuleDestroy() {
    this.analysis?.kill();
    this.documents.child?.stdin.end();
    this.vision.child?.stdin.end();
  }
}
