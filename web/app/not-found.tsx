import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page">
      <h1>This page does not exist</h1>
      <p><Link href="/">Go to the tool</Link></p>
    </div>
  );
}
