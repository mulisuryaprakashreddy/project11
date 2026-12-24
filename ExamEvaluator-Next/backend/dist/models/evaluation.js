"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.python = exports.data = exports.worker = void 0;
exports.check = check;
exports.summary = summary;
exports.totals = totals;
exports.presentation = presentation;
exports.normalizeEdits = normalizeEdits;
const common_1 = require("@nestjs/common");
const node_path_1 = __importDefault(require("node:path"));
exports.worker = node_path_1.default.resolve(__dirname, "../../worker");
exports.data = node_path_1.default.join(exports.worker, "data");
exports.python = node_path_1.default.join(exports.worker, ".venv", "Scripts", "python.exe");
function check(ok, detail = "Invalid data", code = 400) {
    if (!ok)
        throw new common_1.HttpException({ detail }, code);
}
function summary(e) {
    const o = e.options;
    return {
        id: e.id,
        name: o.name,
        exam_id: e.examId,
        classroom: o.classroom || {},
        question_count: o.question_count,
        has_student: e.hasStudent,
        status: e.status,
    };
}
function totals(s) {
    const marked = s.rows.filter((r) => r.score != null);
    const sum = (v) => v.reduce((a, b) => a + Math.round(b * 100), 0) / 100;
    const maximum = s.rows.every((r) => r.maximum != null)
        ? sum(s.rows.map((r) => r.maximum))
        : null;
    const recheck = s.rows.some((r) => r.recheck);
    const count = s.rows.length;
    return {
        earned: sum(marked.map((r) => r.score)),
        maximum,
        count,
        marked: marked.length,
        recheck,
        completion: recheck
            ? "Check changed marks"
            : !count || marked.length !== count || maximum === null
                ? "Partial · " + marked.length + " of " + count + " marked"
                : "All marked",
    };
}
function presentation(s, advice) {
    const t = totals(s);
    const student = s.pages.s.length > 0;
    const roles = student ? ["q", "k", "s"] : ["q", "k"];
    const review = [], tasks = [];
    let keys = 0;
    for (const row of s.rows) {
        const group = s.regions.filter((g) => g.row === row.id);
        if (group.some((g) => g.role === "k"))
            keys++;
        const complete = roles.every((k) => group.some((g) => g.role === k));
        if (row.maximum === null ||
            row.recheck ||
            !complete ||
            group.some((g) => g.review.length && !g.checked))
            review.push(row.id);
        if (student)
            tasks.push({
                rid: row.id,
                label: row.label,
                result: advice[row.id],
                state: !complete || !row.maximum
                    ? "missing"
                    : advice[row.id]
                        ? "done"
                        : "queued",
            });
    }
    return {
        totals: t,
        keys,
        review,
        tasks,
        available: Object.values(advice).filter((a) => a.score != null).length,
    };
}
function normalizeEdits(old, body) {
    check(Array.isArray(body.rows) && Array.isArray(body.regions));
    for (const row of body.rows) {
        check(row && typeof row.label === "string");
        const prior = old.rows.find((r) => r.id === row.id);
        if (prior?.label === row.label)
            row.key = prior.key;
        else {
            const parts = row.label
                .trim()
                .toUpperCase()
                .replace(/^Q\.?\s*(?=\d)/, "")
                .replace(/[.(]/g, "/")
                .replace(/[) ]/g, "")
                .split("/")
                .filter(Boolean);
            if (/^\d+$/.test(parts[0]) || parts.length === 1)
                parts.unshift("MAIN");
            row.key = parts.shift() + "/" + parts.join("/").toLowerCase();
        }
        const boxes = (s) => s.regions
            .filter((g) => g.row === row.id)
            .map((g) => [g.id, g.role, g.page, g.rect, g.checked])
            .sort();
        if (prior &&
            prior.score != null &&
            prior.score === row.score &&
            JSON.stringify(boxes(old)) !== JSON.stringify(boxes(body)))
            row.recheck = true;
    }
}
