import type { ReactNode } from "react";
import { ExamShell } from "@/components/exam-shell";

export default function Layout({ children }: { children: ReactNode }) {
  return <ExamShell>{children}</ExamShell>;
}
