"use client";
import { ArrowUp, Copy, LoaderCircle, Check, Square } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MAX_CHANNELS, MAX_QUESTION, toSend } from "@/lib/ask/input";
import type { Answer } from "@/lib/ask/run";
import { count, plural } from "@/lib/format";
import { useLive } from "@/lib/live/use-live";
import { warnings } from "@/lib/summary";
import type { View } from "@/lib/view";
import { Sheet } from "./ui";

const IDEAS = ["Which channel depends most on the method?", "How do first touch and last touch differ?", "How sure is the first place?"];

export function Ask({ view, only, onSaid }: { view: View; only: string; onSaid: (t: string) => void }) {
  const { status, steps, result, error, quota, live, run, stop, reset } = useLive<Answer>("/api/ask");
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [empty, setEmpty] = useState(false);
  const [peek, setPeek] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const s = view.analysis.summary;
  const data = toSend(s, [...(only ? [{ title: `Only ${only}` }] : []), ...warnings(s)].slice(0, 10));
  const running = status === "running";
  const off = live?.ready === false;
  const used = quota?.remaining === 0;
  const nothing = s.channels.length === 0 || s.total <= 0;
  useEffect(() => {
    if (status === "done") heading.current?.focus({ preventScroll: true });
  }, [status]);
  // Other figures on the page make an old answer wrong.
  const version = JSON.stringify([s.total, s.sales, s.lookbackDays, s.channels.length, only]);
  useEffect(() => reset, [version, reset]);

  const send = (text = question) => {
    const q = text.trim();
    setEmpty(q.length < 3);
    if (q.length < 3) return input.current?.focus();
    if (running || used || nothing) return;
    setAsked(q);
    void run({ question: q, result: data });
  };
  const text = result?.kind === "answer" ? result.sentences.map((x) => x.map((p) => p.text).join("")).join(" ") : "";
  const wrong = empty ? "Write a question first." : status === "failed" ? error?.message : "";
  const shown = running || (result && status === "done");

  return (
    <section className="panel ask" aria-labelledby="ask">
      <div className="tabs"><h2 id="ask">Ask about this data</h2>{quota && !off && <span className="soft">{used ? "No questions left today" : `${quota.remaining} of ${quota.limit} questions left today`}</span>}</div>
      <div className="ask-body">
        {off && <p className="empty">{live?.message ?? "Questions are switched off right now."} Everything else on this page works. <Link href="/examples#answers">See example answers</Link>.</p>}
        {!off && !shown && (
          <div className="ideas">
            {IDEAS.map((q) => <button key={q} type="button" className="idea" disabled={used || nothing} onClick={() => (setQuestion(q), send(q))}>{q}</button>)}
          </div>
        )}
        {running && (
          <div className="answer">
            <h3>{asked}</h3>
            <ul className="progress" aria-live="polite">
              {(steps.length ? steps : [{ id: "send", label: "Sending the totals", state: "active" as const }]).map((x) => (
                <li key={x.id} className={x.state}>{x.state === "done" ? <Check size={16} strokeWidth={2} aria-label="Done:" /> : <LoaderCircle className="spin" size={16} strokeWidth={2} aria-hidden="true" />}{x.label}</li>
              ))}
            </ul>
          </div>
        )}
        {result && status === "done" && (
          <div className="answer">
            <h3 ref={heading} tabIndex={-1}>{asked}</h3>
            {result.kind === "cannot" && <p>{result.text}</p>}
            {result.kind === "figures" && <p><strong>We could not check the written answer, so it is not shown.</strong> These are the figures that belong to your question.</p>}
            {result.kind === "answer" && <p>{result.sentences.map((x, i) => <span key={i}>{x.map((p, k) => (p.kind === "figure" ? <strong key={k}>{p.text}</strong> : <span key={k}>{p.text}</span>))} </span>)}</p>}
            {result.kind !== "cannot" && <ul className="figures" aria-label="Figures from your results">{result.figures.map((f, i) => <li key={i}><strong>{f.figure}</strong><span>{f.about}</span></li>)}</ul>}
            {result.kind === "answer" && (
              <p className="soft small">
                Every figure was checked against your results, with the channel and method named beside it. An AI service wrote the words around them, and they can be wrong.{" "}
                <button type="button" className="link" onClick={() => navigator.clipboard.writeText(`${asked}\n${text}`).then(() => onSaid("Answer copied."), () => onSaid("Your browser did not allow copying."))}><Copy size={14} strokeWidth={1.75} aria-hidden="true" />Copy</button>
              </p>
            )}
          </div>
        )}
      </div>
      {!off && (
        <>
          <form onSubmit={(e) => (e.preventDefault(), send())}>
            <label htmlFor="question" className="sr">Your question</label>
            <input
              id="question" ref={input} value={question} maxLength={MAX_QUESTION} autoComplete="off" placeholder={nothing ? "No channels to ask about" : "Ask about a channel or a method"} disabled={nothing}
              onChange={(e) => (setQuestion(e.target.value), setEmpty(false))} aria-invalid={wrong ? true : undefined} aria-describedby="ask-problem sent"
            />
            {/* The keys keep one from turning into the other during a click, which would send the question again. */}
            {running ? <button key="stop" type="button" className="send" onClick={stop} aria-label="Stop"><Square size={14} fill="currentColor" /></button> : <button key="ask" type="submit" className="send" disabled={used || nothing} aria-label="Ask"><ArrowUp size={18} strokeWidth={2} /></button>}
          </form>
          <p id="ask-problem" className="error" role="alert">{wrong}</p>
          <p id="sent" className="soft small">
            Your question and the totals{only ? ` for ${plural(s.sales, "sale")} of ${count(view.allSales)}` : ""} go to an AI service, but no rows, people or sale numbers. We do not store them. Do not enter personal or confidential data.{" "}
            <button type="button" className="link" onClick={() => setPeek(true)}>See what is sent</button> <Link href="/privacy">Privacy</Link>
          </p>
        </>
      )}
      <Sheet kind="modal" open={peek} onClose={() => setPeek(false)} title="What is sent" about={`Exactly this goes out when you press Ask. Amounts are in cents.${s.channels.length > MAX_CHANNELS ? ` Only the ${MAX_CHANNELS} largest channels are sent.` : ""}`}>
        <pre tabIndex={0} aria-label="Data that is sent">{JSON.stringify({ question: question.trim(), result: data }, null, 1)}</pre>
      </Sheet>
    </section>
  );
}
