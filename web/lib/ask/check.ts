/**
 * Checks a draft before anyone sees it. A draft holds tags instead of figures and names:
 * [[f3]] is a figure, [[c1]] a channel, [[last_touch]] a method. So every figure exists by construction.
 * What is left to check is that each one stands next to the channel and method it belongs to.
 */
import { METHODS, methodName } from "../methods";
import type { Fact } from "./facts";

export type Part = { kind: "text" | "figure" | "name"; text: string; fact?: number };
export type Checked = { problems: string[]; sentences: Part[][]; used: number[] };
type Token =
  | { kind: "text"; text: string }
  | { kind: "fact"; n: number }
  | { kind: "channel"; n: number }
  | { kind: "method"; id: string }
  | { kind: "bad"; text: string };

const TAG = /\[\[\s*([a-z0-9_]+)\s*\]\]/gi;
const NUMBER_WORD = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|half|halves|twice|doubled?|tripled?|thirds?|quarters?|dozens?|hundreds?|thousands?|millions?)\b/i;
const CAUSE = /\b(caus(e|es|ed|ing)|drove|driv(e|es|ing)|generat(e|es|ed|ing)|led to|leads to|result(s|ed) in|responsible for|thanks to|because of)\b/i;
const NOT = /\b(not|never|no|cannot|can't|doesn't|don't|isn't)\b/i;
/** "[[f1]] for", "[[f1]] of revenue goes to": the name after the figure is the one it belongs to. */
const TO_NEXT_CHANNEL = /^(?!.*\b(and|but|while|than|versus|or)\b)[^,;:.]{0,40}\b(for|to|from)\s*$/i;
const TO_NEXT_METHOD = /^(?!.*\b(and|but|while|than|versus|or)\b)[^,;:.]{0,40}\b(with|under|using|by|in)\s*(the method\s*)?$|^\s*\(\s*(with |under )?$/i;

function read(sentence: string, facts: number, channels: string[]): Token[] {
  // A name or a method written out counts as its tag.
  const names: [string, string][] = [
    ...channels.map((c, i): [string, string] => [c, `[[c${i + 1}]]`]),
    ...Object.entries(METHODS).map(([id, m]): [string, string] => [m.name, `[[${id}]]`]),
  ].sort((a, b) => b[0].length - a[0].length) as [string, string][];
  let text = "";
  for (let i = 0; i < sentence.length; ) {
    const tag = /^\[\[[^\]]*\]\]/.exec(sentence.slice(i));
    if (tag) {
      text += tag[0];
      i += tag[0].length;
      continue;
    }
    const before = i === 0 || !/[\p{L}\p{N}]/u.test(sentence[i - 1]!);
    const hit = before && names.find(([n]) => sentence.slice(i, i + n.length).toLowerCase() === n.toLowerCase() && !/[\p{L}\p{N}]/u.test(sentence[i + n.length] ?? " "));
    text += hit ? hit[1] : sentence[i];
    i += hit ? hit[0].length : 1;
  }
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    last = m.index + m[0].length;
    const id = m[1]!.toLowerCase();
    const n = Number(id.slice(1)) - 1;
    if (/^f\d+$/.test(id) && n >= 0 && n < facts) out.push({ kind: "fact", n });
    else if (/^c\d+$/.test(id) && n >= 0 && n < channels.length) out.push({ kind: "channel", n });
    else if (METHODS[id]) out.push({ kind: "method", id });
    else out.push({ kind: "bad", text: m[0] });
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

export function checkDraft(sentences: string[], facts: Fact[], channels: string[]): Checked {
  const problems = new Set<string>();
  const used = new Set<number>();
  let carriedChannel: number | undefined;
  let carriedMethod: string | undefined;
  const shown = sentences.map((sentence) => {
    const tokens = read(sentence, facts.length, channels);
    const words = tokens.map((t) => (t.kind === "text" ? t.text : " ")).join(" ");
    if (/\d/.test(words)) problems.add("Do not write digits. Use a figure tag such as [[f1]].");
    const word = NUMBER_WORD.exec(words);
    if (word) problems.add(`Do not write the number word "${word[0]}". Use a figure tag or leave it out.`);
    if (CAUSE.test(words) && !NOT.test(words)) problems.add("Do not say or suggest that a channel caused sales.");
    if (/\[\[|\]\]/.test(words)) problems.add("A tag is not written correctly.");

    /** The nearest name before the figure, unless words tie the figure to the name after it. */
    const belongs = <T>(i: number, kind: "channel" | "method", value: (t: Token) => T, tie: RegExp, carried: T | undefined): T | undefined => {
      let between = "";
      let next: T | undefined;
      let close = true;
      for (let k = i + 1; k < tokens.length; k++) {
        const t = tokens[k]!;
        if (t.kind === kind) {
          next = value(t);
          if (close && tie.test(between)) return next;
          break;
        }
        if (t.kind === "text") between += t.text;
        else if (t.kind === "fact") close = false;
      }
      for (let k = i - 1; k >= 0; k--) if (tokens[k]!.kind === kind) return value(tokens[k]!);
      return next ?? carried;
    };
    const named = (kind: "channel" | "method", value: string | number, from = 0) =>
      tokens.findIndex((t, k) => k >= from && ((t.kind === "channel" && kind === "channel" && t.n === value) || (t.kind === "method" && kind === "method" && t.id === value)));

    tokens.forEach((t, i) => {
      if (t.kind === "bad") problems.add(`${t.text} does not exist. Use only the tags you were given.`);
      if (t.kind !== "fact") return;
      used.add(t.n);
      const f = facts[t.n]!;
      const tag = `[[f${t.n + 1}]]`;
      const channel = belongs(i, "channel", (x) => (x as { n: number }).n, TO_NEXT_CHANNEL, carriedChannel);
      const method = belongs(i, "method", (x) => (x as { id: string }).id, TO_NEXT_METHOD, carriedMethod);
      if (f.than?.channel !== undefined) {
        // "A gets 5 points less than B" is only true in this order.
        const [a, b] = [named("channel", f.channel!), named("channel", f.than.channel)];
        if (a < 0 || b < 0 || a > b) problems.add(`${tag} compares two channels. Name [[c${f.channel! + 1}]] first and [[c${f.than.channel + 1}]] after "than".`);
      } else if (f.channel !== null && channel !== f.channel) problems.add(`${tag} belongs to [[c${f.channel + 1}]]. Put it right after that channel.`);
      if (f.than?.method) {
        const [a, b] = [named("method", f.methods[0]!), named("method", f.than.method)];
        if (a < 0 || b < 0 || a > b) problems.add(`${tag} compares two methods. Name [[${f.methods[0]}]] first and [[${f.than.method}]] after "than with".`);
      } else if (f.methods.length && !f.methods.includes(method ?? "")) problems.add(`${tag} belongs to the method [[${f.methods[0]}]]. Name that method right before or right after it.`);
    });
    for (const t of tokens) {
      if (t.kind === "channel") carriedChannel = t.n;
      if (t.kind === "method") carriedMethod = t.id;
    }
    // "6,066 contacts" already ends with its unit. Drop it when the model writes it again.
    tokens.forEach((t, i) => {
      const before = tokens[i - 1];
      if (t.kind !== "text" || before?.kind !== "fact") return;
      const unit = facts[before.n]!.text.split(" ").slice(1);
      for (let k = 0; k < unit.length; k++) {
        const again = ` ${unit.slice(k).join(" ")}`;
        if (t.text.toLowerCase().startsWith(again.toLowerCase()) && !/^[\p{L}\p{N}]/u.test(t.text.slice(again.length))) {
          tokens[i] = { kind: "text", text: t.text.slice(again.length) };
          return;
        }
      }
    });
    return tokens.map((t): Part => {
      if (t.kind === "fact") return { kind: "figure", text: facts[t.n]!.text, fact: t.n };
      if (t.kind === "channel") return { kind: "name", text: channels[t.n]! };
      if (t.kind === "method") return { kind: "name", text: `“${methodName(t.id)}”` };
      return { kind: "text", text: t.text };
    });
  });
  if (!used.size) problems.add("Use at least one figure tag.");
  return { problems: [...problems], sentences: shown, used: [...used] };
}
