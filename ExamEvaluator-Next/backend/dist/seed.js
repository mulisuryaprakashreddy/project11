"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const client_1 = require("@prisma/client");
const node_crypto_1 = require("node:crypto");
const account_1 = require("./models/account");
const db = new client_1.PrismaClient();
async function seed() {
    const key = "initial-accounts";
    if (await db.importRecord.findUnique({ where: { name: key } })) {
        console.log("Accounts already initialized. No changes made.");
        return;
    }
    const teacher = (0, node_crypto_1.randomBytes)(15).toString("base64url");
    const admin = (0, node_crypto_1.randomBytes)(15).toString("base64url");
    const teacherHash = await (0, account_1.hashPassword)(teacher), adminHash = await (0, account_1.hashPassword)(admin);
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
