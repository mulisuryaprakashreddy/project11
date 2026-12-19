"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useResource } from "@/hooks/use-resource";
import { needsSetup, type AcademicUnit } from "@/lib/academics";
import type { ExamStatus } from "@/lib/structure";
import type { ExamCard } from "@/lib/types";
import { useUser } from "./app-shell";
import { Modal } from "./modal";

const STATUS: Record<ExamStatus, [string, string]> = {
  none: ["Papers not uploaded", "warn"],
  processing: ["Papers being read", "q"],
  review: ["Paper being checked", "q"],
  confirmed: ["Paper confirmed", "ok"],
};

export function Home() {
  const { data, error, loading, reload } = useResource<ExamCard[]>("/exams");
  const admin = useUser()?.role === "ADMIN";
  const units = useResource<AcademicUnit[]>("/academics/units");
  // nothing exists yet: the first thing a teacher does is say where they teach
  const setup =
    !admin && !!data && !!units.data && needsSetup(data.length, units.data);
  const [removing, setRemoving] = useState<ExamCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  async function remove() {
    if (!removing) return;
    setBusy(true);
    setRemoveError("");
    try {
      await api(`/exams/${removing.id}`, "DELETE");
      setRemoving(null);
      reload();
    } catch (e) {
      setRemoveError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>{admin ? "All subjects" : "My subjects"}</h1>
      <div className="muted">
        {admin
          ? "One card per subject, for every teacher. Each subject has one question paper and answer key."
          : "One card per subject you teach. Each subject has one question paper and answer key."}
      </div>
      {error && (
        <div className="note bad" style={{ marginTop: 16 }} role="alert">
          {error}{" "}
          <button className="link" onClick={reload}>
            Try again
          </button>
        </div>
      )}
      {loading && (
        <p className="muted" role="status">
          Loading your subjects…
        </p>
      )}
      {setup && (
        <div className="hint">
          <b>First, set up where you teach</b>
          <div>
            Add your university, campus or college, department, programme,
            class and sections. You do this once; every subject you create
            later goes under it.
          </div>
          <Link className="btn go" href="/new">
            Set up and create the first subject
          </Link>
        </div>
      )}
      {/* with no subject yet, wait for the structure so the screen does not change under the teacher */}
      {data && !setup && (admin || data.length > 0 || !units.loading) && (
        <div className="cards">
          {data.map((s) => {
            const [label, tone] = STATUS[s.status] ?? STATUS.none;
            return (
              <div className="card scard" key={s.id}>
                <button
                  type="button"
                  className="bad small scard-del"
                  title={"Delete " + s.name}
                  aria-label={"Delete " + s.name}
                  onClick={() => setRemoving(s)}
                >
                  Delete
                </button>
                <Link className="scard-open" href={`/s/${s.id}/papers`}>
                <div className="row">
                  <h2>{s.name}</h2>
                  {s.code && <span className="pill">{s.code}</span>}
                </div>
                <div className="muted">{s.path.join(" › ")}</div>
                <div className="muted">{s.exam}</div>
                <p>
                  <span className={"pill " + tone}>{label}</span>
                </p>
                <div className="stats">
                  <span>
                    <b>{s.stats.students}</b>students
                  </span>
                  <span>
                    <b>{s.stats.evaluated}</b>evaluated
                  </span>
                  <span>
                    <b>{s.stats.check}</b>need text check
                  </span>
                  <span>
                    <b>{s.stats.approved}</b>approved
                  </span>
                </div>
                </Link>
              </div>
            );
          })}
          <Link className="card scard new" href="/new">
            + Create subject
          </Link>
        </div>
      )}
      {removing && (
        <Modal
          title={`Delete ${removing.name}?`}
          onClose={() => {
            if (!busy) { setRemoving(null); setRemoveError(""); }
          }}
        >
          <div aria-busy={busy}>
            <p>
              The question paper, the answer key
              {removing.stats.students > 0
                ? ` and all ${removing.stats.students} student sheet${removing.stats.students === 1 ? "" : "s"} with their marks`
                : ""}{" "}
              are deleted. This cannot be undone.
            </p>
            {removeError && (
              <p className="note bad" role="alert">
                {removeError}
              </p>
            )}
            <div className="row end">
              <button disabled={busy} onClick={() => { setRemoving(null); setRemoveError(""); }}>
                Cancel
              </button>
              <button className="go bad" disabled={busy} onClick={remove}>
                {busy ? "Deleting…" : "Delete subject"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
