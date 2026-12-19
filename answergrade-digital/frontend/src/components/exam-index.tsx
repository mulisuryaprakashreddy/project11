"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

/** `/s/[id]` has no screen of its own: it opens the Papers tab. */
export function ExamIndex() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/s/${id}/papers`);
  }, [id, router]);
  return null;
}
