// A skeleton in the shape of the page, so nothing jumps when the figures arrive.
export default function Loading() {
  return (
    <div role="status" aria-label="Loading the latest figures" className="animate-pulse">
      <div className="h-7 w-48 rounded-md bg-line" />
      <div className="mt-3 h-3 w-72 rounded bg-line" />
      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="card h-[420px]" />
        <div className="card h-[420px]" />
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="card h-20" />)}</div>
      <span className="sr-only">Loading the latest figures…</span>
    </div>
  );
}
