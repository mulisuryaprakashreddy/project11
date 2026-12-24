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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminGuard = exports.TeacherGuard = exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const client_1 = require("@prisma/client");
const evaluation_1 = require("../models/evaluation");
const account_1 = require("../models/account");
const prisma_service_1 = require("./prisma.service");
const cookie = "paperbench_teacher";
let AuthService = class AuthService {
    db;
    constructor(db) {
        this.db = db;
    }
    sessions = new Map();
    attempts = [];
    token(req) {
        return (/(?:^|;\s*)paperbench_teacher=([^;]+)/.exec(req.headers.cookie || "")?.[1] || "");
    }
    async current(req) {
        const token = this.token(req);
        const session = this.sessions.get(token);
        if (!session || session.until <= Date.now()) {
            this.sessions.delete(token);
            return null;
        }
        return this.db.user.findUnique({
            where: { id: session.userId },
            select: account_1.profile,
        });
    }
    async login(req, res) {
        const now = Date.now();
        this.attempts = this.attempts.filter((t) => t > now - 60000);
        (0, evaluation_1.check)(this.attempts.length < 8, "Too many attempts. Try again in one minute.", 429);
        this.attempts.push(now);
        const { username: login, password } = req.body || {};
        const user = await this.db.user.findUnique({
            where: { username: (0, account_1.username)(login) },
        });
        const valid = typeof password === "string" &&
            password.length <= 200 &&
            (await (0, account_1.matches)(password, user?.passwordHash));
        (0, evaluation_1.check)(user && valid, "Incorrect username or password.", 401);
        this.attempts = [];
        for (const [key, value] of this.sessions)
            if (value.until <= now)
                this.sessions.delete(key);
        this.sessions.delete(this.token(req));
        const token = (0, node_crypto_1.randomBytes)(32).toString("base64url");
        this.sessions.set(token, { userId: user.id, until: now + 28800000 });
        res.cookie(cookie, token, {
            httpOnly: true,
            sameSite: "strict",
            maxAge: 28800000,
        });
        return { ok: true, role: user.role, id: user.id };
    }
    logout(req, res) {
        this.sessions.delete(this.token(req));
        res.clearCookie(cookie);
        return { ok: true };
    }
    async register(body) {
        const data = await (0, account_1.teacherInput)(body);
        try {
            return await this.db.user.create({
                data: { ...data, role: "TEACHER" },
                select: account_1.profile,
            });
        }
        catch (e) {
            if (e instanceof client_1.Prisma.PrismaClientKnownRequestError &&
                e.code === "P2002")
                (0, evaluation_1.check)(false, "That username is already taken.", 409);
            throw e;
        }
    }
    teachers() {
        return this.db.user.findMany({
            where: { role: "TEACHER" },
            select: { ...account_1.profile, _count: { select: { evaluations: true } } },
            orderBy: [{ createdAt: "desc" }, { username: "asc" }],
        });
    }
    async remove(id) {
        const result = await this.db.user.deleteMany({
            where: { id, role: "TEACHER" },
        });
        (0, evaluation_1.check)(result.count, "Teacher not found.", 404);
        for (const [token, s] of this.sessions)
            if (s.userId === id)
                this.sessions.delete(token);
        return { removed: true };
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AuthService);
let TeacherGuard = class TeacherGuard {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    async canActivate(ctx) {
        const req = ctx.switchToHttp().getRequest();
        const user = await this.auth.current(req);
        (0, evaluation_1.check)(user, "Please sign in again.", 401);
        (0, evaluation_1.check)(user.role === "TEACHER", "Teacher access required.", 403);
        req.teacherId = user.id;
        return true;
    }
};
exports.TeacherGuard = TeacherGuard;
exports.TeacherGuard = TeacherGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [AuthService])
], TeacherGuard);
let AdminGuard = class AdminGuard {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    async canActivate(ctx) {
        const user = await this.auth.current(ctx.switchToHttp().getRequest());
        (0, evaluation_1.check)(user, "Please sign in again.", 401);
        (0, evaluation_1.check)(user.role === "ADMIN", "Administrator access required.", 403);
        return true;
    }
};
exports.AdminGuard = AdminGuard;
exports.AdminGuard = AdminGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [AuthService])
], AdminGuard);
