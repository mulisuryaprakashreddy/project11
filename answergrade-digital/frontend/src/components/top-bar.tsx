"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { clearSession } from "@/lib/api";
import type { ExamCard } from "@/lib/types";
import { useUser } from "./app-shell";
import { ChangePassword } from "./change-password";

const TABS = [
  ["papers", "Papers"],
  ["students", "Students"],
  ["eval", "Evaluation"],
  ["results", "Results"],
] as const;
const ADMIN = [
  ["/academics", "Academic structure"],
  ["/subjects", "Subjects"],
  ["/teachers", "Teachers"],
] as const;

/** The navy bar on top of every screen. Inside an exam it carries the four tabs. */
export function TopBar({ exam }: { exam?: ExamCard }) {
  const user = useUser();
  const path = usePathname();
  const [changing, setChanging] = useState(false);
  const role = user?.role === "ADMIN" ? "Admin" : "Teacher";
  const segment = path.split("/")[3] ?? "papers";
  const tab = segment === "check" || segment === "split" ? "students" : segment;
  const locked = exam && exam.status !== "confirmed";
  return (
    <>
      <header className="bar">
        <Link className="brand" href="/">
          Answer Evaluator
        </Link>
        {exam && (
          <span className="sub">
            {[exam.name, exam.code, ...exam.path.slice(-2)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        <nav>
          {exam
            ? TABS.map(([key, label]) => {
                const off = locked && key !== "papers";
                return (
                  <Link
                    key={key}
                    href={`/s/${exam.id}/${key}`}
                    className={(tab === key ? "on" : "") + (off ? " locked" : "")}
                    title={off ? "Confirm the question paper first" : undefined}
                  >
                    {label}
                  </Link>
                );
              })
            : // a teacher adds to the academic structure too; subjects and teachers are the admin's
              ADMIN.slice(0, user?.role === "ADMIN" ? ADMIN.length : 1).map(
                ([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className={path.startsWith(href) ? "on" : ""}
                >
                  {label}
                </Link>
                ),
              )}
        </nav>
        <span className="who">
          <span
            className="sub"
            title={user?.name ? `${role} · ${user.email}` : role}
          >
            {user?.name || user?.email}
          </span>
          <button onClick={() => setChanging(true)}>Change password</button>
          <button
            onClick={() => {
              clearSession();
              // A full page load on purpose, not the router: nothing the signed-out user had on screen
              // stays in the browser's memory (Next.js keeps hidden screens alive across router navigations).
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.assign("/login");
            }}
          >
            Sign out
          </button>
        </span>
      </header>
      {/* outside the bar, so the dialog does not take the bar's button colours */}
      {changing && <ChangePassword onClose={() => setChanging(false)} />}
    </>
  );
}
