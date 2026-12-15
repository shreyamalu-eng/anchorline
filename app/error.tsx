"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card p-6">
      <h1 className="text-2xl font-semibold">The figures could not be loaded</h1>
      <p className="mt-2 max-w-prose text-muted">The records database did not answer. Trading is separate and is not affected. Wait a minute, then load the page again.</p>
      <button onClick={reset} className="mt-5 min-h-11 rounded-md bg-sea-deep px-4 font-medium text-white hover:bg-hull">Load again</button>
    </div>
  );
}
