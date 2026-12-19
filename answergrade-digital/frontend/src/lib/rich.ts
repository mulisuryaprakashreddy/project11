export type RichPart = { tex: boolean; s: string };

/**
 * Text may hold formulas between $ signs; a literal dollar sign is written \$.
 * Splits "speed $v$ costs \$5" into text, formula and text parts.
 */
export function richParts(value: string): RichPart[] {
  const out: RichPart[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ tex: false, s: buf.replaceAll("\\$", "$") });
    buf = "";
  };
  let i = 0;
  while (i < value.length) {
    const c = value[i];
    if (c === "\\" && value[i + 1] === "$") {
      buf += "\\$";
      i += 2;
      continue;
    }
    if (c === "$") {
      const end = value.indexOf("$", i + 1);
      if (end > i + 1 && value[end - 1] !== "\\") {
        flush();
        out.push({ tex: true, s: value.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}
