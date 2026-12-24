"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.profile = void 0;
exports.username = username;
exports.hashPassword = hashPassword;
exports.matches = matches;
exports.teacherInput = teacherInput;
const node_crypto_1 = require("node:crypto");
const evaluation_1 = require("./evaluation");
exports.profile = {
    id: true,
    name: true,
    username: true,
    role: true,
    createdAt: true,
};
function username(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}
function derive(password, salt) {
    return new Promise((resolve, reject) => (0, node_crypto_1.scrypt)(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 67108864 }, (err, key) => (err ? reject(err) : resolve(key))));
}
async function hashPassword(password) {
    const salt = (0, node_crypto_1.randomBytes)(16).toString("hex");
    return salt + ":" + (await derive(password, salt)).toString("hex");
}
async function matches(password, stored) {
    const [salt, hash] = (stored || "00000000000000000000000000000000:" + "00".repeat(64)).split(":");
    const ok = (0, node_crypto_1.timingSafeEqual)(await derive(password, salt), Buffer.from(hash, "hex"));
    return !!stored && ok;
}
async function teacherInput(input) {
    const login = username(input?.username);
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    const password = input?.password;
    (0, evaluation_1.check)(name.length >= 1 && name.length <= 100, "Enter the teacher’s full name.");
    (0, evaluation_1.check)(/^[a-z0-9][a-z0-9._-]{2,39}$/.test(login), "Use 3–40 letters, numbers, dots, underscores or hyphens. Start with a letter or number.");
    (0, evaluation_1.check)(typeof password === "string" &&
        password.length >= 10 &&
        password.length <= 200 &&
        password.trim().length > 0, "Use a password with 10 to 200 characters.");
    return { username: login, name, passwordHash: await hashPassword(password) };
}
