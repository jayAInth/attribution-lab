"use client";
import { BookOpen, CircleHelp, Code, ExternalLink, FlaskConical, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DropdownMenu as Menu } from "radix-ui";
import { OTHER_APPS, REPO } from "@/lib/site";
import { Mark } from "./icons";
import { ThemeSwitch } from "./theme";

const PAGES = [
  { href: "/how-it-works", label: "How it works", Icon: BookOpen },
  { href: "/examples", label: "Examples", Icon: FlaskConical },
  { href: "/privacy", label: "Privacy", Icon: ShieldCheck },
];

export function TopBar() {
  const path = usePathname();
  return (
    <header className="top">
      <div className="wrap">
        <Link href="/" className="brand"><Mark />Attribution lab</Link>
        <nav aria-label="Main">
          <Link href="/" aria-current={path === "/" ? "page" : undefined}>Dashboard</Link>
          {PAGES.slice(0, 2).map((p) => <Link key={p.href} href={p.href} aria-current={path === p.href ? "page" : undefined}>{p.label}</Link>)}
        </nav>
        <ThemeSwitch />
        <Menu.Root modal={false}>
          <Menu.Trigger className="icon-button" aria-label="Help and about"><CircleHelp size={18} strokeWidth={1.75} /></Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className="menu" align="end" sideOffset={6} collisionPadding={8}>
              {PAGES.map(({ href, label, Icon }) => (
                <Menu.Item key={href} asChild><Link href={href}><Icon size={16} strokeWidth={1.75} />{label}</Link></Menu.Item>
              ))}
              <Menu.Item asChild><a href={REPO}><Code size={16} strokeWidth={1.75} />Source code</a></Menu.Item>
              <Menu.Separator />
              <Menu.Label>Other apps</Menu.Label>
              {OTHER_APPS.map((a) => <Menu.Item key={a.url} asChild><a href={a.url}><ExternalLink size={16} strokeWidth={1.75} />{a.name}</a></Menu.Item>)}
              <Menu.Separator />
              <Menu.Label>Built by Jayanth Balaji Uppu</Menu.Label>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </header>
  );
}
