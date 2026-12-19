"use client";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError } from "@/lib/api";
import { afterPaperSave, remarks } from "@/lib/exam";
import type { Paper } from "@/lib/structure";
import type { Checked, ExamDetail } from "@/lib/types";
import type { Up } from "@/lib/update";
import { PagesContext } from "./crop";
import { TopBar } from "./top-bar";

export type Draft = { paper: Paper; checked: Checked };
export type SaveState = "idle" | "saving" | "saved" | "error";
type ExamContext = {
  exam: ExamDetail;
  /** replace the exam with what the server returned */
  setExam: (exam: ExamDetail) => void;
  reload: () => Promise<ExamDetail>;
  /** change the paper or the checked flags now; it is saved a moment later */
  editPaper: Up<Draft>;
  /** save any waiting paper edits right away */
  flushPaper: () => Promise<void>;
  save: SaveState;
  saveError: string;
  /** goes up each time a confirmed paper was saved: the server marked the sheets again, so read them again */
  paperSaved: number;
};
const Context = createContext<ExamContext | null>(null);
export function useExam() {
  const value = useContext(Context);
  if (!value) throw new Error("useExam must be used inside an exam route");
  return value;
}

const SAVE_DELAY = 800;
const NEEDS_PAPER = ["students", "check", "split", "eval", "results"];

export function ExamShell({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  return (
    <ExamLoader key={id} id={id}>
      {children}
    </ExamLoader>
  );
}

function ExamLoader({ id, children }: { id: string; children: ReactNode }) {
  const [exam, setExamState] = useState<ExamDetail | null>(null);
  const [error, setError] = useState<{ message: string; missing: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [save, setSave] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");
  const [paperSaved, setPaperSaved] = useState(0);
  const latest = useRef<ExamDetail | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const setExam = useCallback((next: ExamDetail) => {
    latest.current = next;
    setExamState(next);
  }, []);

  const reload = useCallback(async () => {
    const next = await api<ExamDetail>(`/exams/${id}`);
    // never overwrite paper edits that are still waiting to be saved
    if (!dirty.current) setExam(next);
    return next;
  }, [id, setExam]);

  useEffect(() => {
    let active = true;
    api<ExamDetail>(`/exams/${id}`).then(
      (next) => {
        if (!active) return;
        setExam(next);
        setError(null);
      },
      (e: Error) =>
        active &&
        setError({
          message: e.message,
          missing: e instanceof ApiError && [403, 404].includes(e.status),
        }),
    );
    return () => {
      active = false;
    };
  }, [id, attempt, setExam]);

  const flushPaper = useCallback(() => {
    clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      const current = latest.current;
      if (!dirty.current || !current?.paper) return;
      dirty.current = false;
      setSave("saving");
      try {
        await api(`/exams/${current.id}/paper`, "PUT", {
          paper: current.paper,
          checked: current.checked,
        });
        if (!dirty.current) setSave("saved");
      } catch (e) {
        dirty.current = true;
        setSaveError((e as Error).message);
        setSave("error");
        return;
      }
      if (!remarks(current)) return;
      // The sheets were marked again: screens that show them read them again, and the exam's
      // own numbers (students to check, published) are taken from the server.
      setPaperSaved((n) => n + 1);
      try {
        const fresh = await api<ExamDetail>(`/exams/${current.id}`);
        if (latest.current) setExam(afterPaperSave(latest.current, fresh));
      } catch {
        // the save itself worked; the next load of the exam shows the rest
      }
    });
    return chain.current;
  }, [setExam]);

  const editPaper = useCallback<Up<Draft>>(
    (fn) => {
      const current = latest.current;
      if (!current?.paper) return;
      const next = fn({ paper: current.paper, checked: current.checked });
      setExam({ ...current, paper: next.paper, checked: next.checked });
      dirty.current = true;
      setSave("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(flushPaper, SAVE_DELAY);
    },
    [flushPaper, setExam],
  );

  // leaving the exam or closing the tab must not lose the last edits
  useEffect(() => {
    const leave = () => void flushPaper();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [flushPaper]);

  if (!exam)
    return (
      <>
        <TopBar />
        <main>
          {error ? (
            <div className="note bad" role="alert">
              {error.missing
                ? "This subject does not exist, or it belongs to another teacher."
                : error.message}{" "}
              {!error.missing && (
                <button
                  className="link"
                  onClick={() => {
                    setError(null);
                    setAttempt((n) => n + 1);
                  }}
                >
                  Try again
                </button>
              )}{" "}
              <Link href="/">‹ My subjects</Link>
            </div>
          ) : (
            <p className="muted" role="status">
              Loading the subject…
            </p>
          )}
        </main>
      </>
    );
  return (
    <Loaded
      exam={exam}
      setExam={setExam}
      reload={reload}
      editPaper={editPaper}
      flushPaper={flushPaper}
      save={save}
      saveError={saveError}
      paperSaved={paperSaved}
    >
      {children}
    </Loaded>
  );
}

function Loaded({ children, ...value }: ExamContext & { children: ReactNode }) {
  const {
    exam,
    setExam,
    reload,
    editPaper,
    flushPaper,
    save,
    saveError,
    paperSaved,
  } = value;
  const context = useMemo(
    () => ({
      exam,
      setExam,
      reload,
      editPaper,
      flushPaper,
      save,
      saveError,
      paperSaved,
    }),
    [exam, setExam, reload, editPaper, flushPaper, save, saveError, paperSaved],
  );
  const id = exam.id;
  const tab = usePathname().split("/")[3] ?? "papers";
  const pages = useMemo(() => ({ examId: id }), [id]);
  const locked =
    exam.status !== "confirmed" && NEEDS_PAPER.includes(tab);
  return (
    <Context.Provider value={context}>
      <PagesContext.Provider value={pages}>
        <TopBar exam={exam} />
        <main>
          {locked ? (
            <div className="card pad">
              This tab opens once the question paper and answer key are
              confirmed. <Link href={`/s/${id}/papers`}>Go to Papers</Link>
            </div>
          ) : (
            children
          )}
        </main>
      </PagesContext.Provider>
    </Context.Provider>
  );
}
