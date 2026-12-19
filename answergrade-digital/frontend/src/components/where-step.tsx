"use client";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import {
  LEVELS,
  NO_UNIVERSITY,
  labels,
  levelOptions,
  offersNoUniversity,
  parentOf,
  sectionsOf,
  unitBody,
  type AcademicKind,
  type AcademicUnit,
} from "@/lib/academics";

/** The value of the last choice of every select; it opens the small form instead of choosing a unit. */
const ADD = "+";

/**
 * A unit added by its name alone, in place. The server makes the code and, for a class, picks the
 * academic year. A refusal (the name exists already, a bad name) is shown under the field.
 */
function AddUnit({
  kinds,
  parentId,
  label,
  hint,
  placeholder,
  onAdded,
  onCancel,
}: {
  /** two kinds (campus, college) show a choice between them */
  kinds: AcademicKind[];
  parentId: string | null;
  label?: string;
  hint?: string;
  placeholder: string;
  onAdded: (unit: AcademicUnit) => void;
  /** absent when there is nothing to go back to: the level has no units yet */
  onCancel?: () => void;
}) {
  const [kind, setKind] = useState(kinds[0]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    // this form sits inside the wizard card; its Enter must not reach anything around it
    e.stopPropagation();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const unit = await api<AcademicUnit>(
        "/academics/units",
        "POST",
        unitBody(kind, name, parentId),
      );
      setName("");
      onAdded(unit);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="addrow" onSubmit={submit} aria-busy={busy}>
      {label}
      {hint && <div className="muted">{hint}</div>}
      <div className="row">
        {kinds.length > 1 && (
          <span className="seg">
            {kinds.map((k) => (
              <button
                key={k}
                type="button"
                className={kind === k ? "on" : ""}
                aria-pressed={kind === k}
                disabled={busy}
                onClick={() => setKind(k)}
              >
                {labels[k]}
              </button>
            ))}
          </span>
        )}
        <input
          autoFocus
          value={name}
          maxLength={160}
          placeholder={placeholder}
          aria-label={placeholder}
          // not disabled while saving: the field keeps the focus, so several sections can be typed in a row
          readOnly={busy}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
        />
        <button className="go" disabled={busy || !name.trim()}>
          {busy ? "Adding…" : "Add"}
        </button>
        {onCancel && (
          <button type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      {error && (
        <div className="note bad" role="alert">
          {error}
        </div>
      )}
    </form>
  );
}

/**
 * Step 1 of Create subject: where the subject is taught. The whole chain is chosen top down, and
 * anything that does not exist yet is added right here, so a teacher sets the structure up once.
 */
export function WhereStep({
  units,
  sel,
  sections,
  onSel,
  onSections,
  onAdded,
}: {
  units: AcademicUnit[];
  /** the chosen unit of each level, top down */
  sel: string[];
  sections: string[];
  onSel: (sel: string[]) => void;
  onSections: (ids: string[]) => void;
  /** a unit was created: `level` is its row, or "section" */
  onAdded: (unit: AcademicUnit, level: number | "section") => void;
}) {
  // the level, or "section", whose "+ Add new…" form is open
  const [adding, setAdding] = useState<number | "section" | null>(null);
  const classId = sel[LEVELS.length - 1];
  const classSections = sectionsOf(units, classId);
  return (
    <>
      {LEVELS.map((level, i) => {
        const parent = parentOf(sel, i);
        const closed = parent === undefined;
        const options = levelOptions(units, sel, i);
        const alone = i === 0 && offersNoUniversity(units);
        // nothing to choose from: ask for the name straight away
        const empty = !closed && !options.length && !alone;
        if (!closed && (empty || adding === i))
          return (
            <AddUnit
              key={level.label + "/" + parent}
              kinds={level.kinds}
              parentId={parent}
              label={level.label}
              hint={
                empty
                  ? `No ${level.noun} yet. Type its name to add it.`
                  : undefined
              }
              placeholder={`Name of the ${level.noun}`}
              onCancel={empty ? undefined : () => setAdding(null)}
              onAdded={(unit) => {
                setAdding(null);
                onAdded(unit, i);
              }}
            />
          );
        return (
          <label className="f" key={level.label}>
            {level.label}
            <select
              value={sel[i] ?? ""}
              disabled={closed}
              onChange={(e) => {
                const value = e.target.value;
                if (value === ADD) return setAdding(i);
                setAdding(null);
                onSel(value ? [...sel.slice(0, i), value] : sel.slice(0, i));
              }}
            >
              <option value="">{closed ? "—" : "Select…"}</option>
              {options.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
              {alone && <option value={NO_UNIVERSITY}>No university</option>}
              {!closed && <option value={ADD}>+ Add new…</option>}
            </select>
          </label>
        );
      })}
      <span className="cap">Section (pick one or more)</span>
      <div className="checks">
        {!classId ? (
          <span className="muted">Choose a class first.</span>
        ) : (
          <>
            {classSections.map((u) => (
              <label key={u.id}>
                <input
                  type="checkbox"
                  checked={sections.includes(u.id)}
                  onChange={(e) =>
                    onSections(
                      e.target.checked
                        ? [...sections, u.id]
                        : sections.filter((x) => x !== u.id),
                    )
                  }
                />
                {u.name}
              </label>
            ))}
            {!classSections.length && (
              <span className="muted">
                This class has no sections. The subject is created for the
                whole class.{" "}
              </span>
            )}
            {adding === "section" ? (
              <AddUnit
                key={classId}
                kinds={["SECTION"]}
                parentId={classId}
                placeholder="Name of the section, e.g. A"
                onCancel={() => setAdding(null)}
                onAdded={(unit) => onAdded(unit, "section")}
              />
            ) : (
              <button className="link" onClick={() => setAdding("section")}>
                + Add section
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
