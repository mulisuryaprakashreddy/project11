"use client";
import { useState, type FormEvent } from "react";
import { MIN_PASSWORD, passwordProblem } from "@/lib/account";
import { api } from "@/lib/api";

/** The signed-in teacher or admin changes their own password. */
export function ChangePassword({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    // a password is sent exactly as typed: spaces can be part of it
    const current = String(form.get("currentPassword") ?? "");
    const next = String(form.get("newPassword") ?? "");
    const problem = passwordProblem(
      current,
      next,
      String(form.get("repeatPassword") ?? ""),
    );
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      await api<{ changed: true }>("/auth/password", "POST", {
        currentPassword: current,
        newPassword: next,
      });
      setDone(true);
    } catch (e) {
      // for example "The current password is not correct."
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="overlay"
      onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
    >
      <form className="dialog" onSubmit={submit} aria-busy={busy}>
        <h2 style={{ marginBottom: 12 }}>Change password</h2>
        {done ? (
          <>
            <div className="note ok" style={{ marginBottom: 12 }} role="status">
              Your password was changed. Use the new one the next time you sign
              in.
            </div>
            <div className="row">
              <span className="grow" />
              <button type="button" className="go" autoFocus onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            {error && (
              <div
                className="note bad"
                style={{ marginBottom: 10 }}
                role="alert"
              >
                {error}
              </div>
            )}
            <label className="f">
              Current password
              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                autoFocus
                disabled={busy}
              />
            </label>
            <label className="f">
              New password (at least {MIN_PASSWORD} characters)
              <input
                name="newPassword"
                type="password"
                autoComplete="new-password"
                disabled={busy}
              />
            </label>
            <label className="f">
              Repeat the new password
              <input
                name="repeatPassword"
                type="password"
                autoComplete="new-password"
                disabled={busy}
              />
            </label>
            <div className="row">
              <button type="button" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <span className="grow" />
              <button className="go" disabled={busy}>
                {busy ? "Changing…" : "Change password"}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
