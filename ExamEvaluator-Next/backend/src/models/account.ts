import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Request } from "express";
import { check } from "./evaluation";
export const profile = {
  id: true,
  name: true,
  username: true,
  role: true,
  createdAt: true,
} as const;
export type TeacherRequest = Request & { teacherId?: string };
export function username(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 1, maxmem: 67108864 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await derive(password, salt)).toString("hex");
}
export async function matches(password: string, stored?: string) {
  const [salt, hash] = (
    stored || "00000000000000000000000000000000:" + "00".repeat(64)
  ).split(":");
  const ok = timingSafeEqual(
    await derive(password, salt),
    Buffer.from(hash, "hex"),
  );
  return !!stored && ok;
}
export async function teacherInput(input: Record<string, unknown>) {
  const login = username(input?.username);
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  const password = input?.password;
  check(
    name.length >= 1 && name.length <= 100,
    "Enter the teacher’s full name.",
  );
  check(
    /^[a-z0-9][a-z0-9._-]{2,39}$/.test(login),
    "Use 3–40 letters, numbers, dots, underscores or hyphens. Start with a letter or number.",
  );
  check(
    typeof password === "string" &&
      password.length >= 10 &&
      password.length <= 200 &&
      password.trim().length > 0,
    "Use a password with 10 to 200 characters.",
  );
  return { username: login, name, passwordHash: await hashPassword(password) };
}
