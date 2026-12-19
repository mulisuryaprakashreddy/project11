import Link from "next/link";
import type { ReactNode } from "react";

export function Heading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="toolbar">
      <div>
        <h1>{title}</h1>
        <div className="muted">{description}</div>
      </div>
      <span className="grow" />
      {action}
    </header>
  );
}
export function Badge({ children }: { children: ReactNode }) {
  const text =
    typeof children === "string" ? children.replaceAll("_", " ") : children;
  const tone =
    text === "Active" || text === "Connected"
      ? " ok"
      : text === "Inactive"
        ? " warn"
        : "";
  return <span className={"pill" + tone}>{text}</span>;
}
export function Empty({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="hint">
      <b>{title}</b>
      <div>{description}</div>
    </div>
  );
}
export function ResourceState({
  loading,
  error,
  retry,
}: {
  loading: boolean;
  error: string;
  retry: () => void;
}) {
  if (error)
    return (
      <div className="note bad" role="alert">
        {error}{" "}
        <button className="link" onClick={retry}>
          Try again
        </button>
      </div>
    );
  return loading ? (
    <p className="muted" role="status">
      Loading…
    </p>
  ) : null;
}
export function Back({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return <Link href={href}>‹ {children}</Link>;
}
