/** Scroll the nearest `.doc` pane so the element sits near its top, without moving the window. */
export function scrollInDoc(el: HTMLElement | null) {
  const box = el?.closest<HTMLElement>(".doc");
  if (!el || !box) return;
  box.scrollTop +=
    el.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
}
