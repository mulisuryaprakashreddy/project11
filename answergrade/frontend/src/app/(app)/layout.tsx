import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";

// Session-gated pages are not rendered until the browser session is available.
export const instant = false;

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={<main className="muted">Opening Answer Evaluator…</main>}
    >
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
