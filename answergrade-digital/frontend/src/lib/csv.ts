const cell = (v: unknown) => {
  const s = String(v ?? "").replace(/^[=+@-](?=\D)/, "'$&");
  return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
};

/** Build a CSV in the browser and hand it to the user as a download. */
export function downloadCsv(name: string, rows: unknown[][]) {
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
