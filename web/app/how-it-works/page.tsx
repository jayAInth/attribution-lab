import type { Metadata } from "next";
import Link from "next/link";
import { About } from "@/components/about";
import agent from "@/data/agent_eval_summary.json";
import study from "@/data/model_error.json";
import info from "@/data/model_info.json";
import { METHODS } from "@/lib/methods";
import { REPO } from "@/lib/site";

export const metadata: Metadata = { title: "How it works", description: "The nine counting methods, a test against a known truth, how answers are checked, and what this tool cannot tell you." };

type Row = { mean_error: number; ci95: number[] };
const situations = Object.values(study.scenarios).filter((s) => Object.keys(s.models).length);
const nothing = study.scenarios.no_effect;
const rows = [...info.map((m) => ({ id: m.id, name: METHODS[m.id]!.name })), { id: "equal_split", name: "No method: every channel gets the same" }];

export default function Page() {
  const a = agent.summary;
  return (
    <div className="page">
      <h1>How it works</h1>
      <p className="lede">Every sale has contacts before it: a click, a visit, an email. A method decides how the sale is shared between them. This page explains the methods and how far to trust them.</p>

      <section>
        <h2>The nine methods</h2>
        <div className="scroll" tabIndex={0} role="region" aria-label="The nine methods">
          <table className="data-table">
            <thead><tr><th scope="col">Name here</th><th scope="col">Usual name</th><th scope="col">Exact rule</th></tr></thead>
            <tbody>{info.map((m) => <tr key={m.id}><th scope="row">{METHODS[m.id]!.name}</th><td>{m.label}</td><td>{m.rule}</td></tr>)}</tbody>
          </table>
        </div>
        <p>The dashboard starts with “Equal shares” because it is the easiest to explain and needs no assumption about which moment matters. It is not the most accurate one. A method that your file cannot support, for example because dates are missing, is left out and named.</p>
        <p>Credit is split in whole cents, so the parts always add up to the revenue. Revenue without any known contact stays on its own line.</p>
      </section>

      <section>
        <h2>How certain is the picture?</h2>
        <p>The first line under “Can I trust this?” follows simple rules. “Too few sales” means fewer than 30 sales with a known contact. “The leader is steady” means the same channel comes first with every method. Otherwise “The leader depends on the method”. The limit of 30 is our judgement, not a statistical test.</p>
      </section>

      <section>
        <h2>Which method comes closest to the truth?</h2>
        <p>
          On real data nobody knows. So we made up {study.data_sets_per_scenario} data sets for each of three situations, {study.contacts_per_data_set.toLocaleString("en-GB")} people each, where the true effect is known. The numbers are the average part of the credit on the wrong channel, with the 95% interval. Lower is better.
        </p>
        <div className="scroll" tabIndex={0} role="region" aria-label="Average error by method and situation">
          <table className="data-table">
            <thead><tr><th scope="col">Method</th>{situations.map((s) => <th scope="col" key={s.title} className="num">{s.title}</th>)}</tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <th scope="row">{m.name}</th>
                  {situations.map((s) => {
                    const models = s.models as Record<string, Row>;
                    const r = models[m.id]!;
                    const best = r.mean_error === Math.min(...Object.values(models).map((v) => v.mean_error));
                    return <td key={s.title} className={best ? "num best" : "num"}>{r.mean_error.toFixed(1)}%{best && " best"} <small>({r.ci95[0]!.toFixed(1)} to {r.ci95[1]!.toFixed(1)})</small></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          No method wins everywhere, and the winner follows from how a situation was built. In a fourth situation channels cause {nothing.revenue_caused_by_marketing_percent.toFixed(0)}% of revenue, and the methods still credit them with {nothing.revenue_credited_to_marketing_percent.toFixed(0)}%. <Link href="/examples">Open these situations</Link>.
        </p>
      </section>

      <section>
        <h2>What the dashboard shows</h2>
        <p>A sale belongs to the day it was closed, and refunds are taken off that sale. A dashed part of the line means that the data covers only a part of that week or month. “Days to a sale” is the median from the first contact that counts to the sale.</p>
        <p>A channel filter keeps the sales that had at least one contact with that channel. A path filter keeps the sales with exactly those steps, where several contacts in a row with one channel are one step. Every method is then calculated again on the sales that are left. “What if it were gone” also looks at people who did not buy, so the same filter is applied to them, with the date of their last contact.</p>
        <p>The coloured bar behind a channel is its share with the chosen method. The thin line under it runs from the lowest to the highest share over all methods.</p>
      </section>

      <section>
        <h2>What happens to your file</h2>
        <p>The browser reads and calculates everything, in the background so that the page stays usable. Files can have up to 200,000 rows and 60 MB. Commas, semicolons and tabs work, as do German dates and amounts, and UTF-8, UTF-16 and older Windows text. All amounts have to be in one currency.</p>
        <p>A date without a time counts from the start of the day for a contact and to the end of the day for a sale, so a click on the day of the sale still counts. If the channels have no dates, only their order is used and the methods that need dates are left out.</p>
      </section>

      <section>
        <h2>How answers are checked</h2>
        <p>When you ask a question, the server gets the question and the totals you see on the page, after your filters. A language model first picks which figures it needs. Plain code reads them from your totals. The model then writes sentences with placeholders instead of numbers, and code fills them in.</p>
        <p>Before you see an answer, code checks that it has no other number in it, that every figure stands next to the channel and the method it belongs to, and that it does not say a channel caused sales. A refused draft gets one more try. If that fails too, you see the figures without sentences. The check does not cover words such as “most” or “widest”.</p>
        <p>
          An earlier version of the question feature, in the Python command line tool, was tested on {agent.date}: {a.questions} questions with {agent.model}, {a.correct} correct, {a.wrong} wrong, {a.no_answer} without an answer. This website works differently, so that result does not describe it.
        </p>
      </section>

      <section>
        <h2>What this cannot tell you</h2>
        <p>Shared credit describes sales that happened. It does not show what would have happened without a channel. Only a test shows that: pause a channel for some regions or people and compare. It also knows nothing about costs, or about contacts that your export does not contain.</p>
        <p>The code, a Python library with the same methods, and the reasons behind the main decisions are in the <a href={REPO}>source code</a>.</p>
      </section>
      <About />
    </div>
  );
}
