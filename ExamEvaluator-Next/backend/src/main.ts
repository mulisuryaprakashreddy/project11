import "reflect-metadata";
import { AdminController } from "./controllers/admin.controller";
import { config } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { Module, HttpException } from "@nestjs/common";
import { NestExpressApplication } from "@nestjs/platform-express";
import { Request, Response, NextFunction } from "express";
import path from "node:path";
import { EvaluationController } from "./controllers/evaluation.controller";
import { DocumentController } from "./controllers/document.controller";
import { AuthController } from "./controllers/auth.controller";
import { EvaluationService } from "./services/evaluation.service";
import { WorkerService } from "./services/worker.service";
import { PrismaService } from "./services/prisma.service";
import { AuthService } from "./services/auth.service";
config({ path: path.resolve(__dirname, "../.env"), quiet: true });
@Module({
  controllers: [
    AdminController,
    AuthController,
    EvaluationController,
    DocumentController,
  ],
  providers: [PrismaService, EvaluationService, AuthService, WorkerService],
})
export class AppModule {}
export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ["error", "warn"],
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!["localhost", "127.0.0.1"].includes(req.hostname))
      return res.sendStatus(403);
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'",
    });
    if (!["GET", "HEAD"].includes(req.method)) {
      if (
        req.get("x-exam") !== "local" ||
        !["same-origin", "none"].includes(
          req.get("sec-fetch-site") || "none",
        ) ||
        (req.get("origin") && req.get("origin") !== "http://" + req.get("host"))
      )
        return res.status(403).json({ detail: "Local requests only" });
      const size = Number(
        req.get("content-length") ?? (req.method === "DELETE" ? 0 : NaN),
      );
      if (
        !Number.isFinite(size) ||
        size >
          (req.path === "/api/jobs" ? 3 * 60 * 1024 * 1024 + 100000 : 6000000)
      )
        return res
          .status(413)
          .json({ detail: "Request too large or missing length" });
    }
    next();
  });
  app.useBodyParser("json", { limit: 6000000 });
  app.useStaticAssets(path.resolve(__dirname, "../../frontend/out"));
  app.useGlobalFilters({
    catch(error, host) {
      const http = error instanceof HttpException;
      if (!http) console.error(error);
      const info: any = http ? error.getResponse() : {};
      host
        .switchToHttp()
        .getResponse<Response>()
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
      require("node:child_process").spawn(
        "explorer.exe",
        ["http://127.0.0.1:8765"],
        { windowsHide: true },
      );
  });
