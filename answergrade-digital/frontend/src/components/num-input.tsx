"use client";
import { useState, type InputHTMLAttributes } from "react";

/** A number field that reports every keystroke as a number but lets the teacher type "1." on the way to "1.5". */
export function NumInput({
  value,
  onValue,
  ...rest
}: {
  value: number;
  onValue: (value: number) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      step="0.5"
      min="0"
      {...rest}
      value={draft ?? String(value)}
      onChange={(e) => {
        setDraft(e.target.value);
        onValue(Number(e.target.value) || 0);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
