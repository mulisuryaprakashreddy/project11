"use client";
import { useState } from "react";
export async function accounts(path, method = "GET", body) {
  const response = await fetch("/api/" + path, {
    method,
    headers: { "X-Exam": "local", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 403) {
    location.replace("/");
    throw Error("Please sign in again.");
  }
  const data = await response.json();
  if (!response.ok)
    throw Error(data.detail || "Could not complete the request.");
  return data;
}
export function TeacherForm({ admin = false, onSuccess }) {
  const [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { name, username, password, confirm } = Object.fromEntries(
      new FormData(form),
    );
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const teacher = await accounts(
        admin ? "admin/teachers" : "register",
        "POST",
        { name, username, password },
      );
      form.reset();
      onSuccess(teacher);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="teacherForm" onSubmit={submit}>
      <label>
        Full name
        <input required name="name" maxLength={100} autoComplete="name" />
      </label>
      <label>
        Username
        <input
          required
          name="username"
          minLength={3}
          maxLength={40}
          autoCapitalize="none"
          autoComplete="username"
        />
        <small>Use 3–40 letters, numbers, dots, underscores or hyphens.</small>
      </label>
      <label>
        Password
        <input
          required
          name="password"
          type="password"
          minLength={10}
          maxLength={200}
          autoComplete="new-password"
        />
        <small>Use at least 10 characters.</small>
      </label>
      <label>
        Confirm password
        <input
          required
          type="password"
          name="confirm"
          autoComplete="new-password"
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={saving}>
        {saving ? "Saving…" : admin ? "Add teacher" : "Create account"}
      </button>
    </form>
  );
}
