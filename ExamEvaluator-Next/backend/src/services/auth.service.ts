import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { check } from "../models/evaluation";
import {
  profile,
  username,
  teacherInput,
  matches,
  TeacherRequest,
} from "../models/account";
import { PrismaService } from "./prisma.service";
const cookie = "paperbench_teacher";
@Injectable()
export class AuthService {
  constructor(private db: PrismaService) {}
  private sessions = new Map<string, { userId: string; until: number }>();
  private attempts: number[] = [];
  private token(req: Request) {
    return (
      /(?:^|;\s*)paperbench_teacher=([^;]+)/.exec(
        req.headers.cookie || "",
      )?.[1] || ""
    );
  }
  async current(req: Request) {
    const token = this.token(req);
    const session = this.sessions.get(token);
    if (!session || session.until <= Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return this.db.user.findUnique({
      where: { id: session.userId },
      select: profile,
    });
  }
  async login(req: Request, res: Response) {
    const now = Date.now();
    this.attempts = this.attempts.filter((t) => t > now - 60000);
    check(
      this.attempts.length < 8,
      "Too many attempts. Try again in one minute.",
      429,
    );
    this.attempts.push(now);
    const { username: login, password } = req.body || {};
    const user = await this.db.user.findUnique({
      where: { username: username(login) },
    });
    const valid =
      typeof password === "string" &&
      password.length <= 200 &&
      (await matches(password, user?.passwordHash));
    check(user && valid, "Incorrect username or password.", 401);
    this.attempts = [];
    for (const [key, value] of this.sessions)
      if (value.until <= now) this.sessions.delete(key);
    this.sessions.delete(this.token(req));
    const token = randomBytes(32).toString("base64url");
    this.sessions.set(token, { userId: user.id, until: now + 28800000 });
    res.cookie(cookie, token, {
      httpOnly: true,
      sameSite: "strict",
      maxAge: 28800000,
    });
    return { ok: true, role: user.role, id: user.id };
  }
  logout(req: Request, res: Response) {
    this.sessions.delete(this.token(req));
    res.clearCookie(cookie);
    return { ok: true };
  }
  async register(body: Record<string, unknown>) {
    const data = await teacherInput(body);
    try {
      return await this.db.user.create({
        data: { ...data, role: "TEACHER" },
        select: profile,
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2002"
      )
        check(false, "That username is already taken.", 409);
      throw e;
    }
  }
  teachers() {
    return this.db.user.findMany({
      where: { role: "TEACHER" },
      select: { ...profile, _count: { select: { evaluations: true } } },
      orderBy: [{ createdAt: "desc" }, { username: "asc" }],
    });
  }
  async remove(id: string) {
    const result = await this.db.user.deleteMany({
      where: { id, role: "TEACHER" },
    });
    check(result.count, "Teacher not found.", 404);
    for (const [token, s] of this.sessions)
      if (s.userId === id) this.sessions.delete(token);
    return { removed: true };
  }
}
@Injectable()
export class TeacherGuard implements CanActivate {
  constructor(private auth: AuthService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<TeacherRequest>();
    const user = await this.auth.current(req);
    check(user, "Please sign in again.", 401);
    check(user.role === "TEACHER", "Teacher access required.", 403);
    req.teacherId = user.id;
    return true;
  }
}
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private auth: AuthService) {}
  async canActivate(ctx: ExecutionContext) {
    const user = await this.auth.current(ctx.switchToHttp().getRequest());
    check(user, "Please sign in again.", 401);
    check(user.role === "ADMIN", "Administrator access required.", 403);
    return true;
  }
}
