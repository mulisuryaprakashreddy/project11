"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api";
import {
  LEVELS,
  fillSelection,
  sectionsOf,
  withAdded,
  type AcademicUnit,
} from "@/lib/academics";
import type { ExamDetail, Teacher } from "@/lib/types";
import { useUser } from "./app-shell";
import { WhereStep } from "./where-step";

const STEPS = ["1 Where", "2 Subject details", "3 Review and confirm"];

type Form = {
  step: number;
  /** the chosen unit of each level, top down; null until the teacher chooses, so the usual chain is shown */
  sel: string[] | null;
  sections: string[];
  teacherId: string;
  name: string;
  code: string;
  exam: string;
  total: string;
  err: string;
};

/** The chain of the last subject this user created, kept in the browser so the next one starts there. */
const whereKey = (userId?: string) => "answergrade.where." + (userId ?? "");
function lastWhere(userId?: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(whereKey(userId)) ?? "[]");
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

export function Wizard() {
  const router = useRouter();
  const user = useUser();
  const admin = user?.role === "ADMIN";
  const units = useResource<AcademicUnit[]>("/academics/units");
  // units created on this screen, shown at once while the tree is read again
  const [added, setAdded] = useState<AcademicUnit[]>([]);
  const [remembered] = useState(() => lastWhere(user?.id));
  const [w, setW] = useState<Form>({
    step: 1,
    sel: null,
    sections: [],
    teacherId: "",
    name: "",
    code: "",
    exam: "",
    total: "30",
    err: "",
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Form>) =>
    setW((prev) => ({ ...prev, err: "", ...patch }));

  const all = withAdded(units.data ?? [], added);
  const byId = new Map(all.map((u) => [u.id, u]));
  const sel = w.sel ?? fillSelection(all, remembered);
  const classId = sel[LEVELS.length - 1];
  const sections = sectionsOf(all, classId);
  const complete = sel.length === LEVELS.length;
  const total = Number(w.total);

  function unitAdded(unit: AcademicUnit, level: number | "section") {
    // the answer of the server may leave out what a new unit always is
    setAdded((prev) => [...prev, { ...unit, active: unit.active ?? true }]);
    units.reload();
    if (level === "section") set({ sel, sections: [...w.sections, unit.id] });
    else set({ sel: [...sel.slice(0, level), unit.id], sections: [] });
  }
  function next() {
    const err =
      w.step === 1
        ? !complete || (sections.length > 0 && !w.sections.length)
          ? "Choose every level and at least one section."
          : admin && !w.teacherId
            ? "Choose the teacher this subject belongs to."
            : ""
        : !w.name.trim()
          ? "Enter the subject name."
          : !(total > 0)
            ? "Enter the total marks."
            : "";
    // from here on the chain is the teacher's own choice, not the suggested one
    setW((prev) => ({
      ...prev,
      sel,
      err,
      step: err ? prev.step : prev.step + 1,
    }));
  }
  async function confirm() {
    setBusy(true);
    set({});
    try {
      const exam = await api<ExamDetail>("/exams", "POST", {
        // a class without sections is sent as the class itself
        sectionIds: sections.length ? w.sections : [classId],
        subjectName: w.name.trim(),
        ...(w.code.trim() ? { subjectCode: w.code.trim() } : {}),
        ...(w.exam.trim() ? { examName: w.exam.trim() } : {}),
        totalMarks: total,
        ...(admin ? { teacherId: w.teacherId } : {}),
      });
      try {
        localStorage.setItem(whereKey(user?.id), JSON.stringify(sel));
      } catch {
        // a browser without storage only loses the shortcut
      }
      router.push(`/s/${exam.id}/papers`);
    } catch (e) {
      set({ err: (e as Error).message });
      setBusy(false);
    }
  }

  return (
    <>
      <Link href="/">‹ My subjects</Link>
      <h1 style={{ marginTop: 6 }}>Create subject</h1>
      <div className="steps">
        {STEPS.map((t, i) => (
          <span
            key={t}
            className={w.step === i + 1 ? "on" : w.step > i + 1 ? "done" : ""}
          >
            {t}
          </span>
        ))}
      </div>
      <div className="card form">
        {w.err && (
          <div className="note bad" style={{ marginBottom: 12 }} role="alert">
            {w.err}
          </div>
        )}
        {w.step === 1 &&
          (!units.data ? (
            units.error ? (
              <div className="note bad" role="alert">
                {units.error}{" "}
                <button className="link" onClick={units.reload}>
                  Try again
                </button>
              </div>
            ) : (
              <p className="muted" role="status">
                Loading the academic structure…
              </p>
            )
          ) : (
            <>
              <p className="muted" style={{ marginTop: 0 }}>
                Choose where this subject is taught. Anything that is not in a
                list yet can be added right here; you only do that once.
              </p>
              <WhereStep
                units={all}
                sel={sel}
                sections={w.sections}
                onSel={(next) =>
                  set({ sel: fillSelection(all, next), sections: [] })
                }
                onSections={(ids) => set({ sel, sections: ids })}
                onAdded={unitAdded}
              />
              {admin && (
                <TeacherPick
                  value={w.teacherId}
                  onChange={(teacherId) => set({ teacherId })}
                />
              )}
            </>
          ))}
        {w.step === 2 && (
          <>
            <label className="f">
              Subject name
              <input
                value={w.name}
                placeholder="e.g. General Science"
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>
            <label className="f">
              Subject code
              <input
                value={w.code}
                placeholder="e.g. SCI-10"
                onChange={(e) => set({ code: e.target.value })}
              />
            </label>
            <label className="f">
              Exam name
              <input
                value={w.exam}
                placeholder="e.g. Half-yearly examination 2026"
                onChange={(e) => set({ exam: e.target.value })}
              />
            </label>
            <label className="f">
              Total marks
              <input
                type="number"
                min="1"
                value={w.total}
                onChange={(e) => set({ total: e.target.value })}
              />
            </label>
          </>
        )}
        {w.step === 3 && (
          <>
            <dl>
              {LEVELS.map((level, i) => (
                <FragmentRow
                  key={level.label}
                  term={level.label}
                  value={byId.get(sel[i])?.name ?? "—"}
                />
              ))}
              <dt>Section</dt>
              <dd>
                {sections.length
                  ? w.sections.map((id) => byId.get(id)?.name).join(", ")
                  : "Whole class"}{" "}
                <button className="link" onClick={() => set({ step: 1 })}>
                  edit
                </button>
              </dd>
              <dt>Subject</dt>
              <dd>
                {w.name} {w.code ? `(${w.code})` : ""}
              </dd>
              <dt>Exam</dt>
              <dd>{w.exam || "—"}</dd>
              <dt>Total marks</dt>
              <dd>
                {w.total}{" "}
                <button className="link" onClick={() => set({ step: 2 })}>
                  edit
                </button>
              </dd>
            </dl>
            <p className="muted">
              After confirming you will be asked to upload the question paper
              and answer key.
            </p>
          </>
        )}
        <div className="row" style={{ marginTop: 14 }}>
          {w.step > 1 && (
            <button disabled={busy} onClick={() => set({ step: w.step - 1 })}>
              Back
            </button>
          )}
          <button
            className="go"
            disabled={busy || (w.step === 1 && !units.data)}
            onClick={w.step < 3 ? next : confirm}
          >
            {w.step < 3
              ? "Next"
              : busy
                ? "Creating…"
                : "Confirm and upload papers"}
          </button>
        </div>
      </div>
    </>
  );
}

function FragmentRow({ term, value }: { term: string; value: string }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </>
  );
}

/** An admin creates the subject for a teacher. */
function TeacherPick({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const teachers = useResource<Teacher[]>("/management/teachers");
  return (
    <label className="f" style={{ marginTop: 12 }}>
      Teacher
      <select
        value={value}
        disabled={!teachers.data?.length}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">
          {teachers.loading
            ? "Loading…"
            : teachers.data?.length
              ? "Select…"
              : "—"}
        </option>
        {teachers.data?.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} · {t.email}
          </option>
        ))}
      </select>
      {teachers.error && <span className="small bad">{teachers.error}</span>}
      {teachers.data?.length === 0 && (
        <span className="small">
          No teachers yet. <Link href="/teachers">Add a teacher</Link>
        </span>
      )}
    </label>
  );
}
