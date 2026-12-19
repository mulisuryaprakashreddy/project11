"use client";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { isDone, useStudents } from "@/hooks/use-students";
import { api } from "@/lib/api";
import { count } from "@/lib/words";
import { forgetPages } from "@/lib/page-image";
import type { StudentRow } from "@/lib/types";
import { useExam } from "./exam-shell";
import { SHEET_TYPES } from "./file-drop";

function AddStudent({
  examId,
  onClose,
  onAdded,
}: {
  examId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get("studentName") ?? "").trim();
    const roll = String(form.get("rollNumber") ?? "").trim();
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!name || !roll) return setError("Enter the name and roll number.");
    if (!files.length)
      return setError("Choose the handwritten answer sheet.");
    if (files.length > 1 && files.some((f) => f.type === "application/pdf"))
      return setError("Upload one PDF, or several page images, not both.");
    if (files.length > 30) return setError("A sheet can have at most 30 page images.");
    const body = new FormData();
    body.append("studentName", name);
    body.append("rollNumber", roll);
    for (const f of files) body.append("files", f);
    setBusy(true);
    setError("");
    try {
      await api<StudentRow>(`/exams/${examId}/students`, "POST", body);
      onAdded();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="overlay">
      <form className="dialog" onSubmit={submit} aria-busy={busy}>
        <h2 style={{ marginBottom: 12 }}>Add student</h2>
        {error && (
          <div className="note bad" style={{ marginBottom: 10 }} role="alert">
            {error}
          </div>
        )}
        <label className="f">
          Student name
          <input name="studentName" autoFocus disabled={busy} />
        </label>
        <label className="f">
          Roll number
          <input name="rollNumber" disabled={busy} />
        </label>
        <label className="f">
          Handwritten answer sheet (PDF, or page images in order)
          <input
            name="files"
            type="file"
            multiple
            accept={SHEET_TYPES}
            disabled={busy}
          />
        </label>
        <div className="row">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <span className="grow" />
          <button className="go" disabled={busy}>
            {busy ? "Uploading…" : "Add and split by question"}
          </button>
        </div>
      </form>
    </div>
  );
}

function State({ row }: { row: StudentRow }) {
  if (row.status === "reading")
    return (
      <>
        <div className="bar2">
          <i style={{ width: `${row.progress}%` }} />
        </div>
        <span className="muted small">
          {row.stage || "Preparing the sheet…"}
        </span>
      </>
    );
  if (row.status === "split")
    return (
      <>
        <span className="pill q">
          Split by question · {count(row.pages, "page")}
        </span>
        {row.error && (
          <div className="muted small">Reading failed: {row.error}</div>
        )}
      </>
    );
  if (row.status === "check")
    return <span className="pill warn">Needs text check</span>;
  if (row.status === "evaluated")
    return row.waiting ? (
      <span className="pill warn">
        {count(row.waiting, "mark")} waiting for you
      </span>
    ) : (
      <span className="pill q">Marked · awaiting approval</span>
    );
  if (row.status === "approved")
    return <span className="pill ok">Approved</span>;
  return (
    <>
      <span className="pill bad">Failed</span>
      {row.error && (
        <div className="note bad" style={{ marginTop: 6 }}>
          {row.error}
        </div>
      )}
    </>
  );
}

export function StudentsScreen() {
  const { exam, paperSaved } = useExam();
  const { rows, error, loading, reload } = useStudents(exam.id, paperSaved);
  const [adding, setAdding] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState("");
  const base = `/s/${exam.id}`;

  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setActionError("");
    try {
      await action();
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  const retry = (id: string, files: File[]) =>
    run(id, () => {
      const body = new FormData();
      for (const f of files) body.append("files", f);
      forgetPages(`/sheets/${id}/`);
      return api<StudentRow>(`/sheets/${id}/retry`, "POST", body);
    });
  const remove = (row: StudentRow) => {
    if (
      window.confirm(
        `Remove ${row.name} (roll ${row.roll}) and their answer sheet? Their marks are removed too.`,
      )
    )
      void run(row.id, () => api(`/sheets/${row.id}`, "DELETE"));
  };

  return (
    <>
      <div className="toolbar">
        <h2>Students and answer sheets</h2>
        <span className="muted">
          {rows ? count(rows.length, "student") : ""}
        </span>
        <span className="grow" />
        <button className="go" onClick={() => setAdding(true)}>
          + Add student
        </button>
      </div>
      {error && (
        <div className="note bad" style={{ marginBottom: 12 }} role="alert">
          {error}{" "}
          <button className="link" onClick={reload}>
            Try again
          </button>
        </div>
      )}
      {actionError && (
        <div className="note bad" style={{ marginBottom: 12 }} role="alert">
          {actionError}
        </div>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept={SHEET_TYPES}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (replacing && files.length) void retry(replacing, files);
        }}
      />
      <div className="card">
        <table className="t">
          <thead>
            <tr>
              <th>Roll no.</th>
              <th>Name</th>
              <th>Answer sheet</th>
              <th className="num">Marks</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} className="muted">
                  Loading the students…
                </td>
              </tr>
            )}
            {rows?.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  No students yet. Add a student and upload their handwritten
                  sheet.
                </td>
              </tr>
            )}
            {rows?.map((row) => (
              <tr key={row.id}>
                <td>{row.roll}</td>
                <td>
                  <b>{row.name}</b>
                </td>
                <td>
                  <State row={row} />
                </td>
                <td className="num">
                  {isDone(row) && row.score != null ? (
                    <>
                      <b>{row.score}</b> / {row.total}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="num">
                  <span className="row end">
                    {row.status === "split" && (
                      <>
                        <Link className="btn go" href={`${base}/split/${row.id}`}>
                          Open answers
                        </Link>
                        <button
                          className="link"
                          disabled={busy === row.id}
                          onClick={() => {
                            setReplacing(row.id);
                            picker.current?.click();
                          }}
                        >
                          Replace file
                        </button>
                      </>
                    )}
                    {row.status === "check" && (
                      <Link className="btn go" href={`${base}/check/${row.id}`}>
                        Check text
                      </Link>
                    )}
                    {row.status === "evaluated" && (
                      <Link className="btn go" href={`${base}/eval/${row.id}`}>
                        Open marking
                      </Link>
                    )}
                    {row.status === "approved" && (
                      <Link className="btn" href={`${base}/eval/${row.id}`}>
                        View marks
                      </Link>
                    )}
                    {row.status === "failed" && (
                      <>
                        <button
                          disabled={busy === row.id}
                          onClick={() => {
                            setReplacing(row.id);
                            picker.current?.click();
                          }}
                        >
                          Replace file and retry
                        </button>
                        <button
                          className="link"
                          disabled={busy === row.id}
                          onClick={() => void retry(row.id, [])}
                        >
                          Retry
                        </button>
                      </>
                    )}
                    {row.status !== "reading" && (
                      <button
                        className="link bad small"
                        disabled={busy === row.id}
                        onClick={() => remove(row)}
                      >
                        Remove
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adding && (
        <AddStudent
          examId={exam.id}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            void reload();
          }}
        />
      )}
    </>
  );
}
