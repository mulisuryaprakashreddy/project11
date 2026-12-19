"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { forgetPages } from "@/lib/page-image";
import { addQuestion } from "@/lib/paper";
import type { Paper, Question, Shared, Src } from "@/lib/structure";
import type { ExamDetail } from "@/lib/types";
import { at, sub, type Up } from "@/lib/update";
import { EditContext } from "../block-editor";
import { useExam, type Draft } from "../exam-shell";
import { Board } from "./board";
import { QuestionDetail } from "./question-detail";
import { Reading, Upload } from "./upload";
import { Viewer, type PaperView } from "./viewer";

export function PapersScreen() {
  const { exam } = useExam();
  if (exam.status === "processing") return <Reading />;
  if (exam.status === "none") return <Upload />;
  if (!exam.paper)
    return (
      <div className="note bad" role="alert">
        The papers were read, but the server returned no question paper. Reload
        the page; if this stays, upload the files again.
      </div>
    );
  return <PaperBoard paper={exam.paper} />;
}

type CropTarget = { apply: (src: Src) => void };

/** The page viewer on the left; the number board and the question editor on the right. */
function PaperBoard({ paper }: { paper: Paper }) {
  const { exam, setExam, editPaper, flushPaper, save, saveError } = useExam();
  const [view, setView] = useState<PaperView>({ doc: "qp", page: 1 });
  const [selected, setSelected] = useState<string | null>(null);
  const [adv, setAdv] = useState(false);
  const [json, setJson] = useState<Record<string, boolean>>({});
  const [crop, setCrop] = useState<CropTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const index = paper.questions.findIndex((x) => x.id === selected);
  const q: Question | undefined = paper.questions[index];
  const upPaper = useMemo<Up<Paper>>(() => sub<Draft, "paper">(editPaper, "paper"), [editPaper]);

  /** show the page of the original that holds this question */
  const pick = useCallback(
    (id: string, doc = view.doc) => {
      const next = paper.questions.find((x) => x.id === id);
      setSelected(id);
      setCrop(null);
      if (next)
        setView((v) => ({
          doc,
          page: (doc === "qp" ? next.src : next.keySrc)[0]?.page ?? v.page,
        }));
    },
    [paper.questions, view.doc],
  );

  // arrow keys step through the questions on the board
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        !selected ||
        (e.key !== "ArrowLeft" && e.key !== "ArrowRight") ||
        (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName))
      )
        return;
      const next = paper.questions[index + (e.key === "ArrowRight" ? 1 : -1)];
      if (next) {
        e.preventDefault();
        pick(next.id);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected, index, paper.questions, pick]);

  const edit = useMemo(
    () => ({ adv, recrop: (apply: (src: Src) => void) => setCrop({ apply }) }),
    [adv],
  );

  async function run(action: () => Promise<ExamDetail>) {
    setBusy(true);
    setError("");
    try {
      await flushPaper();
      setExam(await action());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const confirmPaper = () =>
    run(() => api<ExamDetail>(`/exams/${exam.id}/paper/confirm`, "POST"));
  function reupload() {
    if (exam.stats.students)
      return setError(
        "The papers cannot be replaced after student sheets were added. Remove the students first.",
      );
    if (
      !window.confirm(
        "Uploading different papers replaces every question. Continue?",
      )
    )
      return;
    void run(async () => {
      const next = await api<ExamDetail>(`/exams/${exam.id}/paper/reset`, "POST");
      forgetPages(`/exams/${exam.id}/`);
      return next;
    });
  }
  function toggleChecked() {
    if (!q) return;
    const now = !exam.checked[q.id];
    editPaper((d) => ({ ...d, checked: { ...d.checked, [q.id]: now } }));
    const next = paper.questions[index + 1];
    if (now && next) pick(next.id);
  }
  function remove() {
    if (
      !q ||
      !window.confirm(
        `Delete question ${q.number}? Any marks students have for it are removed too.`,
      )
    )
      return;
    editPaper((d) => {
      const checked = { ...d.checked };
      delete checked[q.id];
      return {
        paper: {
          ...d.paper,
          questions: d.paper.questions.filter((x) => x.id !== q.id),
        },
        checked,
      };
    });
    setSelected(null);
    setCrop(null);
  }
  function add(section: string) {
    const [next, id] = addQuestion(paper, section);
    upPaper(() => next);
    setSelected(id);
    setCrop(null);
  }
  const sharedIndex = q?.shared
    ? paper.shared.findIndex((x) => x.id === q.shared)
    : -1;
  const upShared: Up<Shared> = at(sub(upPaper, "shared"), sharedIndex);

  return (
    <EditContext.Provider value={edit}>
      {error && (
        <div className="note bad" style={{ marginBottom: 12 }} role="alert">
          {error}
        </div>
      )}
      <div className="split">
        <div className="pane card">
          <Viewer
            paper={paper}
            view={view}
            onView={(next) =>
              next.doc !== view.doc && selected
                ? pick(selected, next.doc)
                : setView(next)
            }
            question={q}
            cropping={!!crop}
            onCrop={(src) => {
              crop?.apply(src);
              setCrop(null);
            }}
            onCancelCrop={() => setCrop(null)}
          />
        </div>
        <div>
          <Board
            exam={exam}
            paper={paper}
            checked={exam.checked}
            selected={selected}
            busy={busy}
            save={save}
            saveError={saveError}
            onRetrySave={() => void flushPaper()}
            onPick={pick}
            onAdd={add}
            onConfirm={confirmPaper}
            onReupload={reupload}
          />
          {q ? (
            <QuestionDetail
              key={q.id}
              paper={paper}
              q={q}
              checked={!!exam.checked[q.id]}
              adv={adv}
              showJson={!!json[q.id]}
              prev={paper.questions[index - 1]?.id}
              next={paper.questions[index + 1]?.id}
              up={at(sub(upPaper, "questions"), index)}
              upShared={upShared}
              onAdv={(on) => {
                setAdv(on);
                if (!on) setCrop(null);
              }}
              onJson={() => setJson((j) => ({ ...j, [q.id]: !j[q.id] }))}
              onPick={pick}
              onDelete={remove}
              onChecked={toggleChecked}
            />
          ) : (
            <div className="hint">
              Pick a question number to see its question and its answer.
            </div>
          )}
        </div>
      </div>
    </EditContext.Provider>
  );
}
