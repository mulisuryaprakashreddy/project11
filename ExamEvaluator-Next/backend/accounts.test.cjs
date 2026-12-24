// Run with the server closed. Only disposable test users are created.
const { createApp } = require("./dist/main");
const { PrismaService } = require("./dist/services/prisma.service");
const { hashPassword } = require("./dist/models/account");
const { randomBytes } = require("node:crypto");
const { chromium } = require("../frontend/node_modules/playwright-core");
const assert = require("node:assert/strict");
async function test() {
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const url = await app.getUrl(),
    db = app.get(PrismaService);
  const prefix = "test-" + randomBytes(9).toString("hex"),
    pw = randomBytes(16).toString("hex");
  const teacher = prefix + "t",
    added = prefix + "b",
    admin = prefix + "a";
  let browser;
  try {
    const manager = await db.user.create({
      data: {
        username: admin,
        name: "Test Admin",
        role: "ADMIN",
        passwordHash: await hashPassword(pw),
      },
    });
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const t = await browser.newPage(),
      a = await browser.newPage();
    const errors = [];
    for (const page of [t, a]) {
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(e));
    }
    async function form(p, user) {
      for (const [field, v] of Object.entries({
        name: "Test Teacher",
        username: user,
        password: pw,
        confirm: pw,
      }))
        await p.fill("[name=" + field + "]", v);
      await p.click(".teacherForm .primary");
    }
    async function login(p, user) {
      await p.goto(url);
      await p.fill("#username", user);
      await p.fill("#password", pw);
      await p.click("#loginForm .primary");
    }
    await t.goto(url);
    await t.click('a[href="/register/"]');
    await form(t, teacher);
    await t.waitForSelector("[role=status]");
    await login(t, teacher);
    await t.waitForSelector("#classForm");
    assert.deepEqual(await (await t.request.get(url + "/api/jobs")).json(), []);
    const other = await db.evaluation.findFirst();
    if (other)
      for (const endpoint of ["", "/students", "/marks.csv", "/page/q/1"])
        assert.equal(
          (
            await t.request.get(url + "/api/jobs/" + other.id + endpoint)
          ).status(),
          404,
        );
    assert.equal(
      (await t.request.get(url + "/api/admin/teachers")).status(),
      403,
    );
    console.log("Registration and teacher isolation passed");
    await login(a, admin);
    await a.waitForSelector('button[aria-label="Delete ' + teacher + '"]');
    assert.equal((await a.request.get(url + "/api/jobs")).status(), 403);
    assert.equal(
      (
        await a.request.delete(url + "/api/admin/teachers/" + manager.id, {
          headers: { "X-Exam": "local" },
        })
      ).status(),
      404,
    );
    await a.click("main button.primary");
    await form(a, added);
    await a.waitForSelector('button[aria-label="Delete ' + added + '"]');
    await a.reload();
    for (const user of [added, teacher]) {
      const button = a.locator('button[aria-label="Delete ' + user + '"]');
      await button.click();
      await a.click("dialog[open] .danger");
      await button.waitFor({ state: "detached" });
    }
    assert.equal((await t.request.get(url + "/api/jobs")).status(), 401);
    assert.equal(
      await db.user.count({ where: { username: { in: [teacher, added] } } }),
      0,
    );
    assert.deepEqual(errors, []);
    console.log("Admin listing, creation, deletion, session revocation passed");
  } finally {
    await browser?.close();
    await db.user.deleteMany({
      where: { username: { in: [teacher, added, admin] } },
    });
    await app.close();
  }
}
test().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
