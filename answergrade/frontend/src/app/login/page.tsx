"use client";
import { useState, type FormEvent } from "react";
import { signInNote, type SignInNote } from "@/lib/account";
import { api } from "@/lib/api";
import type { Session } from "@/lib/types";

export default function Login() {
  const [error, setError] = useState<SignInNote | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const result = await api<Session>(
        "/auth/login",
        "POST",
        Object.fromEntries(form),
      );
      sessionStorage.setItem("answergrade.session", JSON.stringify(result));
      // A full page load, not a client navigation. Next.js keeps the screens visited last alive while they
      // are hidden, with everything they hold: this form with the password typed into it, and the screens
      // of whoever was signed in before. Loading the page afresh drops all of that.
      window.location.replace("/");
    } catch (e) {
      // the server's own message, as given
      setError(signInNote(e as Error & { status?: number }));
      setBusy(false);
    }
  }
  return (
    <>
      <header className="bar">
        <span className="brand">Answer Evaluator</span>
      </header>
      <main className="login">
        <form className="card form" onSubmit={submit}>
          <h1>Sign in</h1>
          <p className="muted">For teachers and administrators.</p>
          <label className="f">
            Email address
            <input
              name="email"
              type="email"
              autoComplete="username"
              required
              placeholder="you@school.edu"
            />
          </label>
          <label className="f">
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="Enter your password"
            />
          </label>
          {error && (
            <div
              className={"note " + error.tone}
              style={{ marginBottom: 12 }}
              role="alert"
            >
              {error.text}
            </div>
          )}
          <button className="go" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="muted small">
            Need access? Contact your administrator. Students do not need an
            account.
          </p>
        </form>
      </main>
    </>
  );
}
