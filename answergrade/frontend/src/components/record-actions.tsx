"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { Modal } from "./modal";
import { RecordForm, type Field } from "./record-form";
export function RecordActions({
  entity,
  id,
  name,
  fields = [],
  initial = {},
  onSaved,
  deletePath,
  deleteLabel = "Delete",
  description,
}: {
  entity: string;
  id: string;
  name: string;
  fields?: Field[];
  initial?: Record<string, string | number>;
  onSaved: () => void;
  deletePath?: string;
  deleteLabel?: string;
  description?: string;
}) {
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = "/management/" + entity + "/" + id;
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api(deletePath ?? endpoint, "DELETE");
      setMode(null);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <span className="row">
        {!!fields.length && (
          <button type="button" title={"Edit " + name} aria-label={"Edit " + name} onClick={() => setMode("edit")}>
            Edit
          </button>
        )}
        <button
          type="button"
          className="bad"
          title={deleteLabel + " " + name}
          aria-label={deleteLabel + " " + name}
          onClick={() => {
            setError("");
            setMode("delete");
          }}
        >
          {deleteLabel}
        </button>
      </span>
      {mode === "edit" && (
        <Modal title={"Edit " + name} onClose={() => setMode(null)}>
          <RecordForm
            path={endpoint}
            method="PATCH"
            fields={fields}
            initial={initial}
            label="Update"
            onSaved={() => {
              setMode(null);
              onSaved();
            }}
          />
        </Modal>
      )}
      {mode === "delete" && (
        <Modal
          title={deleteLabel + " " + name + "?"}
          onClose={() => {
            if (!busy) setMode(null);
          }}
        >
          <div aria-busy={busy}>
            <p>
              {description ??
                "This action cannot be undone. Records used elsewhere cannot be deleted."}
            </p>
            {error && (
              <p className="note bad" role="alert">
                {error}
              </p>
            )}
            <div className="row end">
              <button disabled={busy} onClick={() => setMode(null)}>
                Cancel
              </button>
              <button
                className="go bad"
                disabled={busy}
                onClick={remove}
              >
                {busy ? "Please wait…" : deleteLabel}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
