"use client";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
export type Field = {
  name: string;
  label: string;
  optional?: boolean;
  type?: string;
  min?: number;
  options?: { value: string; label: string }[];
  hint?: string;
};
export function RecordForm({
  fields,
  path,
  method = "POST",
  defaults = {},
  onSaved,
  label = "Save",
  initial = {},
}: {
  fields: Field[];
  path: string;
  method?: string;
  defaults?: Record<string, unknown>;
  onSaved: (data: unknown) => void;
  label?: string;
  initial?: Record<string, string | number>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values: Record<string, unknown> = { ...defaults };
    const data = new FormData(form);
    for (const field of fields) {
      const value = String(data.get(field.name) ?? "").trim();
      if (value || (field.optional && method !== "POST"))
        values[field.name] = field.type === "number" ? Number(value) : value;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api(path, method, values);
      onSaved(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} aria-busy={busy}>
      {fields.map((f) => (
        <label className="f" key={f.name}>
          {f.label}
          {f.optional && <span className="muted"> (optional)</span>}
          {f.options ? (
            <select
              disabled={busy}
              name={f.name}
              required={!f.optional}
              defaultValue={initial[f.name] ?? ""}
            >
              <option value="">Select {f.label.toLowerCase()}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : f.type === "textarea" ? (
            <textarea
              disabled={busy}
              name={f.name}
              required={!f.optional}
              rows={6}
              defaultValue={initial[f.name] ?? ""}
            />
          ) : (
            <input
              disabled={busy}
              name={f.name}
              type={f.type ?? "text"}
              required={!f.optional}
              min={f.min}
              step={f.type === "number" ? "0.01" : undefined}
              defaultValue={initial[f.name] ?? ""}
            />
          )}{" "}
          {f.hint && <span className="small">{f.hint}</span>}
        </label>
      ))}
      {error && (
        <p className="note bad" role="alert">
          {error}
        </p>
      )}
      <button className="go" disabled={busy}>
        {busy ? "Saving…" : label}
      </button>
    </form>
  );
}
