import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card rise p-8 text-center">
      <h1 className="text-2xl font-semibold">This page does not exist</h1>
      <Link href="/" className="btn btn-primary mt-5">Go to the overview</Link>
    </div>
  );
}
