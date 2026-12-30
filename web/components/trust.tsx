"use client";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Tabs } from "radix-ui";
import { count, credit, plural, SALES } from "@/lib/format";
import { dateRange } from "@/lib/labels";
import { CAUTION, certainty, notes, warnings } from "@/lib/summary";
import type { Filter, View } from "@/lib/view";

/** What a reader has to know before using the figures. */
export const alertCount = (view: View): number => warnings(view.analysis.summary).length + (certainty(view.analysis.summary).level === "thin" ? 1 : 0);

export function Trust({ view, filters, people }: { view: View; filters: Filter[]; people: boolean }) {
  const picked = filters.filter((f) => !f.not).map((f) => f.name);
  const s = view.analysis.summary;
  const sure = certainty(s);
  const list = warnings(s);
  const alerts = alertCount(view);
  const read = notes(s);
  const facts: [string, string][] = [
    ["Sales", s.sales === view.allSales ? count(s.sales) : `${count(s.sales)} of ${count(view.allSales)}`],
    ...(people ? [["People with a contact", count(s.people)] as [string, string]] : []),
    ["Contacts with a channel", count(s.touches)],
    ...(view.span ? [["Sales from", dateRange(view.span.first, view.span.last + 1)] as [string, string]] : []),
    ...(s.currency === SALES ? [["Amounts", "None in this file, so sales are counted"] as [string, string]] : [["Refunds taken off", credit(s.refunded, s.currency)] as [string, string]]),
  ];
  return (
    <Tabs.Root defaultValue="sure" asChild>
      <section className="panel" id="trust" aria-label="How far to trust this">
        <div className="tabs">
          <Tabs.List aria-label="How far to trust this">
            <Tabs.Trigger value="sure">Can I trust this?{alerts > 0 && <span className="count">{alerts}</span>}</Tabs.Trigger>
            <Tabs.Trigger value="file">Data used</Tabs.Trigger>
          </Tabs.List>
        </div>
        <Tabs.Content value="sure" tabIndex={-1}>
          <ul className="notes">
            {/* "The leader is steady" would be true and misleading when the filter made the leader. */}
            {!(picked.length && sure.level === "steady") && <li className={sure.level}>{sure.level === "steady" ? <CircleCheck size={18} strokeWidth={1.75} /> : <TriangleAlert size={18} strokeWidth={1.75} />}<p><strong>{sure.label}</strong>{sure.text}</p></li>}
            {picked.length > 0 && <li className="warn"><TriangleAlert size={18} strokeWidth={1.75} /><p><strong>The filter favours what it keeps</strong>Only sales with {picked.map((n) => `“${n}”`).join(" and ")} are left, so a high share here says little. Remove the filter to compare channels.</p></li>}
            {list.map((w) => <li key={w.code} className="warn"><TriangleAlert size={18} strokeWidth={1.75} /><p><strong>{w.title}</strong>{w.text}</p></li>)}
            <li><Info size={18} strokeWidth={1.75} /><p><strong>Credit is not proof of cause</strong>{CAUTION.slice(CAUTION.indexOf(".") + 2)}</p></li>
          </ul>
        </Tabs.Content>
        <Tabs.Content value="file" tabIndex={-1}>
          <dl className="facts">{facts.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
          {read.length > 0 && <><h3>How the file was read</h3><ul className="read">{read.map((r) => <li key={r}>{r}.</li>)}</ul></>}
          {s.sales < view.allSales && <p className="soft">These notes on how the file was read cover the whole file, not only {plural(s.sales, "filtered sale")}.</p>}
        </Tabs.Content>
      </section>
    </Tabs.Root>
  );
}
