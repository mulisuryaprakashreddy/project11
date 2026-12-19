"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useSheet } from "@/hooks/use-sheet";
import { isDone, useStudents } from "@/hooks/use-students";
import { api } from "@/lib/api";
import { approvedNote, count } from "@/lib/words";
import {
  ans,
  attention,
  counted,
  draftToSettle,
  earned,
  finalToSend,
  got,
  score,
  side,
  stateOf,
  suggested,
  total,
  waiting,
  waitingOf,
} from "@/lib/marks";
import { sharedOf } from "@/lib/paper";
import type { Answer, Paper, Question } from "@/lib/structure";
import type { SheetDetail } from "@/lib/types";
import { Blocks } from "../blocks";
import { PagesContext } from "../crop";
import { useExam } from "../exam-shell";
import { KeyView, QBody } from "../question-view";
import { AnswerImage, AnswerText } from "./hand";

/** `/s/[id]/eval` without a student: go to the first evaluated one. */
export function EvalIndex() {
  const { exam, paperSaved } = useExam();
  const router = useRouter();
  const { rows, error, reload } = useStudents(exam.id, paperSaved);
  const first = rows?.find(isDone);
  useEffect(() => {
    if (first) router.replace(`/s/${exam.id}/eval/${first.id}`);
  }, [first, exam.id, router]);
  if (error)
    return (
      <div className="note bad" role="alert">
        {error}{" "}
        <button className="link" onClick={reload}>
          Try again
        </button>
      </div>
    );
  if (!rows || first)
    return (
      <p className="muted" role="status">
        Loading the marking…
      </p>
    );
  return (
    <div className="card pad">
      No evaluated sheets yet. Add students and confirm what was read first.{" "}
      <Link href={`/s/${exam.id}/students`}>Go to Students</Link>
    </div>
  );
}

type Patch = {
  alt?: 0 | 1;
  tick?: { index: number; value: boolean };
  final?: number;
  approved?: boolean;
};

/** The key side of one answer: value points to tick, or the objective key and how it matched. */
function KeyCol({
  paper,
  q,
  a,
  onTick,
  judging,
}: {
  paper: Paper;
  q: Question;
  a: Answer;
  onTick: (index: number, value: boolean) => void;
  /** the marking model is at work on this sheet */
  judging?: boolean;
}) {
  if (q.type !== "written") {
    const sg = suggested(q, a);
    return (
      <>
        <KeyView paper={paper} q={q} a={a} />
        <div style={{ marginTop: 6 }}>
          {!a.blocks.length ? null : a.final != null ? (
            <span className="pill q">set by you</span>
          ) : a.auto == null ? (
            <span className="pill warn">you mark this</span>
          ) : sg === q.marks ? (
            <span className="pill ok">matches</span>
          ) : sg ? (
            <span className="pill warn">partly matches</span>
          ) : (
            <span className="pill bad">does not match</span>
          )}
        </div>
      </>
    );
  }
  // the marking model has not reached this answer yet
  const pending =
    judging && a.blocks.length > 0 && (side(q, a).points ?? []).some((p, i) => p.by === "ai" && a.ticks[i] == null);
  return (
    <div className="keycol">
      {pending && <span className="spin corner" role="status" aria-label="Being marked by meaning" title="Being marked by meaning" />}
      {(side(q, a).points ?? []).map((p, i) => {
        const t = a.blocks.length ? a.ticks[i] : false;
        const gave = earned(t, p.marks);
        // a number is what the marking model gave; in full or nothing it shows as a tick or a cross
        const full = t === true || (typeof t === "number" && gave >= p.marks);
        const none = t === false || (typeof t === "number" && gave === 0);
        const proof = a.evidence?.[i];
        return (
          <div
            className={"tick " + (full ? "y" : none ? "n" : t == null ? "w" : "p")}
            key={i}
          >
            <button
              disabled={!a.blocks.length}
              title="Click to give this point in full, or take it away"
              onClick={() => onTick(i, !full)}
            >
              {full ? "✓" : none ? "✗" : t == null ? "?" : "½"}
            </button>
            <div>
              <Blocks blocks={p.content} doc="key" />
              {t == null && (
                <span className={"rnote" + (pending && p.by === "ai" ? "" : " warn")}>
                  {pending && p.by === "ai" ? "marking…" : "you mark this"}
                </span>
              )}
              {typeof t === "number" && proof && (
                <span className="rnote evidence">found: “{proof}”</span>
              )}
              {typeof t === "number" && !proof && <span className="rnote">not found in the answer</span>}
            </div>
            <span className="tm">
              {typeof t === "number" && !full && !none ? `${gave}/${p.marks}` : p.marks}
            </span>
          </div>
        );
      })}
      {q.best ? (
        <span className="muted small">The best {q.best} count.</span>
      ) : null}
      {a.blocks.length > 0 &&
        a.final == null &&
        !(side(q, a).points ?? []).some((p) => p.marks > 0) && (
          <span className="rnote warn">
            The key has no value points for this question · type the final
            marks
          </span>
        )}
    </div>
  );
}

