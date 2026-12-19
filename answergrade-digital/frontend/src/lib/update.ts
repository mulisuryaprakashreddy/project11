// Small typed helpers for editing one part of a nested value without mutating it.
// An `Up<T>` takes a function from the old value to the new one, so a late update never works on stale data.

export type Up<T> = (fn: (prev: T) => T) => void;

/** The updater of one field. */
export const sub =
  <T, K extends keyof T>(up: Up<T>, key: K): Up<NonNullable<T[K]>> =>
  (fn) =>
    up((prev) => ({ ...prev, [key]: fn(prev[key] as NonNullable<T[K]>) }));

/** The updater of one list item. */
export const at =
  <T>(up: Up<T[]>, index: number): Up<T> =>
  (fn) =>
    up((list) => list.map((x, i) => (i === index ? fn(x) : x)));

export const without = <T>(list: T[], index: number): T[] =>
  list.filter((_, i) => i !== index);
