import Link from "next/link";
export default function NotFound() {
  return (
    <main>
      <div className="card pad">
        <h1>Page not found</h1>
        <p className="muted">This page may have moved.</p>
        <Link className="btn go" href="/">
          Back to my subjects
        </Link>
      </div>
    </main>
  );
}
