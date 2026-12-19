"use client";
import Link from "next/link";
import { useState } from "react";
import { useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import type { ExamDetail, Results } from "@/lib/types";
import { useExam } from "./exam-shell";

export function ResultsScreen() {
  const { exam, setExam, paperSaved } = useExam();
  const { data, error, loading, reload } = useResource<Results>(
    `/exams/${exam.id}/results`,
    paperSaved,
  );
  const [busy, setBusy] = useState(false);
  const [publishError, setPublishError] = useState("");

  async function publish() {
    setBusy(true);
    setPublishError("");
    try {
      setExam(await api<ExamDetail>(`/exams/${exam.id}/publish`, "POST"));
      reload();
    } catch (e) {
      setPublishError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function exportCsv() {
    if (!data) return;
    downloadCsv(`${exam.name} results.csv`, [
      ["Roll", "Name", ...data.questions.map((q) => "Q" + q.number), "Total"],
      ...data.rows.map((r) => [r.roll, r.name, ...r.marks, r.total]),
    ]);
  }

  if (error)
    return (
      <div className="note bad" role="alert">
        {error}{" "}
        <button className="link" onClick={reload}>
          Try again
        </button>
      </div>
    );
  if (loading || !data)
    return (
      <p className="muted" role="status">
        Loading the results…
      </p>
    );
  const published = data.published || exam.published;
  return (
    <>
      <div className="toolbar">
        <h2>Results</h2>
        <span className="muted">
          {data.rows.length} of {data.students} students evaluated
        </span>
        {data.pending ? (
          <span className="pill warn">{data.pending} not approved yet</span>
        ) : (
          <span className="pill ok">All approved</span>
        )}
        <span className="grow" />
        <button disabled={!data.rows.length} onClick={exportCsv}>
          Export CSV
        </button>
        {published && !data.pending ? (
          <span className="pill ok">Published ✓</span>
        ) : (
          <button
            className="go"
            disabled={data.pending > 0 || !data.students || busy}
            title={data.pending ? "Approve every student first" : undefined}
            onClick={publish}
          >
            Publish results
          </button>
        )}
      </div>
      {publishError && (
        <div className="note bad" style={{ marginBottom: 12 }} role="alert">
          {publishError}
        </div>
      )}
      <div className="card tablewrap">
        <table className="t">
          <thead>
            <tr>
              <th>Roll</th>
              <th>Name</th>
              {data.sections.map((sec) => (
                <th className="num" key={sec.id}>
                  Section {sec.id}
                  {sec.printedTotal != null && ` /${sec.printedTotal}`}
                </th>
              ))}
              <th className="num">Total /{data.total}</th>
              <th className="num">%</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 && (
              <tr>
                <td colSpan={5 + data.sections.length} className="muted">
                  No evaluated sheets yet.
                </td>
              </tr>
            )}
            {data.rows.map((r) => (
              <tr key={r.sheetId}>
                <td>{r.roll}</td>
                <td>
                  <b>{r.name}</b>
                </td>
                {data.sections.map((sec, i) => (
                  <td className="num" key={sec.id}>
                    {r.sections[i] ?? "—"}
                  </td>
                ))}
                <td className="num">
                  <b>{r.total}</b>
                </td>
                <td className="num">{r.percent}%</td>
                <td>
                  {r.status === "approved" ? (
                    <span className="pill ok">Approved</span>
                  ) : (
                    <Link href={`/s/${exam.id}/eval/${r.sheetId}`}>
                      <span className="pill warn">Awaiting your review</span>
                    </Link>
                  )}
                </td>
              </tr>
            ))}
            {data.rows.length > 0 && (
              <tr className="avg">
                <td colSpan={2}>Class average</td>
                {data.sections.map((sec, i) => (
                  <td className="num" key={sec.id}>
                    {data.averages.sections[i] ?? "—"}
                  </td>
                ))}
                <td className="num">{data.averages.total}</td>
                <td />
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
