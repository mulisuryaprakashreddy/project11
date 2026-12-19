"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { StudentRow } from "@/lib/types";

const POLL = 2000;
export const isDone = (row: Pick<StudentRow, "status">) =>
  row.status === "evaluated" || row.status === "approved";

/** The students of an exam. While any sheet is being read the list is fetched again every 2 s. */
export function useStudents(
  examId: string,
  /** read the list again when this changes: the paper was corrected and the server marked the sheets again */
  version = 0,
) {
  const [rows, setRows] = useState<StudentRow[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () =>
      api<StudentRow[]>(`/exams/${examId}/students`).then(
        (next) => {
          setRows(next);
          setError("");
        },
        (e: Error) => setError(e.message),
      ),
    [examId],
  );
  useEffect(() => {
    void load();
  }, [load, version]);
  const reading = !!rows?.some((r) => r.status === "reading");
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(load, POLL);
    return () => clearInterval(timer);
  }, [reading, load]);
  return { rows, error, loading: !rows && !error, reload: load };
}
