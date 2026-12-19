"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { forgetPages } from "@/lib/page-image";
import type { ExamDetail } from "@/lib/types";
import { useExam } from "../exam-shell";
import { FileDrop, PAPER_TYPES } from "../file-drop";

const MAX = 20 * 1024 * 1024;
const POLL = 1500;

/** Shown while the papers are being read: the stage and a progress bar, refreshed every 1.5 s. */
export function Reading() {
  const { exam, reload } = useExam();
  const [error, setError] = useState("");
  useEffect(() => {
    const timer = setInterval(
      () =>
        reload().then(
          () => setError(""),
          (e: Error) => setError(e.message),
        ),
      POLL,
    );
    return () => clearInterval(timer);
  }, [reload]);
  return (
    <div className="card pad">
      <h2>Reading the papers…</h2>
      <div className="bar2" style={{ margin: "12px 0" }}>
        <i style={{ width: `${exam.job?.progress ?? 0}%` }} />
      </div>
      <span className="muted">{exam.job?.stage || "Starting…"}</span>
      {error && (
        <div className="note bad" style={{ marginTop: 12 }} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

/** Upload the question paper and the answer key. Done once per subject. */
export function Upload() {
  const { exam, setExam } = useExam();
  const [qp, setQp] = useState<File | null>(null);
  const [key, setKey] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tooBig = [qp, key].some((f) => f && f.size > MAX);
  async function send() {
    if (!qp || !key) return;
    setBusy(true);
    setError("");
    const body = new FormData();
    body.append("questionPaper", qp);
    body.append("answerKey", key);
    try {
      const next = await api<ExamDetail>(
        `/exams/${exam.id}/papers`,
        "POST",
        body,
      );
      forgetPages(`/exams/${exam.id}/`);
      setExam(next);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="card pad">
      <h2>Upload the papers for this subject</h2>
      <p className="muted">
        Done once per subject. Both files are needed before conversion starts.
      </p>
      {exam.job?.error && (
        <div className="note bad" style={{ marginBottom: 12 }} role="alert">
          The last attempt failed: {exam.job.error}
        </div>
      )}
      <div className="drops">
        <FileDrop
          label="Question paper"
          file={qp}
          accept={PAPER_TYPES}
          disabled={busy}
          onFile={setQp}
        />
        <FileDrop
          label="Answer key / marking scheme"
          file={key}
          accept={PAPER_TYPES}
          disabled={busy}
          onFile={setKey}
        />
      </div>
      {tooBig && (
        <div className="note bad" style={{ marginTop: 12 }}>
          Each file can be at most 20 MB.
        </div>
      )}
      {error && (
        <div className="note bad" style={{ marginTop: 12 }} role="alert">
          {error}
        </div>
      )}
      <div className="row" style={{ marginTop: 14 }}>
        <button
          className="go"
          disabled={!qp || !key || tooBig || busy}
          onClick={send}
        >
          {busy ? "Uploading files…" : "Convert to the app’s structure"}
        </button>
        <span className="muted small">PDF, Word (DOCX), PNG or JPEG.</span>
      </div>
    </div>
  );
}
