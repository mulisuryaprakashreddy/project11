"use client";
import { Modal } from "./modal";
import { RecordActions } from "./record-actions";
import Link from "next/link";
import { useState } from "react";
import {
  ROOT_KINDS,
  children,
  kindsLabel,
  labels,
  type AcademicUnit,
  type AcademicYear,
  type AcademicKind,
} from "@/lib/academics";
import { RecordForm, type Field } from "./record-form";
import { Badge, Empty } from "./ui";

type Branch = { unit: AcademicUnit; branches: Branch[] };
/**
 * Add a unit by its name. The server makes the code and, for a class, picks the academic year and
 * semester 1; an admin who wants to set those opens "More options".
 */
function AddUnit({
  parent,
  years,
  admin,
  onSaved,
  onCancel,
}: {
  parent?: AcademicUnit;
  years: AcademicYear[];
  admin: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  // at the top a university, or a campus or college that stands alone; under a university a campus or a college
  const kinds = parent ? children[parent.kind] : ROOT_KINDS;
  const [kind, setKind] = useState<AcademicKind>(kinds[0]);
  const [more, setMore] = useState(false);
  const fields: Field[] = [
    { name: "name", label: labels[kind] + " name" },
    ...(more
      ? [
          {
            name: "code",
            label: "Unique code",
            optional: true,
            hint: "Letters, numbers, hyphens and underscores. Left empty, it is made from the name.",
          },
          ...(kind === "CLASS"
            ? [
                {
                  name: "academicYearId",
                  label: "Academic year",
                  optional: true,
                  options: years
                    .filter((y) => y.active)
                    .map((y) => ({ value: y.id, label: y.name })),
                  hint: "Left empty, the current academic year is used.",
                },
                {
                  name: "semesterNumber",
                  label: "Semester",
                  optional: true,
                  type: "number",
                  min: 1,
                  hint: "Left empty, semester 1 is used.",
                },
              ]
            : []),
        ]
      : []),
  ];
  return (
    <Modal
      title={
        "Add " +
        kindsLabel(kinds).toLowerCase() +
        (parent ? " under " + parent.name : "")
      }
      onClose={onCancel}
    >
      {kinds.length > 1 && (
        <label className="f">
          Type
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as AcademicKind)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
        </label>
      )}
      <RecordForm
        path="/academics/units"
        fields={fields}
        defaults={{ kind, ...(parent ? { parentId: parent.id } : {}) }}
        label="Add"
        onSaved={onSaved}
      />
      {admin && (
        <p className="small">
          <button
            type="button"
            className="link small"
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            {more ? "Fewer options" : "More options"}
          </button>
        </p>
      )}
    </Modal>
  );
}
export function AcademicTree({
  units,
  years,
  admin,
  rootId,
  onSaved,
}: {
  units: AcademicUnit[];
  years: AcademicYear[];
  admin: boolean;
  rootId?: string;
  onSaved: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const byParent = new Map<string | null, AcademicUnit[]>();
  for (const unit of units) {
    const siblings = byParent.get(unit.parentId) ?? [];
    siblings.push(unit);
    byParent.set(unit.parentId, siblings);
  }
  const build = (unit: AcademicUnit, ancestors: Set<string>): Branch => ({
    unit,
    branches: (byParent.get(unit.id) ?? [])
      .filter((u) => !ancestors.has(u.id))
      .map((u) => build(u, new Set([...ancestors, u.id]))),
  });
  const roots = (
    rootId ? units.filter((u) => u.id === rootId) : (byParent.get(null) ?? [])
  ).map((u) => build(u, new Set([u.id])));
  const search = query.trim().toLowerCase();
  function filter(branch: Branch): Branch | null {
    if (
      (branch.unit.name + " " + branch.unit.code).toLowerCase().includes(search)
    )
      return branch;
    const branches = branch.branches
      .map(filter)
      .filter((b): b is Branch => b !== null);
    return branches.length ? { ...branch, branches } : null;
  }
  const visible = search
    ? roots.map(filter).filter((b): b is Branch => b !== null)
    : roots;
  function toggle(id: string, open: boolean) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  function saved(parentId: string | null) {
    setAdding(null);
    if (parentId) {
      setExpanded((prev) => new Set([...prev, parentId]));
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(parentId);
        return next;
      });
    }
    onSaved();
  }
  function node(branch: Branch, depth: number) {
    const { unit, branches } = branch;
    // what can be added under this unit; a university takes a campus or a college
    const childKinds = children[unit.kind];
    const childKind = childKinds[0];
    const subjectOwner =
      unit.kind === "SECTION"
        ? units.find((u) => u.id === unit.parentId)
        : unit;
    const hasSubjects = unit.kind === "CLASS" || unit.kind === "SECTION";
    const expandable = !!childKind || hasSubjects;
    const open = search
      ? true
      : expanded.has(unit.id) || (!collapsed.has(unit.id) && depth === 0);
    return (
      <li key={unit.id} className="academic-node">
        <div className="tree-node-row">
          <button
            className="tree-toggle"
            disabled={!expandable}
            aria-label={(open ? "Collapse " : "Expand ") + unit.name}
            aria-expanded={expandable ? open : undefined}
            aria-controls={expandable ? "branch-" + unit.id : undefined}
            onClick={() => toggle(unit.id, open)}
          >
            {expandable ? (open ? "▾" : "▸") : "·"}
          </button>
          <div className="tree-node-title">
            <Link href={"/academics/" + unit.id}>{unit.name}</Link>
            <small>
              {labels[unit.kind]} · {unit.code}
              {unit.academicYear
                ? " · " +
                  unit.academicYear.name +
                  " · Semester " +
                  unit.semesterNumber
                : ""}
            </small>
          </div>
          {!unit.active && <Badge>Inactive</Badge>}
          {/* adding is open to teachers too; renaming and deleting stay with the admin */}
          {unit.active && childKind && (
            <button
              className="tree-add"
              onClick={() => {
                setAdding(unit.id);
                setExpanded((prev) => new Set([...prev, unit.id]));
                setCollapsed((prev) => {
                  const next = new Set(prev);
                  next.delete(unit.id);
                  return next;
                });
              }}
            >
              + Add {kindsLabel(childKinds).toLowerCase()}
            </button>
          )}
          {admin && (
            <RecordActions
              entity="academic-units"
              id={unit.id}
              name={unit.name}
              fields={[{ name: "name", label: "Name" }]}
              initial={{ name: unit.name }}
              onSaved={onSaved}
            />
          )}
          <Link
            className="tree-manage"
            href={"/academics/" + unit.id}
            aria-label={"Manage " + unit.name}
          >
            Details →
          </Link>
        </div>
        {adding === unit.id && (
          <AddUnit
            parent={unit}
            years={years}
            admin={admin}
            onCancel={() => setAdding(null)}
            onSaved={() => saved(unit.id)}
          />
        )}
        {expandable && (
          <div id={"branch-" + unit.id} hidden={!open}>
            {branches.length > 0 ? (
              <ul className="academic-branches">
                {branches.map((b) => node(b, depth + 1))}
              </ul>
            ) : (
              childKind && (
                <p className="tree-placeholder">
                  No {kindsLabel(childKinds).toLowerCase()} added yet.
                </p>
              )
            )}
            {hasSubjects && (
              <div className="tree-subject-group">
                <Link
                  className="subject-group-title"
                  href={"/academics/" + unit.id + "/subjects"}
                >
                  ▥ Connected subjects{" "}
                  <span className="pill">
                    {subjectOwner?.subjects.length ?? 0}
                  </span>
                  <span className="tree-manage">Open →</span>
                </Link>
                {subjectOwner?.subjects.map(({ subject }) => (
                  <Link
                    className="nested-subject"
                    key={subject.id}
                    href={"/academics/" + unit.id + "/subjects/" + subject.id}
                  >
                    <span aria-hidden>↳</span>
                    <span>
                      {subject.name}
                      <small>{subject.code ?? "Subject"}</small>
                    </span>
                  </Link>
                ))}
                {!subjectOwner?.subjects.length && (
                  <p className="muted small">
                    {unit.kind === "SECTION"
                      ? "No subjects connected to the parent class."
                      : "Open Connected subjects to connect your class subjects."}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </li>
    );
  }
  return (
    <section className="card pad">
      <div className="shead">
        <div>
          <h2>{rootId ? "Branch hierarchy" : "Academic hierarchy"}</h2>
          <p className="muted small">
            Expand a branch to find its classes, sections and connected
            subjects.
          </p>
        </div>
        {!rootId && (
          <button
            className="btn go"
            onClick={() => setAdding(adding === "root" ? null : "root")}
          >
            + Add university
          </button>
        )}
      </div>
      <div className="tree-toolbar">
        <label className="f grow">
          Search hierarchy
          <input
            placeholder="Search a name or code…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="row">
          <button
            disabled={!!search || !units.length}
            onClick={() => {
              setExpanded(new Set(units.map((u) => u.id)));
              setCollapsed(new Set());
            }}
          >
            Expand all
          </button>
          <button
            disabled={!!search || !units.length}
            onClick={() => {
              setExpanded(new Set());
              setCollapsed(new Set(units.map((u) => u.id)));
            }}
          >
            Collapse all
          </button>
        </div>
      </div>
      {search && (
        <p className="muted small">
          Matching branches are expanded with their parent hierarchy.
        </p>
      )}
      {adding === "root" && (
        <AddUnit
          years={years}
          admin={admin}
          onCancel={() => setAdding(null)}
          onSaved={() => saved(null)}
        />
      )}
      <ul className="academic-tree" aria-label="Nested academic hierarchy">
        {visible.map((b) => node(b, 0))}
      </ul>
      {!visible.length && (
        <Empty
          title={
            search ? "No matching branches" : "Start your academic hierarchy"
          }
          description={
            search
              ? "Try a different name or code."
              : "Add a university above (or a campus or college that stands alone), then add each campus, department, programme, class and section inside its parent."
          }
        />
      )}
    </section>
  );
}
