"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main>
      <div className="card pad">
        <h1>We couldn’t open this page.</h1>
        <p className="muted">Please try again.</p>
        <button className="go" onClick={reset}>
          Try again
        </button>
      </div>
    </main>
  );
}
