"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkerService = void 0;
const common_1 = require("@nestjs/common");
const node_child_process_1 = require("node:child_process");
const node_readline_1 = require("node:readline");
const evaluation_1 = require("../models/evaluation");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const env = { ...process.env, PYTHONUTF8: "1", EXAM_DATA: evaluation_1.data };
delete env.DATABASE_URL;
class Pipe {
    child;
    chain = Promise.resolve();
    call(request) {
        const next = this.chain.then(() => this.send(request));
        this.chain = next.catch(() => { });
        return next;
    }
    async send(request) {
        if (!this.child) {
            this.child = (0, node_child_process_1.spawn)(evaluation_1.python, ["-B", "bridge.py"], {
                cwd: evaluation_1.worker,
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
        const result = await new Promise((resolve, reject) => {
            const reader = (0, node_readline_1.createInterface)({ input: child.stdout });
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
                }
                catch (err) {
                    reject(err);
                }
            });
            child.stdin.write(JSON.stringify(request) + "\n");
        });
        (0, evaluation_1.check)(!result.error, result.error, result.status);
        return result.value;
    }
}
let WorkerService = class WorkerService {
    active = "";
    documents = new Pipe();
    vision = new Pipe();
    analysis;
    call(op, id, records, params = {}) {
        return (op === "suggest" ? this.vision : this.documents).call({
            op,
            id,
            records,
            ...params,
        });
    }
    run(folder) {
        const fd = node_fs_1.default.openSync(node_path_1.default.join(folder, "worker.log"), "w");
        return new Promise((resolve, reject) => {
            try {
                this.analysis = (0, node_child_process_1.spawn)(evaluation_1.python, ["-B", "engine.py", folder], {
                    cwd: evaluation_1.worker,
                    windowsHide: true,
                    env,
                    stdio: ["ignore", fd, fd],
                });
                this.analysis.once("error", reject);
                this.analysis.once("close", (code) => {
                    this.analysis = undefined;
                    code === 0 ? resolve() : reject(Error("Analysis failed"));
                });
            }
            finally {
                node_fs_1.default.closeSync(fd);
            }
        });
    }
    onModuleDestroy() {
        this.analysis?.kill();
        this.documents.child?.stdin.end();
        this.vision.child?.stdin.end();
    }
};
exports.WorkerService = WorkerService;
exports.WorkerService = WorkerService = __decorate([
    (0, common_1.Injectable)()
], WorkerService);
