"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => {
      element?.close();
      previous?.focus();
    };
  }, []);
  function close() {
    if (!dialog.current?.querySelector('[aria-busy="true"]')) onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header className="shead">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="link"
          aria-label="Close dialog"
          onClick={close}
        >
          Close
        </button>
      </header>
      {children}
    </dialog>
  );
}
