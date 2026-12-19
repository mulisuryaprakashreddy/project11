"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSheet } from "@/hooks/use-sheet";
import { api } from "@/lib/api";
import { count } from "@/lib/words";
import { scrollInDoc } from "@/lib/dom";
import { ans, counted } from "@/lib/marks";
import { hasBox, pagePath } from "@/lib/paper";
import {
  LOOSE,
  MOVE_CLOSED,
  moveBody,
  moveStep,
  moveValue,
  questionChoices,
  type Choice,
  type MoveEvent,
} from "@/lib/sheet";
import type { Block, Box, Unassigned } from "@/lib/structure";
import type { SheetDetail } from "@/lib/types";
import { JsonBox } from "../blocks";
import { PagesContext } from "../crop";
import { useExam } from "../exam-shell";
import { PageView } from "../page-view";
import { AnswerImage, AnswerText, Hand, handShown, ReadOf } from "./hand";

/** Writing the reader could not match to a question: the teacher assigns it or ignores it. */
function LooseBox({
  u,
  reader,
  choices,
  answered,
  busy,
  on,
  onPick,
  onAssign,
}: {
  u: Unassigned;
  reader: string;
  choices: Choice[];
  answered: (questionId: string) => boolean;
  busy: boolean;
  /** true while this writing is the one marked on the scan */
  on: boolean;
  onPick: () => void;
  onAssign: (questionId: string | null) => void;
}) {
  const [to, setTo] = useState("");
  const shown = handShown(u.blocks);
  return (
    <div className={"card loosebox" + (on ? " on" : "")} onClick={onPick}>
      <span className="cap">Not matched to any question · page {u.page}</span>
      <div className="muted small">{u.hint}</div>
      {/* the same two columns as an answer: the handwriting, and what was read from it */}
      <div className="handbox">
        {u.blocks.map((b, i) => (
          <div className="hwrow" key={i}>
            <div>{shown[i] && <Hand b={b} />}</div>
            <div>
              <ReadOf b={b} reader={reader} />
            </div>
            <div />
          </div>
        ))}
      </div>
      <div
        className="row"
        style={{ marginTop: 8 }}
        onClick={(e) => e.stopPropagation()}
      >
        <select
          value={to}
          aria-label="Assign to question"
          onChange={(e) => setTo(e.target.value)}
        >
          <option value="">Assign to question…</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
              {answered(c.id) ? " (add to the answer)" : ""}
            </option>
          ))}
        </select>
        <button disabled={!to || busy} onClick={() => onAssign(to)}>
          Assign
        </button>
        <button disabled={busy} onClick={() => onAssign(null)}>
          Not an answer · ignore
        </button>
      </div>
    </div>
  );
}

/** One line was filed under the wrong question: move it to another question, or to "not matched". */
function MoveLine({
  choices,
  busy,
  onMove,
}: {
  /** every question but the one the line is under now */
  choices: Choice[];
  busy: boolean;
  /** gets the value of the chosen option */
  onMove: (value: string) => void;
}) {
  const [state, setState] = useState(MOVE_CLOSED);
  const { open, to } = state;
  // the rule (what is sent, and when) is moveStep in lib/sheet.ts
  const step = (event: MoveEvent) => {
    const next = moveStep(state, event);
    setState(next.state);
    if (next.send) onMove(next.send);
  };
  if (!open)
    return (
      <button
        className="link small"
        disabled={busy}
        title="This line belongs to another question"
        onClick={(e) => {
          e.stopPropagation();
          step({ type: "open" });
        }}
      >
        Move…
      </button>
    );
  const close = () => step({ type: "cancel" });
  return (
    <span
      className="movebox"
      onClick={(e) => e.stopPropagation()}
      // closed when the focus leaves the whole control, not when it goes from the list to its button
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      {/* choosing only remembers the question; the Move button beside the list sends it */}
      <select
        className="movesel"
        autoFocus
        value={to}
        disabled={busy}
        aria-label="Move this line to"
        onChange={(e) => step({ type: "choose", value: e.target.value })}
        onKeyDown={(e) => e.key === "Escape" && close()}
      >
        <option value="" disabled>
          Move to…
        </option>
        {choices.map((c) => (
          <option key={c.id} value={moveValue(c.id)}>
            {c.label}
          </option>
        ))}
        <option value={LOOSE}>Not matched to any question</option>
      </select>
      {/* mousedown is held back so the focus stays in the list until the click has done its work */}
      <button
        className="link small"
        disabled={!to || busy}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => step({ type: "move" })}
      >
        Move
      </button>
      <button
        className="link small"
        onMouseDown={(e) => e.preventDefault()}
        onClick={close}
      >
        Cancel
      </button>
    </span>
  );
}

