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
exports.PrismaService = void 0;
exports.read = read;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const evaluation_1 = require("../models/evaluation");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
function read(file) {
    return JSON.parse(node_fs_1.default.readFileSync(file, "utf8"));
}
let PrismaService = class PrismaService extends client_1.PrismaClient {
    async onModuleInit() {
        await this.$connect();
        await this.evaluation.updateMany({
            where: { status: "running" },
            data: { status: "failed" },
        });
        // Import only once. Later edits and suggestions live exclusively in PostgreSQL.
        if (await this.importRecord.findUnique({ where: { name: "original" } }))
            return;
        const owner = await this.user.findFirstOrThrow({
            where: { username: "teacher", role: "TEACHER" },
        });
        const rows = node_fs_1.default
            .readdirSync(evaluation_1.data)
            .filter((id) => /^[a-f0-9]{16}$/.test(id))
            .map((id) => {
            const dir = node_path_1.default.join(evaluation_1.data, id);
            const options = read(node_path_1.default.join(dir, "options.json"));
            const optional = (name) => node_fs_1.default.existsSync(node_path_1.default.join(dir, name))
                ? read(node_path_1.default.join(dir, name))
                : undefined;
            const state = optional("state.json");
            return {
                id,
                ownerId: owner.id,
                options,
                state,
                revision: state?.revision || 0,
                examId: options.exam_id || null,
                status: state ? "ready" : "failed",
                advice: optional("advice.json") || {},
                hasStudent: node_fs_1.default.existsSync(node_path_1.default.join(dir, "s.pdf")),
                updatedAt: node_fs_1.default.statSync(dir).mtime,
            };
        });
        await this.$transaction([
            this.evaluation.createMany({ data: rows }),
            this.importRecord.create({ data: { name: "original" } }),
        ]);
    }
    async onModuleDestroy() {
        await this.$disconnect();
    }
};
exports.PrismaService = PrismaService;
exports.PrismaService = PrismaService = __decorate([
    (0, common_1.Injectable)()
], PrismaService);
