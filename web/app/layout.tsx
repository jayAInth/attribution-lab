import "@fontsource-variable/inter";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { THEME_SCRIPT } from "@/components/theme";
import { TopBar } from "@/components/top-bar";
import { SITE } from "@/lib/site";
import "./globals.css";

/** AWS Amplify answers in-app navigation to ready-made pages with a full page, so the browser reloads and loses unsaved work. */
export const dynamic = "force-dynamic";

const description = "Drop in a CSV and see which channels get credit for your sales, and how much that depends on the way you count. Your file stays in your browser.";
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Which channels led to your sales? | Attribution lab", template: "%s | Attribution lab" },
  description,
  openGraph: { title: "Which channels led to your sales?", description, url: SITE, siteName: "Attribution lab", type: "website", images: [{ url: "/social.png", width: 1200, height: 630, alt: "A dashboard with revenue over time, credit by channel and the paths before a sale" }] },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#fafafa" }, { media: "(prefers-color-scheme: dark)", color: "#0b0b0d" }] };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>
        <a className="skip" href="#content">Skip to the content</a>
        <Providers>
          <TopBar />
          <main id="content" tabIndex={-1}>{children}</main>
        </Providers>
      </body>
    </html>
  );
}
