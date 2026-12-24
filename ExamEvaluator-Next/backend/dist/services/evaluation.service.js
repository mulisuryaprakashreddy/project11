"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EvaluationService = void 0;
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
const evaluation_1 = require("../models/evaluation");
const prisma_service_1 = require("./prisma.service");
const worker_service_1 = require("./worker.service");
let EvaluationService = class EvaluationService {
    req;
    db;
    worker;
    get ownerId() {
        (0, evaluation_1.check)(this.req.teacherId, "Please sign in again.", 401);
        return this.req.teacherId;
    }
    constructor(req, db, worker) {
        this.req = req;
        this.db = db;
        this.worker = worker;
    }
    async get(id, ready = true) {
        (0, evaluation_1.check)(/^[a-f0-9]{16}$/.test(id), "Unknown evaluation", 404);
        const row = await this.db.evaluation.findUnique({
            where: { id, ownerId: this.ownerId },
        });
        (0, evaluation_1.check)(row, "Unknown evaluation", 404);
        if (ready)
            (0, evaluation_1.check)(row.status === "ready", "Still processing", 409);
        return row;
    }
    async history() {
        const entries = await this.db.evaluation.findMany({
            where: { ownerId: this.ownerId, examId: null },
            orderBy: { updatedAt: "desc" },
            include: { _count: { select: { students: true } } },
        });
        return entries.map((e) => ({
            ...(0, evaluation_1.summary)(e),
            studentCount: e._count.students,
        }));
    }
    async roster(id) {
        await this.get(id);
        const entries = await this.db.evaluation.findMany({
            where: { ownerId: this.ownerId, examId: id },
        });
        return entries
            .map((e) => ({
            ...(0, evaluation_1.summary)(e),
            totals: e.state ? (0, evaluation_1.totals)(e.state) : undefined,
        }))
            .sort((a, b) => a.classroom.roll
            .toLowerCase()
            .localeCompare(b.classroom.roll.toLowerCase()));
    }
    async present(row) {
        const state = row.state;
        const suggestions = Object.keys(row.advice || {}).length
            ? await this.worker.call("advice", row.id, [row])
            : {};
        const view = (0, evaluation_1.presentation)(state, suggestions);
        const options = row.options;
        return {
            ...(0, evaluation_1.summary)(row),
            state,
            revision: row.revision,
            subject: options.subject || "general",
            suggestions,
            ...view,
            tasks: view.tasks.map((t) => ({
                ...t,
                signature: (0, node_crypto_1.createHash)("sha256")
                    .update(JSON.stringify([
                    state.rows.find((r) => r.id === t.rid)?.maximum,
                    t.label,
                    state.regions.filter((g) => g.row === t.rid),
                ]))
                    .digest("hex"),
            })),
        };
    }
    async status(id) {
        const row = await this.get(id, false);
        if (row.status === "ready")
            return this.present(row);
        const file = node_path_1.default.join(evaluation_1.data, id, "progress.json");
        const progress = node_fs_1.default.existsSync(file) ? (0, prisma_service_1.read)(file) : {};
        if (row.status === "failed")
            return {
                status: "failed",
                error: progress.error || "Job interrupted. Please start a new evaluation.",
            };
        return progress.status === "running"
            ? progress
            : { status: "running", stage: "Finishing local analysis" };
    }
    async save(id, body) {
        const e = await this.get(id);
        const stale = "This copy is out of date. Reopen the evaluation first.";
        (0, evaluation_1.check)(e.revision === body.revision, stale, 409);
        (0, evaluation_1.normalizeEdits)(e.state, body);
        const state = await this.worker.call("edit", id, [e], { data: body });
        const result = await this.db.evaluation.updateMany({
            where: { id, ownerId: this.ownerId, revision: e.revision },
            data: { state, revision: state.revision },
        });
        (0, evaluation_1.check)(result.count, stale, 409);
        return this.present(await this.get(id));
    }
    reserve(id) {
        (0, evaluation_1.check)(!this.worker.active, "An evaluation or local suggestion is running. Wait for it to finish.", 409);
        this.worker.active = id;
    }
    async suggest(id, rid, body) {
        this.reserve(id);
        try {
            const e = await this.get(id);
            const result = await this.worker.call("suggest", id, [e], {
                rid,
                data: body,
            });
            const current = await this.get(id);
            const stamp = await this.worker.call("stamp", id, [current], { rid });
            const msg = "The row changed during analysis. Try again.";
            (0, evaluation_1.check)(stamp === result.signature, msg, 409);
            const saved = await this.db.evaluation.updateMany({
                where: { id, ownerId: this.ownerId, revision: current.revision },
                data: { advice: { ...current.advice, [rid]: result } },
            });
            (0, evaluation_1.check)(saved.count, msg, 409);
            return result;
        }
        finally {
            this.worker.active = "";
        }
    }
    async create(form, files) {
        const id = (0, node_crypto_1.randomBytes)(8).toString("hex");
        this.reserve(id);
        const dir = node_path_1.default.join(evaluation_1.data, id);
        let made = false;
        try {
            const field = (k) => String(form[k] || "").trim();
            const parent = field("reuse");
            const src = parent ? await this.get(parent) : null;
            const count = field("question_count");
            (0, evaluation_1.check)(!count || /^[1-9]\d{0,2}$/.test(count), "Enter a whole number from 1 to 999 or leave the question count blank.");
            const classroom = Object.fromEntries(["institution", "className", "section", "student", "roll"].map((k) => [
                k,
                field(k).slice(0, 120),
            ]));
            const mode = field("mode"), subject = field("subject") || "general";
            (0, evaluation_1.check)(["balanced", "manual", "detail"].includes(mode) &&
                ["general", "math", "choice", "language", "science"].includes(subject));
            let options = {
                name: field("name").slice(0, 90) ||
                    files.q?.[0]?.originalname.replace(/\.pdf$/i, "") ||
                    "Paper " + new Date().toLocaleString(),
                mode,
                subject,
                classroom,
                question_count: count ? Number(count) : null,
                qcols: field("qcols"),
                scols: field("scols"),
                kcols: field("kcols"),
                straighten: form.straighten === "on",
                force_ocr: form.force_ocr === "on",
                native_student: form.native_student === "on",
            };
            if (src && field("exam_id")) {
                (0, evaluation_1.check)(field("exam_id") === parent, "Exam selection changed.");
                const { student, roll } = classroom;
                (0, evaluation_1.check)(student && roll, "Enter the student name and roll number.");
                (0, evaluation_1.check)(!src.hasStudent, "Choose a question paper and key first.");
                const students = await this.roster(parent);
                (0, evaluation_1.check)(!students.some((s) => s.status !== "failed" &&
                    s.classroom.roll.toLowerCase() === roll.toLowerCase()), "That roll number already exists for this exam.", 409);
                const exam = src.options;
                options = {
                    ...exam,
                    exam_id: parent,
                    name: exam.name + " / " + student,
                    classroom: { ...exam.classroom, student, roll },
                };
            }
            node_fs_1.default.mkdirSync(dir);
            made = true;
            const roles = src ? ["s"] : files.s ? ["q", "k", "s"] : ["q", "k"];
            for (const role of roles) {
                const file = files[role]?.[0];
                (0, evaluation_1.check)(file?.size, "Select each PDF (maximum 60 MiB each).");
                await node_fs_1.default.promises.writeFile(node_path_1.default.join(dir, role + ".pdf"), file.buffer);
            }
            await this.worker.call("prepare", id, src ? [src] : [], {
                roles,
                parent,
            });
            node_fs_1.default.writeFileSync(node_path_1.default.join(dir, "options.json"), JSON.stringify(options));
            node_fs_1.default.writeFileSync(node_path_1.default.join(dir, "progress.json"), JSON.stringify({ status: "running", stage: "Starting local worker" }));
            await this.db.evaluation.create({
                data: {
                    ownerId: this.ownerId,
                    id,
                    examId: options.exam_id || null,
                    options: options,
                    status: "running",
                    hasStudent: roles.includes("s"),
                },
            });
            void this.analyze(id, dir).catch(console.error);
            return { id };
        }
        catch (err) {
            this.worker.active = "";
            if (made)
                node_fs_1.default.rmSync(dir, { recursive: true, force: true });
            throw err;
        }
    }
    async analyze(id, dir) {
        try {
            await this.worker.run(dir);
            const state = (0, prisma_service_1.read)(node_path_1.default.join(dir, "state.json"));
            await this.db.evaluation.update({
                where: { id, ownerId: this.ownerId },
                data: { state, revision: state.revision, status: "ready" },
            });
        }
        catch (error) {
            console.error(error);
            await this.db.evaluation.update({
                where: { id, ownerId: this.ownerId },
                data: { status: "failed" },
            });
        }
        finally {
            this.worker.active = "";
        }
    }
    async remove(id) {
        await this.get(id, false);
        (0, evaluation_1.check)(this.worker.active !== id, "Analysis still running", 409);
        (0, evaluation_1.check)(!(await this.db.evaluation.count({
            where: { ownerId: this.ownerId, examId: id },
        })), "Remove linked student evaluations first.", 409);
        await this.db.evaluation.delete({ where: { id, ownerId: this.ownerId } });
        node_fs_1.default.rmSync(node_path_1.default.join(evaluation_1.data, id), { recursive: true, force: true });
        return { removed: true };
    }
    async document(id, op, args = {}) {
        const records = [await this.get(id)];
        if (op === "class")
            records.push(...(await this.db.evaluation.findMany({
                where: { ownerId: this.ownerId, examId: id },
            })));
        return this.worker.call(op, id, records, args);
    }
};
exports.EvaluationService = EvaluationService;
exports.EvaluationService = EvaluationService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(core_1.REQUEST)),
    __metadata("design:paramtypes", [Object, prisma_service_1.PrismaService,
        worker_service_1.WorkerService])
], EvaluationService);
