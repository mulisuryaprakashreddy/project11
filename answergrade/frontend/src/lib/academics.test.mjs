import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LEVELS,
  NO_UNIVERSITY,
  ROOT_KINDS,
  children,
  fillSelection,
  kindsLabel,
  labels,
  levelOptions,
  needsSetup,
  offersNoUniversity,
  parentOf,
  sectionsOf,
  unitBody,
  withAdded,
} from "./academics.ts";

const unit = (id, kind, parentId = null, active = true) => ({
  id,
  kind,
  name: id,
  parentId,
  active,
});
// one full chain under a university, and an older college that stands alone
const tree = [
  unit("u1", "UNIVERSITY"),
  unit("c1", "CAMPUS", "u1"),
  unit("d1", "DEPARTMENT", "c1"),
  unit("p1", "PROGRAMME", "d1"),
  unit("k1", "CLASS", "p1"),
  unit("s1", "SECTION", "k1"),
  unit("s2", "SECTION", "k1"),
  unit("old", "COLLEGE"),
  unit("od", "DEPARTMENT", "old"),
];
const ids = (list) => list.map((u) => u.id);

test("the chain starts at the university", () => {
  assert.deepEqual(
    LEVELS.map((l) => l.label),
    ["University", "Campus / College", "Department", "Programme", "Class"],
  );
  assert.equal(labels.UNIVERSITY, "University");
  assert.deepEqual(children.UNIVERSITY, ["CAMPUS", "COLLEGE"]);
  assert.equal(ROOT_KINDS[0], "UNIVERSITY");
  assert.equal(kindsLabel(children.UNIVERSITY), "Campus / College");
});

test("each level offers the units under the one chosen above it", () => {
  assert.deepEqual(ids(levelOptions(tree, [], 0)), ["u1"]);
  // nothing chosen above: the level is closed
  assert.equal(parentOf([], 1), undefined);
  assert.deepEqual(levelOptions(tree, [], 1), []);
  assert.deepEqual(ids(levelOptions(tree, ["u1"], 1)), ["c1"]);
  assert.deepEqual(ids(levelOptions(tree, ["u1", "c1"], 2)), ["d1"]);
  assert.deepEqual(ids(sectionsOf(tree, "k1")), ["s1", "s2"]);
  assert.deepEqual(sectionsOf(tree, undefined), []);
});

test("'No university' reaches a campus or college that stands alone", () => {
  assert.equal(offersNoUniversity(tree), true);
  assert.equal(offersNoUniversity(tree.slice(0, 7)), false);
  assert.equal(parentOf([NO_UNIVERSITY], 1), null);
  assert.deepEqual(ids(levelOptions(tree, [NO_UNIVERSITY], 1)), ["old"]);
  assert.deepEqual(ids(levelOptions(tree, [NO_UNIVERSITY, "old"], 2)), ["od"]);
});

test("a unit that was switched off is not offered", () => {
  const off = [unit("u1", "UNIVERSITY"), unit("c1", "CAMPUS", "u1", false)];
  assert.deepEqual(levelOptions(off, ["u1"], 1), []);
  assert.equal(offersNoUniversity([unit("c", "COLLEGE", null, false)]), false);
});

test("a chain set up once is chosen already", () => {
  const one = tree.slice(0, 7);
  assert.deepEqual(fillSelection(one, []), ["u1", "c1", "d1", "p1", "k1"]);
  // two choices at the top: nothing is guessed
  assert.deepEqual(fillSelection(tree, []), []);
  // the chain used last time comes back, and what follows a single choice is filled in
  assert.deepEqual(fillSelection(tree, [NO_UNIVERSITY]), [NO_UNIVERSITY, "old", "od"]);
  assert.deepEqual(fillSelection(tree, ["u1", "c1"]), ["u1", "c1", "d1", "p1", "k1"]);
  // a remembered unit that no longer exists ends the chain there
  assert.deepEqual(fillSelection(tree, ["gone", "c1"]), []);
  // only campuses at the top: "No university" is the single choice
  assert.deepEqual(fillSelection(tree.slice(7), []), [NO_UNIVERSITY, "old", "od"]);
  assert.deepEqual(fillSelection([], []), []);
});

test("choices under a level that changed are not kept", () => {
  const two = [
    ...tree.slice(0, 7),
    unit("u2", "UNIVERSITY"),
    unit("c2", "CAMPUS", "u2"),
    unit("c3", "CAMPUS", "u2"),
  ];
  assert.deepEqual(fillSelection(two, ["u2", "c1", "d1"]), ["u2"]);
});

test("a unit is added by name only", () => {
  assert.deepEqual(unitBody("UNIVERSITY", "  Osmania University "), {
    kind: "UNIVERSITY",
    name: "Osmania University",
  });
  assert.deepEqual(unitBody("COLLEGE", "City College", "u1"), {
    kind: "COLLEGE",
    name: "City College",
    parentId: "u1",
  });
  assert.deepEqual(Object.keys(unitBody("CAMPUS", "Main", null)), ["kind", "name"]);
});

test("a unit added a moment ago is listed until the tree is read again", () => {
  const added = [unit("n1", "UNIVERSITY")];
  assert.deepEqual(ids(withAdded([], added)), ["n1"]);
  assert.deepEqual(ids(withAdded([unit("n1", "UNIVERSITY"), unit("x", "CAMPUS")], added)), ["n1", "x"]);
});

test("the first step is to set up where the teacher teaches", () => {
  assert.equal(needsSetup(0, []), true);
  assert.equal(needsSetup(0, [unit("c", "COLLEGE", null, false)]), true);
  assert.equal(needsSetup(0, tree), false);
  assert.equal(needsSetup(2, []), false);
});
