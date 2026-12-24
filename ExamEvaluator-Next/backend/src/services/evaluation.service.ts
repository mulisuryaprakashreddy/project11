import { REQUEST } from "@nestjs/core";
import { TeacherRequest } from "../models/account";
import { Injectable, Inject } from "@nestjs/common";
import { Evaluation } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import {
  check,
  data,
  normalizeEdits,
  Options,
  presentation,
  State,
  summary,
  totals,
} from "../models/evaluation";
import { PrismaService, read } from "./prisma.service";
import { WorkerService } from "./worker.service";

@Injectable()
export class EvaluationService {
  private get ownerId() {
    check(this.req.teacherId, "Please sign in again.", 401);
    return this.req.teacherId;
  }
  constructor(
    @Inject(REQUEST) private req: TeacherRequest,
    private db: PrismaService,
    private worker: WorkerService,
  ) {}
  async get(id: string, ready = true) {
    check(/^[a-f0-9]{16}$/.test(id), "Unknown evaluation", 404);
    const row = await this.db.evaluation.findUnique({
      where: { id, ownerId: this.ownerId },
    });
    check(row, "Unknown evaluation", 404);
    if (ready) check(row.status === "ready", "Still processing", 409);
    return row;
  }
  async history() {
    const entries = await this.db.evaluation.findMany({
      where: { ownerId: this.ownerId, examId: null },
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { students: true } } },
    });
    return entries.map((e) => ({
      ...summary(e),
      studentCount: e._count.students,
    }));
  }
  async roster(id: string) {
    await this.get(id);
    const entries = await this.db.evaluation.findMany({
      where: { ownerId: this.ownerId, examId: id },
    });
    return entries
      .map((e) => ({
        ...summary(e),
        totals: e.state ? totals(e.state as unknown as State) : undefined,
      }))
      .sort((a, b) =>
        a.classroom.roll
          .toLowerCase()
          .localeCompare(b.classroom.roll.toLowerCase()),
      );
  }
  async present(row: Evaluation) {
    const state = row.state as unknown as State;
    const suggestions = Object.keys(row.advice || {}).length
      ? await this.worker.call("advice", row.id, [row])
      : {};
    const view = presentation(state, suggestions);
    const options = row.options as unknown as Options;
    return {
      ...summary(row),
      state,
      revision: row.revision,
      subject: options.subject || "general",
      suggestions,
      ...view,
      tasks: view.tasks.map((t) => ({
        ...t,
        signature: createHash("sha256")
          .update(
            JSON.stringify([
              state.rows.find((r) => r.id === t.rid)?.maximum,
              t.label,
              state.regions.filter((g) => g.row === t.rid),
            ]),
          )
          .digest("hex"),
      })),
    };
  }
  async status(id: string) {
    const row = await this.get(id, false);
    if (row.status === "ready") return this.present(row);
    const file = path.join(data, id, "progress.json");
    const progress = fs.existsSync(file) ? read(file) : {};
    if (row.status === "failed")
      return {
        status: "failed",
        error:
          progress.error || "Job interrupted. Please start a new evaluation.",
      };
    return progress.status === "running"
      ? progress
      : { status: "running", stage: "Finishing local analysis" };
  }
  async save(id: string, body: State) {
    const e = await this.get(id);
    const stale = "This copy is out of date. Reopen the evaluation first.";
    check(e.revision === body.revision, stale, 409);
    normalizeEdits(e.state as unknown as State, body);
    const state = await this.worker.call("edit", id, [e], { data: body });
    const result = await this.db.evaluation.updateMany({
      where: { id, ownerId: this.ownerId, revision: e.revision },
      data: { state, revision: state.revision },
    });
    check(result.count, stale, 409);
    return this.present(await this.get(id));
  }
  private reserve(id: string) {
    check(
      !this.worker.active,
      "An evaluation or local suggestion is running. Wait for it to finish.",
      409,
    );
    this.worker.active = id;
  }
  async suggest(id: string, rid: string, body: any) {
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
      check(stamp === result.signature, msg, 409);
      const saved = await this.db.evaluation.updateMany({
        where: { id, ownerId: this.ownerId, revision: current.revision },
        data: { advice: { ...(current.advice as object), [rid]: result } },
      });
      check(saved.count, msg, 409);
      return result;
    } finally {
      this.worker.active = "";
    }
  }
  async create(
    form: Record<string, string>,
    files: Record<string, Express.Multer.File[]>,
  ) {
    const id = randomBytes(8).toString("hex");
    this.reserve(id);
    const dir = path.join(data, id);
    let made = false;
    try {
      const field = (k: string) => String(form[k] || "").trim();
      const parent = field("reuse");
      const src = parent ? await this.get(parent) : null;
      const count = field("question_count");
      check(
        !count || /^[1-9]\d{0,2}$/.test(count),
        "Enter a whole number from 1 to 999 or leave the question count blank.",
      );
      const classroom = Object.fromEntries(
        ["institution", "className", "section", "student", "roll"].map((k) => [
          k,
          field(k).slice(0, 120),
        ]),
      );
      const mode = field("mode"),
        subject = field("subject") || "general";
      check(
        ["balanced", "manual", "detail"].includes(mode) &&
          ["general", "math", "choice", "language", "science"].includes(
            subject,
          ),
      );
      let options: Record<string, unknown> = {
        name:
          field("name").slice(0, 90) ||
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
        check(field("exam_id") === parent, "Exam selection changed.");
        const { student, roll } = classroom;
        check(student && roll, "Enter the student name and roll number.");
        check(!src.hasStudent, "Choose a question paper and key first.");
        const students = await this.roster(parent);
        check(
          !students.some(
            (s) =>
              s.status !== "failed" &&
              s.classroom.roll.toLowerCase() === roll.toLowerCase(),
          ),
          "That roll number already exists for this exam.",
          409,
        );
        const exam = src.options as unknown as Options;
        options = {
          ...exam,
          exam_id: parent,
          name: exam.name + " / " + student,
          classroom: { ...exam.classroom, student, roll },
        };
      }
      fs.mkdirSync(dir);
      made = true;
      const roles = src ? ["s"] : files.s ? ["q", "k", "s"] : ["q", "k"];
      for (const role of roles) {
        const file = files[role]?.[0];
        check(file?.size, "Select each PDF (maximum 60 MiB each).");
        await fs.promises.writeFile(path.join(dir, role + ".pdf"), file.buffer);
      }
      await this.worker.call("prepare", id, src ? [src] : [], {
        roles,
        parent,
      });
      fs.writeFileSync(path.join(dir, "options.json"), JSON.stringify(options));
      fs.writeFileSync(
        path.join(dir, "progress.json"),
        JSON.stringify({ status: "running", stage: "Starting local worker" }),
      );
      await this.db.evaluation.create({
        data: {
          ownerId: this.ownerId,
          id,
          examId: (options.exam_id as string) || null,
          options: options as any,
          status: "running",
          hasStudent: roles.includes("s"),
        },
      });
      void this.analyze(id, dir).catch(console.error);
      return { id };
    } catch (err) {
      this.worker.active = "";
      if (made) fs.rmSync(dir, { recursive: true, force: true });
      throw err;
    }
  }
  private async analyze(id: string, dir: string) {
    try {
      await this.worker.run(dir);
      const state = read(path.join(dir, "state.json"));
      await this.db.evaluation.update({
        where: { id, ownerId: this.ownerId },
        data: { state, revision: state.revision, status: "ready" },
      });
    } catch (error) {
      console.error(error);
      await this.db.evaluation.update({
        where: { id, ownerId: this.ownerId },
        data: { status: "failed" },
      });
    } finally {
      this.worker.active = "";
    }
  }
  async remove(id: string) {
    await this.get(id, false);
    check(this.worker.active !== id, "Analysis still running", 409);
    check(
      !(await this.db.evaluation.count({
        where: { ownerId: this.ownerId, examId: id },
      })),
      "Remove linked student evaluations first.",
      409,
    );
    await this.db.evaluation.delete({ where: { id, ownerId: this.ownerId } });
    fs.rmSync(path.join(data, id), { recursive: true, force: true });
    return { removed: true };
  }
  async document(id: string, op: string, args: object = {}) {
    const records = [await this.get(id)];
    if (op === "class")
      records.push(
        ...(await this.db.evaluation.findMany({
          where: { ownerId: this.ownerId, examId: id },
        })),
      );
    return this.worker.call(op, id, records, args);
  }
}
