"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { usePageImage } from "@/hooks/use-page-image";
import { useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api";
import { sharedOf } from "@/lib/paper";
import type { Paper, Question } from "@/lib/structure";
import type { SplitAnswer, SplitDetail } from "@/lib/types";
import { count } from "@/lib/words";
import { Blocks } from "../blocks";
import { useExam } from "../exam-shell";
import { KeyView, QBody } from "../question-view";

/** What a note of the splitter means, in the teacher's words. */
function noteText(note: string): string {
  const repaired = /^repaired from (\d+)$/.exec(note);
  if (repaired)
    return `The number was read as ${repaired[1]} and put right from the order of the other numbers.`;
  const ignored = /^number (\d+) ignored$/.exec(note);
  if (ignored)
    return `A line starts with ${ignored[1]}, which is not a question here; it was kept in this answer.`;
  if (note === "out of order")
    return "Written out of order on the sheet; kept under the number the student wrote.";
  if (note === "filled in")
    return "The number was not found on the sheet; it was worked out from the numbers around it.";
  if (note === "point of a list")
    return "A numbered point inside the answer was kept with it.";
  if (note === "before the first number")
    return "Written before the first question number.";
  return note;
}

/** One answer of the student: the handwriting itself, on digital paper. */
function Handwriting({ sheetId, a }: { sheetId: string; a: SplitAnswer }) {
  const { page, error, loading } = usePageImage(
    `/sheets/${sheetId}/answers/${a.key}`,
  );
  return (
    <div className="hw">
      {loading && <span className="muted small">Loading the handwriting…</span>}
      {error && <span className="small bad">{error}</span>}
      {page && (
        // eslint-disable-next-line @next/next/no-img-element -- a picture fetched with the session token
        <img
          src={page.url}
          width={page.width}
          height={page.height}
          alt="The student's handwritten answer"
        />
      )}
      <div className="muted small">
        {a.pages.length > 1
          ? `Pages ${a.pages.join(", ")}`
          : `Page ${a.pages[0]}`}
        {" · "}
        {count(a.lines, "line")}
        {a.shared ? " · this number is used by more than one question" : ""}
      </div>
      {a.notes.map((n) => (
        <div className="note small" key={n} style={{ marginTop: 6 }}>
          {noteText(n)}
        </div>
      ))}
    </div>
  );
}

/** One digital page with every answer outlined. */
function Cuts({ sheetId, page }: { sheetId: string; page: number }) {
  const { page: image, error, loading } = usePageImage(
    `/sheets/${sheetId}/cuts/${page}`,
  );
  return (
    <figure className="cuts">
      <figcaption className="cap">Page {page}</figcaption>
      {loading && <span className="muted small">Loading…</span>}
      {error && <span className="small bad">{error}</span>}
      {image && (
        // eslint-disable-next-line @next/next/no-img-element -- a picture fetched with the session token
        <img
          src={image.url}
          width={image.width}
          height={image.height}
          alt={`Page ${page} with each answer outlined`}
        />
      )}
    </figure>
  );
}

function QuestionCell({ paper, q }: { paper: Paper; q: Question }) {
  const shared = sharedOf(paper, q);
  return (
    <>
      <div className="row" style={{ marginBottom: 4 }}>
        <b>Q{q.number}</b>
        <span className="pill">{count(q.marks, "mark")}</span>
      </div>
      {shared && (
        <div className="muted small" style={{ marginBottom: 4 }}>
          <Blocks blocks={shared.content} doc="qp" />
        </div>
      )}
      <QBody x={q} />
      {q.or && (
        <>
          <div className="por">OR</div>
          <QBody x={q.or} />
        </>
      )}
    </>
  );
}

function TeacherCell({ paper, q }: { paper: Paper; q: Question }) {
  return (
    <>
      <KeyView paper={paper} q={q} />
      {q.or && (
        <>
          <div className="por">OR</div>
          <KeyView paper={paper} q={q} a={{ alt: 1 }} />
        </>
      )}
    </>
  );
}

export function SplitScreen() {
  const { sheetId } = useParams<{ sheetId: string }>();
  return <Split key={sheetId} sheetId={sheetId} />;
}

function Split({ sheetId }: { sheetId: string }) {
  const { exam } = useExam();
  const { data, error, loading, reload } = useResource<SplitDetail>(
    `/sheets/${sheetId}/split`,
  );
  const [cuts, setCuts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const router = useRouter();
  const students = `/s/${exam.id}/students`;
  const paper = exam.paper;

  if (loading)
    return (
      <p className="muted" role="status">
        Loading the answers…
      </p>
    );
  if (!data || !paper)
    return (
      <div className="note bad" role="alert">
        {error || "The paper of this exam is not available."}{" "}
        <button className="link" onClick={reload}>
          Try again
        </button>{" "}
        <Link href={students}>Back to students</Link>
      </div>
    );

  const answered = paper.questions.filter((q) => data.answers[q.id]).length;
  const flagged = paper.questions.filter(
    (q) => data.answers[q.id]?.notes.length,
  ).length;
  const pages = Array.from({ length: data.pages }, (_, i) => i + 1);

  return (
    <>
      <div className="toolbar">
        <Link href={students}>← Students</Link>
        <h2>
          {data.name} <span className="muted">· roll {data.roll}</span>
        </h2>
        <span className="muted">
          {count(data.pages, "page")} · {answered} of{" "}
          {count(paper.questions.length, "question")} answered
          {flagged ? ` · ${flagged} to look at` : ""}
        </span>
        <span className="grow" />
        <button onClick={() => setCuts((v) => !v)} aria-expanded={cuts}>
          {cuts ? "Hide the pages" : "Show where the pages were cut"}
        </button>
      </div>

      {cuts && (
        <div className="card pad cutsbox">
          {pages.map((p) => (
            <Cuts key={p} sheetId={sheetId} page={p} />
          ))}
        </div>
      )}

      {answered < paper.questions.length && (
        <p className="note bad" role="alert">
          No answer was found for{" "}
          {paper.questions
            .filter((q) => !data.answers[q.id])
            .map((q) => `Q${q.number}`)
            .join(", ")}
          . If the student did answer, the writing is under the question
          before it: look at that row, and at where the pages were cut.
        </p>
      )}

      {data.unmatched.length > 0 && (
        <div className="card pad">
          <span className="cap">
            Writing that is under no question of the paper
          </span>
          {data.unmatched.map((a) => (
            <div key={a.key} style={{ marginTop: 10 }}>
              <b>
                {a.question == null
                  ? "Before the first question number"
                  : `Under the number ${a.question}`}
              </b>
              <Handwriting sheetId={sheetId} a={a} />
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <table className="t splitrows">
          <thead>
            <tr>
              <th>Question</th>
              <th>Teacher&apos;s answer</th>
              <th>Student&apos;s answer (handwriting)</th>
            </tr>
          </thead>
          <tbody>
            {paper.questions.map((q) => {
              const a = data.answers[q.id];
              return (
                <tr key={q.id}>
                  <td>
                    <QuestionCell paper={paper} q={q} />
                  </td>
                  <td>
                    <TeacherCell paper={paper} q={q} />
                  </td>
                  <td>
                    {a ? (
                      <Handwriting sheetId={sheetId} a={a} />
                    ) : (
                      <span className="muted">Not answered</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card pad row">
        <div className="grow">
          <b>Next step</b>
          <div className="muted small">
            Each answer is cut into its lines and formulas. Words go to the
            handwriting reader and formulas to the formula reader. You then
            check what was read, and the sheet is marked.
          </div>
        </div>
        <button
          className="go"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setFailed("");
            try {
              await api(`/sheets/${sheetId}/extract`, "POST");
              router.push(students);
            } catch (e) {
              setFailed((e as Error).message);
              setBusy(false);
            }
          }}
        >
          {busy ? "Starting…" : "Extraction and evaluation"}
        </button>
      </div>
      {failed && (
        <div className="note bad" role="alert" style={{ marginTop: 10 }}>
          {failed}
        </div>
      )}
    </>
  );
}
