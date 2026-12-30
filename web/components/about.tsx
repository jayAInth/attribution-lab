import Link from "next/link";
import { OTHER_APPS, REPO } from "@/lib/site";

export const About = () => (
  <footer className="about">
    <p><span>Built by Jayanth Balaji Uppu.</span><a href={REPO}>Source code</a><Link href="/privacy">Privacy</Link></p>
    <p><span>Other apps:</span>{OTHER_APPS.map((a) => <a key={a.url} href={a.url}>{a.name}</a>)}</p>
  </footer>
);