/**
 * The final marks of one answer. A typed number settles the answer when the field is left or Enter
 * is pressed; Enter alone settles the number shown.
 */
function FinalMarks({
  q,
  a,
  onFinal,
}: {
  q: Question;
  a: Answer;
  onFinal: (value: number) => void;
}) {
  const max = q.marks;
  const value = got(q, a);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (enter: boolean) => {
    const text = draftToSettle(draft, value, enter);
    if (text == null) return;
    const next = finalToSend(text, q, a);
    setDraft(null);
    if (next != null) onFinal(next);
  };
  return (
    <input
      type="number"
      min={0}
      max={max}
      step={0.5}
      aria-label="Final marks"
      title="Type the marks and press Enter. Enter alone gives the marks shown."
      value={draft ?? String(value)}
      onChange={(e) => setDraft(e.target.value)}
      // React reports a change only when the text differs. Typing 0 over the 0 already shown is
      // still the teacher giving 0, and the browser's own input event says so.
      onInput={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => commit(false)}
      onKeyDown={(e) => e.key === "Enter" && commit(true)}
    />
  );
}

export function EvalScreen() {
  const { sheetId } = useParams<{ sheetId: string }>();
  return <Evaluate key={sheetId} sheetId={sheetId} />;
}

function Evaluate({ sheetId }: { sheetId: string }) {
  const { exam, paperSaved } = useExam();
  const router = useRouter();
  const students = useStudents(exam.id, paperSaved);
  const { detail, error, loading, busy, actionError, act, retry, refresh } =
    useSheet(sheetId, paperSaved);
  const [filter, setFilter] = useState<"all" | "attention">("all");
  const [message, setMessage] = useState("");
  // the written answers are marked by meaning in the background: look again until that is done
  const judging = detail?.judging;
  useEffect(() => {
    if (!judging) return;
    // every few seconds for as long as it works, also when a look brings nothing new
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [judging, refresh]);
  const pages = useMemo(
    () => ({ examId: exam.id, sheetId }),
    [exam.id, sheetId],
  );
  const paper = exam.paper;
  const base = `/s/${exam.id}`;

  if (loading)
    return (
      <p className="muted" role="status">
        Loading the marking…
      </p>
    );
  if (!detail || !paper)
    return (
      <div className="note bad" role="alert">
        {error || "This subject has no question paper."}{" "}
        <button className="link" onClick={retry}>
          Try again
        </button>{" "}
        <Link href={`${base}/students`}>Back to students</Link>
      </div>
    );
  if (!isDone(detail))
    return (
      <div className="card pad">
        This sheet is not evaluated yet.{" "}
        {detail.status === "check" ? (
          <Link href={`${base}/check/${sheetId}`}>Check what was read</Link>
        ) : (
          <Link href={`${base}/students`}>Go to Students</Link>
        )}
      </div>
    );

  const sheet = detail.sheet;
  // every question is listed; only the ones that count for this student are added up
  const all = counted(paper, sheet);
  const counts = new Set(all.map((q) => q.id));
  const list = (students.rows ?? []).filter(isDone);
  const at = list.findIndex((x) => x.id === sheetId);
  const attn = filter === "attention";
  const qs = (attn ? all : paper.questions).filter(
    (q) => !attn || attention(q, ans(sheet, q)),
  );
  const sure = all.filter((q) =>
    ["ready", "blank"].includes(stateOf(q, ans(sheet, q))),
  ).length;
  const approved = all.filter((q) => ans(sheet, q).approved).length;
  const wait = waitingOf(sheet, all);

  const put = (q: Question, patch: Patch) => {
    setMessage("");
    return act(
      () =>
        api<SheetDetail>(`/sheets/${sheetId}/answers/${q.id}`, "PUT", patch),
      (d) => d,
      // typed marks settle the answer at once, so Approve can be pressed straight away
      patch.final == null
        ? undefined
        : (d) => ({
            ...d,
            sheet: {
              ...d.sheet,
              answers: {
                ...d.sheet.answers,
                [q.id]: { ...ans(d.sheet, q), final: patch.final ?? null },
              },
            },
          }),
    );
  };
  async function approveReady() {
    setMessage("");
    const result = await act(
      () =>
        api<{ approved: number; left: number; detail: SheetDetail }>(
          `/sheets/${sheetId}/approve-ready`,
          "POST",
        ),
      (r) => r.detail,
    );
    if (result)
      setMessage(
        approvedNote(result.approved, result.left),
      );
  }
  const step = (row: (typeof list)[number] | undefined, label: string) =>
    row ? (
      <Link className="btn" href={`${base}/eval/${row.id}`}>
        {label}
      </Link>
    ) : (
      <button disabled>{label}</button>
    );

  return (
    <PagesContext.Provider value={pages}>
      <div className="toolbar">
        <div className="ebar">
          {step(list[at - 1], "‹")}
          <select
            value={sheetId}
            aria-label="Student"
            onChange={(e) => router.push(`${base}/eval/${e.target.value}`)}
          >
            {at < 0 && (
              <option value={sheetId}>
                {detail.name} · Roll {detail.roll}
              </option>
            )}
            {list.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} · Roll {x.roll}
              </option>
            ))}
          </select>
          {step(at < 0 ? undefined : list[at + 1], "›")}
          <span className="row">
            {judging && (
              <span className="pill q" role="status">
                <span className="spin" aria-hidden /> Marking Section B
              </span>
            )}
            <b className="total">
              {score(sheet, all)} / {total(paper)}
            </b>
            {wait > 0 && !judging && (
              <span className="pill warn">
                {count(wait, "mark")} waiting for you
              </span>
            )}
            <span className={"pill" + (approved === all.length ? " ok" : "")}>
              {approved} of {all.length} approved
            </span>
          </span>
        </div>
        <span className="grow" />
        <div className="seg">
          <button
            className={attn ? "" : "on"}
            onClick={() => setFilter("all")}
          >
            All answers
          </button>
          <button
            className={attn ? "on" : ""}
            onClick={() => setFilter("attention")}
          >
            Needs you
          </button>
        </div>
        <button disabled={!sure || busy} onClick={approveReady}>
          {sure
            ? `Approve the ${sure} that ${sure === 1 ? "needs" : "need"} nothing from you`
            : "Nothing is ready to approve"}
        </button>
      </div>
      {actionError && (
        <div className="note bad" style={{ marginBottom: 12 }} role="alert">
          {actionError}
        </div>
      )}
      {message && (
        <div className="note ok" style={{ marginBottom: 12 }} role="status">
          {message}
        </div>
      )}
      <div className="card">
        <table className="t ev">
          <thead>
            <tr>
              <th className="hq">Question</th>
              <th className="hh">Student’s handwriting</th>
              <th className="hr">Read as</th>
              <th className="hk">Answer key and marks</th>
            </tr>
          </thead>
          <tbody>
            {qs.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  Nothing left that needs you.
                </td>
              </tr>
            )}
            {qs.map((q) => {
              const a = ans(sheet, q);
              const shared = sharedOf(paper, q);
              const w = waiting(q, a);
              const on = counts.has(q.id);
              return (
                <tr className={on ? stateOf(q, a) : "skipped"} key={q.id}>
                  <td className="cq">
                    <div className="qno">
                      <b>Q{q.number}</b>
                      <span className="muted">{count(q.marks, "mark")}</span>
                      {a.alt ? (
                        <span className="pill q">answered the OR</span>
                      ) : null}
                    </div>
                    {q.or && on && (
                      <div className="seg altseg">
                        <button
                          className={a.alt ? "" : "on"}
                          disabled={busy}
                          onClick={() => a.alt && void put(q, { alt: 0 })}
                        >
                          Main question
                        </button>
                        <button
                          className={a.alt ? "on" : ""}
                          disabled={busy}
                          onClick={() => !a.alt && void put(q, { alt: 1 })}
                        >
                          OR question
                        </button>
                      </div>
                    )}
                    {shared && <Blocks blocks={shared.content} doc="qp" />}
                    <QBody x={side(q, a)} />
                  </td>
                  <td className="chw">
                    {a.blocks.length ? (
                      <AnswerImage blocks={a.blocks} />
                    ) : (
                      <span className="muted">Not attempted</span>
                    )}
                  </td>
                  <td className="crd">
                    {a.blocks.length ? (
                      <AnswerText
                        blocks={a.blocks}
                        reader={sheet.reader}
                        onMisread={() => {
                          setMessage("");
                          // the whole answer is then marked from the handwriting: every line's reading is rejected
                          void act(async () => {
                            let detail: SheetDetail | null = null;
                            for (const [i, b] of a.blocks.entries())
                              if (b.type !== "figure" && !b.misread)
                                detail = await api<SheetDetail>(`/sheets/${sheetId}/misread`, "POST", { questionId: q.id, blockIndex: i });
                            return detail!;
                          }, (d) => d);
                        }}
                      />
                    ) : (
                      <span className="muted">—</span>
                    )}
                    {a.note && (
                      <div className="note" style={{ marginTop: 8 }}>
                        {a.note}
                      </div>
                    )}
                  </td>
                  <td className="ckey">
                    <KeyCol
                      judging={!!judging}
                      paper={paper}
                      q={q}
                      a={a}
                      onTick={(index, value) =>
                        void put(q, { tick: { index, value } })
                      }
                    />
                    <div className="mrow">
                      {!on && (
                        <span className="muted small">
                          optional section not chosen · not counted
                        </span>
                      )}
                      <span className="mctl" hidden={!on}>
                        <FinalMarks
                          q={q}
                          a={a}
                          onFinal={(final) => void put(q, { final })}
                        />
                        <span className="of">/ {q.marks}</span>
                        <button
                          className={a.approved ? "done" : "go"}
                          disabled={w > 0 && !a.approved}
                          title={
                            w > 0 && !a.approved
                              ? "Tick the waiting points or type the final marks first"
                              : undefined
                          }
                          onClick={() =>
                            void put(q, { approved: !a.approved })
                          }
                        >
                          {a.approved ? "Approved ✓" : "Approve"}
                        </button>
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </PagesContext.Provider>
  );
}
