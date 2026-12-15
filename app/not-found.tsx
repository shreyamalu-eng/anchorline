import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card p-6">
      <h1 className="text-2xl font-semibold">This page does not exist</h1>
      <p className="mt-2"><Link href="/" className="link">Go to the pilot's home page</Link></p>
    </div>
  );
}
