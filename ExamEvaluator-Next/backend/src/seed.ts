import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { hashPassword } from "./models/account";
const db = new PrismaClient();
async function seed() {
  const key = "initial-accounts";
  if (await db.importRecord.findUnique({ where: { name: key } })) {
    console.log("Accounts already initialized. No changes made.");
    return;
  }
  const teacher = randomBytes(15).toString("base64url");
  const admin = randomBytes(15).toString("base64url");
  const teacherHash = await hashPassword(teacher),
    adminHash = await hashPassword(admin);
  await db.$transaction(async (tx) => {
    await tx.importRecord.create({ data: { name: key } });
    const owner = await tx.user.create({
      data: {
        name: "Default Teacher",
        username: "teacher",
        role: "TEACHER",
        passwordHash: teacherHash,
      },
    });
    await tx.user.create({
      data: {
        name: "Administrator",
        username: "admin",
        role: "ADMIN",
        passwordHash: adminHash,
      },
    });
    await tx.evaluation.updateMany({
      where: { ownerId: null },
      data: { ownerId: owner.id },
    });
  });
  console.log("Save these credentials privately. They are shown only once.");
  console.log("teacher", teacher);
  console.log("admin", admin);
}
seed()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
