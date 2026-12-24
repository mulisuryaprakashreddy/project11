// Browser test. Creates a temporary teacher and removes it after testing.
const { chromium } = require("../frontend/node_modules/playwright-core");
const { createApp } = require("./dist/main");
const { AuthService } = require("./dist/services/auth.service");
const { PrismaService } = require("./dist/services/prisma.service");
const { randomBytes } = require("node:crypto");
const assert = require("node:assert/strict");
async function test() {
  const app = await createApp();
  const pw = randomBytes(20).toString("hex"),
    login = "test-" + randomBytes(8).toString("hex");
  let account;
  let browser, page, api;
  const created = [];
  try {
    await app.listen(0, "127.0.0.1");
    account = await app
      .get(AuthService)
      .register({ name: "Demo teacher", username: login, password: pw });
    const db = app.get(PrismaService);
    console.log("PostgreSQL evaluations", await db.evaluation.count());
    const url = await app.getUrl();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e);
      console.error(e);
    });
    page.on("console", (m) => {
      if (m.type() === "error") console.error(m.text().slice(0, 220));
    });
    page.on("response", async (r) => {
      if (r.status() >= 400)
        console.log(r.status(), r.url(), (await r.text()).slice(0, 130));
      if (
        r.request().method() === "POST" &&
        r.url() === url + "/api/jobs" &&
        r.ok()
      )
        created.push((await r.json()).id);
    });
    const realAI = process.argv.includes("--ai");
    if (!realAI)
      await page.route("**/suggest/*", (r) =>
        r.fulfill({ json: { score: null, reason: "UI test" } }),
      );
    page.setDefaultTimeout(15000);
    api = page.request;
    assert.equal((await api.get(url + "/api/jobs")).status(), 401);
    await page.goto(url);
    await page.fill("#username", login);
    await page.fill("#password", pw);
    await page.click("#loginForm button.primary");
    for (const [k, v] of Object.entries({
      institution: "Demo",
      className: "10",
      section: "A",
    }))
      await page.fill("#" + k, v);
    await page.click("#classForm button");
    await page.waitForSelector("#upload");
    console.log("Login and class OK");
    const demo = "worker/examples/teacher-demo/";
    await page.fill("[name=name]", "Temporary browser test");
    await page.fill("#questionCount", "5");
    await page.setInputFiles("[name=q]", demo + "01-questions.pdf");
    await page.setInputFiles("[name=k]", demo + "02-answer-key.pdf");
    await page.click("#submit");
    await page.waitForSelector("#nextPage", { timeout: 45000 });
    console.log("Preview", await page.textContent("#examHint"));
    await page.click("#nextPage");
    await page.click("#createStudent");
    await page.fill("[name=student]", "Demo Student");
    await page.fill("[name=roll]", "01");
    await page.setInputFiles("[name=s]", demo + "03-handwritten-student.pdf");
    const firstAI = realAI
      ? page.waitForResponse((r) => r.url().includes("/suggest/"), {
          timeout: 300000,
        })
      : null;
    await page.click("#evaluate");
    await page.waitForSelector("#rows .grade", { timeout: 80000 });
    if (realAI) await page.click("#pause");
    assert.equal(await page.locator("#rows .grade").count(), 6);
    const exam = url + "/api/jobs/" + created[0],
      student = url + "/api/jobs/" + created[1];
    const original = await (await api.get(student)).json();
    assert.equal(
      original.state.regions.filter((g) => g.role === "s" && g.row).length,
      6,
    );
    if (realAI) {
      const reply = await firstAI;
      assert.ok(reply.ok());
      console.log("Model response", (await reply.json()).score);
    }
    console.log("6 rows linked");
    const mark = page.locator("#rows .grade input").first();
    const save = page.waitForResponse((r) => r.request().method() === "PUT");
    await mark.fill("1.5");
    await mark.blur();
    assert.ok((await save).ok());
    const note = page.locator("#rows .grade textarea").first();
    const saveNote = page.waitForResponse(
      (r) => r.request().method() === "PUT",
    );
    await note.fill("Example feedback");
    await note.blur();
    assert.ok((await saveNote).ok());
    const state = await (await api.get(student)).json();
    assert.equal(state.totals.earned, 1.5);
    if (realAI) assert.equal(Object.keys(state.suggestions).length, 1);
    assert.equal(state.state.rows[0].comment, "Example feedback");
    assert.equal(
      (
        await api.put(student, {
          headers: { "X-Exam": "local" },
          data: original.state,
        })
      ).status(),
      409,
    );
    assert.equal(
      (await api.delete(exam, { headers: { "X-Exam": "local" } })).status(),
      409,
    );
    await page.click("#proceed");
    await page.click("#resultsRows tr");
    await page.waitForSelector("#studentReport[open]");
    assert.match(await page.textContent("#reportRows"), /Example feedback/);
    console.log("Saved grades, revision checks, report OK");
    for (const endpoint of [
      student + "/marks.csv",
      exam + "/class.csv",
      student + "/screenshots.zip",
      student + "/page/s/1?original=true",
      student + "/crop/s/1?rect=0,0,1,1",
    ]) {
      const res = await api.get(endpoint);
      assert.ok(res.ok(), endpoint);
      const body = await res.body();
      assert.ok(body.length > 100);
      if (endpoint.endsWith("csv"))
        assert.match(body.toString(), /Example feedback/);
      console.log(endpoint.split("/").at(-1), body.length);
    }
    assert.deepEqual(errors, []);
    console.log("PASS");
  } catch (e) {
    if (page)
      console.log(
        await page.evaluate(() =>
          [
            "message",
            "loginError",
            "studentError",
            "progress",
            "rosterProgress",
          ].map((k) => document.getElementById(k)?.textContent),
        ),
      );
    throw e;
  } finally {
    for (const id of created.reverse()) {
      const r = await api.delete((await app.getUrl()) + "/api/jobs/" + id, {
        headers: { "X-Exam": "local" },
      });
      if (!r.ok()) console.log("Test record retained", id);
    }
    await browser?.close();
    if (account) await app.get(AuthService).remove(account.id);
    await app.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
