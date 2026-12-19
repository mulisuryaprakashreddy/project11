"use client";
import { paperIssues, paperTotal } from "@/lib/paper";
import type { Paper, Question } from "@/lib/structure";
import type { Checked, ExamDetail } from "@/lib/types";
import { count } from "@/lib/words";
import type { SaveState } from "../exam-shell";

function SaveMark({
  save,
  error,
  onRetry,
}: {
  save: SaveState;
  error: string;
  onRetry: () => void;
}) {
  if (save === "idle") return null;
  if (save === "error")
    return (
      <span className="small bad" role="alert">
        Not saved: {error}{" "}
        <button className="link" onClick={onRetry}>
          Try again
        </button>
      </span>
    );
  return (
    <span className="muted small" role="status">
      {save === "saving" ? "Saving…" : "Saved ✓"}
    </span>
  );
}

/** The number board: one tile per question, with the checks that the marks add up. */
export function Board({
  exam,
  paper,
  checked,
  selected,
  busy,
  save,
  saveError,
  onRetrySave,
  onPick,
  onAdd,
  onConfirm,
  onReupload,
}: {
  exam: ExamDetail;
  paper: Paper;
  checked: Checked;
  selected: string | null;
  busy: boolean;
  save: SaveState;
  saveError: string;
  onRetrySave: () => void;
  onPick: (id: string) => void;
  onAdd: (section: string) => void;
  onConfirm: () => void;
  onReupload: () => void;
}) {
  const t = paperTotal(paper);
  const n = paper.questions.length;
  const ck = paper.questions.filter((q) => checked[q.id]).length;
  const flags = paper.questions.filter(
    (q) => q.flags?.length && !checked[q.id],
  ).length;
  const issues = paperIssues(paper);
  const match = t === Number(exam.total);
  const known = new Set(paper.sections.map((s) => s.id));
  const groups: {
    id: string;
    title: string;
    choice?: boolean;
    questions: Question[];
  }[] = [
    ...paper.sections.map((sec) => ({
      id: sec.id,
      title: sec.title ? `Section ${sec.id} · ${sec.title}` : `Section ${sec.id}`,
      choice: !!sec.choice,
      questions: paper.questions.filter((q) => q.section === sec.id),
    })),
  ];
  const loose = paper.questions.filter((q) => !known.has(q.section));
  if (loose.length || !groups.length)
    groups.push({
      id: loose[0]?.section ?? "A",
      title: groups.length ? "Not in a section" : "Questions",
      questions: loose,
    });
  return (
    <div className="card">
      <div className="bhead">
        <b>{count(n, "question")}</b>
        <span className={"pill" + (match ? "" : " bad")}>
          {t} of {exam.total} marks{match ? "" : " · mismatch"}
        </span>
        <span className={"pill" + (ck === n ? " ok" : "")}>
          {ck} of {n} checked
        </span>
        {flags > 0 && <span className="pill warn">{flags} to look at</span>}
        <span className="grow" />
        <SaveMark save={save} error={saveError} onRetry={onRetrySave} />
        {exam.status === "confirmed" ? (
          <span className="pill ok">Paper confirmed ✓</span>
        ) : (
          <button className="go" disabled={busy} onClick={onConfirm}>
            Confirm paper
          </button>
        )}
      </div>
      {(issues.length > 0 || !!paper.warnings?.length) && (
        <div className="issues">
          {issues.map((x) => (
            <div className="note bad" key={x}>
              {x}
            </div>
          ))}
          {paper.warnings?.map((x, i) => (
            <div className="note" key={i}>
              {x}
            </div>
          ))}
        </div>
      )}
      <div className="bbody">
        {groups.map((g) => (
          <div className="bsec" key={g.id + g.title}>
            <span className="cap">
              {g.title}
              {g.choice && (
                <span className="pill q choice">
                  one of these sections is answered
                </span>
              )}
            </span>
            <div className="tiles">
              {g.questions.map((x) => (
                <button
                  key={x.id}
                  className={
                    "tile" +
                    (x.id === selected ? " on" : "") +
                    (checked[x.id] ? " done" : "") +
                    (x.flags?.length && !checked[x.id] ? " flag" : "")
                  }
                  onClick={() => onPick(x.id)}
                >
                  {x.number}
                </button>
              ))}
              <button
                className="tile add"
                title={`Add a question to section ${g.id}`}
                onClick={() => onAdd(g.id)}
              >
                +
              </button>
            </div>
          </div>
        ))}
        <div className="legend">
          <span>
            <i className="l-on" />
            open now
          </span>
          <span>
            <i className="l-done" />
            checked
          </span>
          <span>
            <i />
            not checked yet
          </span>
          <span>
            <i className="l-flag" />
            needs a look
          </span>
          <span className="grow" />
          <button className="link small" disabled={busy} onClick={onReupload}>
            Upload different files
          </button>
        </div>
      </div>
    </div>
  );
}