/** The scanned sheet: the real page images, with the clicked answer marked on them. */
function Scan({
  detail,
  blocks,
  page,
  focus,
}: {
  detail: SheetDetail;
  /** the blocks of the answer, or of the unmatched writing, the teacher clicked */
  blocks: Block[];
  /** the page of that writing, used when its blocks carry no rectangle */
  page: number | null;
  focus: string;
}) {
  const ref = useMemo(
    () => ({ examId: detail.examId, sheetId: detail.id }),
    [detail.examId, detail.id],
  );
  const pages = Math.max(1, detail.sheet.pages);
  const boxed = blocks.some((b) => hasBox(b.src));
  const target = useRef<HTMLDivElement>(null);
  // an answer may run over two pages: scroll to the page it starts on
  const firstPage = Math.min(
    ...blocks.filter((b) => hasBox(b.src)).map((b) => b.src!.page),
  );
  useEffect(() => {
    if (!boxed) scrollInDoc(target.current);
  }, [focus, boxed]);
  return (
    <div className="doc">
      {Array.from({ length: pages }, (_, i) => i + 1).map((pg) => {
        const boxes: Box[] = blocks
          .filter((b) => hasBox(b.src) && b.src?.page === pg)
          .map((b) => b.src!.box);
        const whole = !boxed && page === pg;
        return (
          <div
            className={"scan" + (whole ? " hl" : "")}
            key={pg}
            ref={whole ? target : undefined}
          >
            <div className="hwhead">
              {detail.name} · Roll {detail.roll} · page {pg} of {pages}
            </div>
            <PageView
              path={pagePath(ref, "sheet", pg)}
              boxes={boxes}
              focus={pg === firstPage ? focus : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

export function CheckScreen() {
  const { sheetId } = useParams<{ sheetId: string }>();
  return <Check key={sheetId} sheetId={sheetId} />;
}

function Check({ sheetId }: { sheetId: string }) {
  const { exam, paperSaved } = useExam();
  const router = useRouter();
  const { detail, error, loading, busy, actionError, act, retry } =
    useSheet(sheetId, paperSaved);
  const [hl, setHl] = useState<string | null>(null);
  const [json, setJson] = useState<Record<string, boolean>>({});
  // answers whose lines are shown one by one (to move or reject a single line)
  const [lines, setLines] = useState<Record<string, boolean>>({});
  const pages = useMemo(
    () => ({ examId: exam.id, sheetId }),
    [exam.id, sheetId],
  );
  const students = `/s/${exam.id}/students`;
  const qs = exam.paper?.questions ?? [];
  const choices = useMemo(() => questionChoices(exam.paper), [exam.paper]);

  if (loading)
    return (
      <p className="muted" role="status">
        Loading the answer sheet…
      </p>
    );
  if (!detail)
    return (
      <div className="note bad" role="alert">
        {error}{" "}
        <button className="link" onClick={retry}>
          Try again
        </button>{" "}
        <Link href={students}>Back to students</Link>
      </div>
    );
  if (detail.status !== "check")
    return (
      <div className="card pad">
        Nothing to check for this student.{" "}
        <Link href={students}>Back to students</Link>
      </div>
    );

  const sheet = detail.sheet;
  const answered = qs.filter((q) => ans(sheet, q).blocks.length).length;
  // of the optional sections only the one the student answered counts
  const empty = exam.paper
    ? counted(exam.paper, sheet).filter((q) => !ans(sheet, q).blocks.length)
        .length
    : 0;
  // what is marked on the scan: the clicked answer, or the clicked piece of unmatched writing ("u:<index>")
  const loose = hl?.startsWith("u:")
    ? sheet.unassigned[Number(hl.slice(2))]
    : undefined;
  const picked = loose ? undefined : qs.find((q) => q.id === hl);
  const pickedAnswer = picked ? ans(sheet, picked) : null;
  const marked = loose?.blocks ?? pickedAnswer?.blocks ?? [];
  const post = (path: string, body?: unknown) =>
    act(
      () => api<SheetDetail>(`/sheets/${sheetId}/${path}`, "POST", body),
      (d) => d,
    );
  async function confirm() {
    const done = await post("confirm");
    if (done) router.push(`/s/${exam.id}/eval/${sheetId}`);
  }

  return (
    <PagesContext.Provider value={pages}>
      <div className="split">
        <div className="pane card">
          <div className="phead">
            <Link href={students}>‹ Students</Link>
            <b>
              {detail.name} · Roll {detail.roll}
            </b>
            <span className="grow" />
            <span className="muted small">
              Scanned sheet · {count(sheet.pages, "page")}
            </span>
          </div>
          <Scan
            detail={detail}
            blocks={marked}
            page={
              loose?.page ??
              (marked.length && pickedAnswer ? pickedAnswer.page : null)
            }
            focus={hl ?? ""}
          />
        </div>
        <div>
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="bhead">
              <b>Check what was read</b>
              <span className="pill">{answered} answered</span>
              <span className="pill">{empty} not attempted</span>
              <span className="grow" />
              <button
                className="go"
                disabled={sheet.unassigned.length > 0 || busy}
                title={
                  sheet.unassigned.length
                    ? "Assign or ignore the unmatched writing first"
                    : undefined
                }
                onClick={confirm}
              >
                Confirm and evaluate
              </button>
            </div>
            <div className="bbody muted small" style={{ paddingTop: 10 }}>
              {sheet.reader === "none"
                ? "The handwriting of this sheet was not read into text. Each line shows the handwriting as it was cut from the scan; the answers are marked from the handwriting."
                : "Each line shows the handwriting and what was read from it. A student’s answer cannot be retyped; if a reading is wrong, press Misread and that line is marked from the handwriting."}
            </div>
          </div>
          {actionError && (
            <div className="note bad" style={{ marginBottom: 14 }} role="alert">
              {actionError}
            </div>
          )}
          {sheet.unassigned.map((u, i) => (
            <LooseBox
              key={`${i}/${sheet.unassigned.length}`}
              u={u}
              reader={sheet.reader}
              choices={choices}
              answered={(id) => (sheet.answers[id]?.blocks.length ?? 0) > 0}
              busy={busy}
              on={hl === "u:" + i}
              onPick={() => setHl("u:" + i)}
              onAssign={(questionId) => {
                // the pieces after this one move up, so the mark on the scan would jump to another piece
                setHl(null);
                void post("assign", { index: i, questionId });
              }}
            />
          ))}
          <div className="card">
            {qs.length === 0 && (
              <div className="pad muted">This paper has no questions.</div>
            )}
            {qs.map((q) => {
              const a = ans(sheet, q);
              const shown = handShown(a.blocks);
              const key = "a-" + q.id;
              return (
                <div
                  className={"crow" + (hl === q.id ? " on" : "")}
                  key={q.id}
                  onClick={() => setHl(q.id)}
                >
                  <b>
                    Q{q.number}
                    {a.alt ? (
                      <>
                        <br />
                        <span className="pill q">OR</span>
                      </>
                    ) : null}
                  </b>
                  <div>
                    {a.blocks.length ? (
                      <>
                        <div className="answerrow">
                          <AnswerImage blocks={a.blocks} />
                          <AnswerText blocks={a.blocks} reader={sheet.reader} />
                        </div>
                        <button
                          className="link small"
                          title="Line by line, to move a line filed under the wrong question or reject one reading"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLines((s) => ({ ...s, [q.id]: !s[q.id] }));
                          }}
                        >
                          {lines[q.id] ? "Hide lines" : `Show lines (${a.blocks.length})`}
                        </button>{" "}
                        {lines[q.id] && a.blocks.map((b, i) => (
                          <div className="hwrow" key={i}>
                            <div>{shown[i] && <Hand b={b} />}</div>
                            <div>
                              <ReadOf
                                b={b}
                                reader={sheet.reader}
                                onMisread={() =>
                                  void post("misread", {
                                    questionId: q.id,
                                    blockIndex: i,
                                  })
                                }
                              />
                            </div>
                            <div>
                              <MoveLine
                                choices={choices.filter((c) => c.id !== q.id)}
                                busy={busy}
                                onMove={(value) =>
                                  void post("move", moveBody(q.id, i, value))
                                }
                              />
                            </div>
                          </div>
                        ))}
                        <button
                          className="link small"
                          onClick={(e) => {
                            e.stopPropagation();
                            setJson((j) => ({ ...j, [key]: !j[key] }));
                          }}
                        >
                          {"{ } Structure"}
                        </button>
                        {json[key] && (
                          <JsonBox
                            value={{
                              question: q.id,
                              alt: a.alt,
                              page: a.page,
                              blocks: a.blocks,
                            }}
                          />
                        )}
                      </>
                    ) : (
                      <span className="muted">Not attempted</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </PagesContext.Provider>
  );
}
