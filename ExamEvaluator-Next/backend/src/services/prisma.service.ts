import { Injectable, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { data } from "../models/evaluation";
import fs from "node:fs";
import path from "node:path";
export function read(file: string) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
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
    const rows = fs
      .readdirSync(data)
      .filter((id) => /^[a-f0-9]{16}$/.test(id))
      .map((id) => {
        const dir = path.join(data, id);
        const options = read(path.join(dir, "options.json"));
        const optional = (name: string) =>
          fs.existsSync(path.join(dir, name))
            ? read(path.join(dir, name))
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
          hasStudent: fs.existsSync(path.join(dir, "s.pdf")),
          updatedAt: fs.statSync(dir).mtime,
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
}
