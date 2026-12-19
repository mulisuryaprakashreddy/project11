"use client";
import { useState } from "react";

export const PAPER_TYPES =
  ".pdf,.docx,.png,.jpg,.jpeg,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg";
export const SHEET_TYPES = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";

/** A dashed box that takes one file by drop or by click. */
export function FileDrop({
  label,
  file,
  accept,
  disabled,
  onFile,
}: {
  label: string;
  file: File | null;
  accept: string;
  disabled?: boolean;
  onFile: (file: File | null) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={"drop" + (file ? " has" : "") + (over ? " over" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) onFile(e.dataTransfer.files[0] ?? null);
      }}
    >
      <input
        type="file"
        hidden
        accept={accept}
        disabled={disabled}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
      <b>{label}</b>
      <br />
      {file
        ? file.name
        : "Drop a PDF, Word file or image here, or click to choose"}
    </label>
  );
}
