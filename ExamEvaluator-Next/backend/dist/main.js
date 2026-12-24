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
exports.AppModule = void 0;
exports.createApp = createApp;
require("reflect-metadata");
const admin_controller_1 = require("./controllers/admin.controller");
const dotenv_1 = require("dotenv");
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const node_path_1 = __importDefault(require("node:path"));
const evaluation_controller_1 = require("./controllers/evaluation.controller");
const document_controller_1 = require("./controllers/document.controller");
const auth_controller_1 = require("./controllers/auth.controller");
const evaluation_service_1 = require("./services/evaluation.service");
const worker_service_1 = require("./services/worker.service");
const prisma_service_1 = require("./services/prisma.service");
const auth_service_1 = require("./services/auth.service");
(0, dotenv_1.config)({ path: node_path_1.default.resolve(__dirname, "../.env"), quiet: true });
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        controllers: [
            admin_controller_1.AdminController,
            auth_controller_1.AuthController,
            evaluation_controller_1.EvaluationController,
            document_controller_1.DocumentController,
        ],
        providers: [prisma_service_1.PrismaService, evaluation_service_1.EvaluationService, auth_service_1.AuthService, worker_service_1.WorkerService],
    })
], AppModule);
async function createApp() {
    const app = await core_1.NestFactory.create(AppModule, {
        logger: ["error", "warn"],
    });
    app.use((req, res, next) => {
        if (!["localhost", "127.0.0.1"].includes(req.hostname))
            return res.sendStatus(403);
        res.set({
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'",
        });
        if (!["GET", "HEAD"].includes(req.method)) {
            if (req.get("x-exam") !== "local" ||
                !["same-origin", "none"].includes(req.get("sec-fetch-site") || "none") ||
                (req.get("origin") && req.get("origin") !== "http://" + req.get("host")))
                return res.status(403).json({ detail: "Local requests only" });
            const size = Number(req.get("content-length") ?? (req.method === "DELETE" ? 0 : NaN));
            if (!Number.isFinite(size) ||
                size >
                    (req.path === "/api/jobs" ? 3 * 60 * 1024 * 1024 + 100000 : 6000000))
                return res
                    .status(413)
                    .json({ detail: "Request too large or missing length" });
        }
        next();
    });
    app.useBodyParser("json", { limit: 6000000 });
    app.useStaticAssets(node_path_1.default.resolve(__dirname, "../../frontend/out"));
    app.useGlobalFilters({
        catch(error, host) {
            const http = error instanceof common_1.HttpException;
            if (!http)
                console.error(error);
            const info = http ? error.getResponse() : {};
            host
                .switchToHttp()
                .getResponse()
                .status(http ? error.getStatus() : 500)
                .json({
                detail: info.detail || info.message || "Local processing error.",
            });
        },
    });
    return app;
}
if (require.main === module)
    void createApp().then(async (app) => {
        app.enableShutdownHooks();
        await app.listen(8765, "127.0.0.1");
        console.log("Paperbench is ready at http://127.0.0.1:8765");
        if (process.argv.includes("--open"))
            require("node:child_process").spawn("explorer.exe", ["http://127.0.0.1:8765"], { windowsHide: true });
    });
