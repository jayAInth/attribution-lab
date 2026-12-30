/** Finds out which column is which, and turns rows from many kinds of exports into one data set. */
import { Collector } from "./collector";
import { strip, type Row } from "./csv";
import { RowError, type Problem } from "./problems";
import type { Dataset } from "./types";
import {
  guessDates, guessNumbers, looksLikeDate, looksLikeNumber, readAmount, readMoment, splitMoney,
  type DateOrder, type NumberStyle,
} from "./values";

export type EventKind = "touch" | "lead" | "opportunity" | "won" | "refund" | "ignore";
export type Field =
  | "contact" | "time" | "event" | "channel" | "deal" | "amount" | "currency" | "source" | "medium" | "campaign"
  | "closed" | "lead" | "opportunity" | "status" | "list";
export type TouchColumn = { channel: number; date: number | null };
export type Mapping = {
  layout: "events" | "deals";
  columns: Partial<Record<Field, number>>;
  /** Every value of the event or status column, in lower case. Missing values have to be answered first. */
  meanings: Record<string, EventKind>;
  touchMode: "list" | "columns";
  separator: string;
  touchColumns: TouchColumn[];
  numbers: NumberStyle | "auto";
  dates: DateOrder | "auto";
  zone: string;
  /** Rows with a sale that also name a channel: count that channel as the last touch. */
  touchOnSale: boolean;
};
export type Column = { name: string; samples: string[]; values: string[] | null };
export type Table = { header: string[]; rows: Row[] };

export const FIELD_LABELS: Record<Field, string> = {
  contact: "Person",
  time: "Date or time",
  event: "What happened",
  channel: "Channel",
  deal: "Sale or order number",
  amount: "Amount",
  currency: "Currency",
  source: "UTM source",
  medium: "UTM medium",
  campaign: "Campaign",
  closed: "Date of the sale",
  lead: "Date they became a lead",
  opportunity: "Date the deal was opened",
  status: "Won or lost",
  list: "Channels in order",
};
export const FIELDS = {
  events: ["contact", "time", "event", "channel", "amount", "deal", "currency", "source", "medium", "campaign"],
  deals: ["deal", "amount", "closed", "status", "currency", "lead", "opportunity"],
} satisfies Record<string, Field[]>;

const SAME: Record<Field, string> = {
  contact: "contact id|contact|user id|user|customer id|customer|visitor id|client id|cookie|cookie id|person|person id|lead id|profile id|email|e mail|email address|kontakt|kontakt id|kunde|kunden id|kundennummer|kunden nr|nutzer|nutzer id|besucher|user pseudo id|associated contact id",
  time: "timestamp|date|time|datetime|date time|event date|event time|event timestamp|created at|occurred at|activity date|touch date|interaction date|visit date|datum|zeit|zeitpunkt|zeitstempel|datum uhrzeit",
  event: "event|event type|event name|type|action|interaction|interaction type|activity|activity type|stage|lifecycle stage|ereignis|ereignistyp|typ|aktion|aktivitat|conversion|converted|is conversion",
  channel: "channel|marketing channel|channel group|channel grouping|default channel group|default channel grouping|traffic source|lead source|original source|source channel|kanal|marketingkanal|herkunft|quelle kanal",
  deal: "deal id|deal|deal name|order id|order|order number|order no|transaction id|opportunity id|opportunity name|record id|auftrag|auftragsnummer|auftrags nr|bestellnummer|bestell nr|bestellung|vorgang|geschaft|deal nr",
  amount: "amount|value|revenue|conversion value|deal amount|deal value|order value|total|total value|total revenue|price|sales|amount in company currency|betrag|umsatz|wert|summe|auftragswert|bestellwert|volumen|erlos|abschlusswert",
  currency: "currency|currency code|deal currency|wahrung|waehrung",
  source: "utm source|source|quelle",
  medium: "utm medium|medium",
  campaign: "utm campaign|campaign|campaign name|kampagne|kampagnenname",
  closed: "close date|closed date|closed at|closed|won date|order date|purchase date|conversion date|date|date closed|abschlussdatum|bestelldatum|kaufdatum|datum|verkaufsdatum|geschlossen am",
  lead: "lead date|became a lead date|date became lead|lead created|lead datum",
  opportunity: "opportunity date|deal created|create date|deal create date|opportunity created|created date|created at|angebotsdatum|erstellt am",
  status: "stage|deal stage|status|outcome|result|phase|is closed won|won|deal status|ergebnis",
  list: "touchpoints|touches|touch points|path|channel path|conversion path|customer journey|journey|channels|marketing channels|default channel group path|default channel group|kontaktpunkte|kontakte|pfad|kanale|kanalpfad|customer path",
};
const NAMES = Object.fromEntries(Object.entries(SAME).map(([f, s]) => [f, s.split("|")])) as Record<Field, string[]>;

const WORDS: Record<EventKind, string> = {
  touch: "touch|touchpoint|click|visit|session|view|page view|pageview|page visit|impression|interaction|engagement|email open|open|email click|ad click|marketing touch|kontakt|klick|besuch|sitzung|aufruf|0|false|no|nein",
  lead: "lead|sign up|signup|mql|form submit|form submission|generate lead|registration|anfrage|registrierung|became a lead",
  opportunity: "opportunity|sql|deal created|opportunity created|proposal|quote|angebot|angebot gesendet|chance",
  won: "won|closed won|closedwon|deal won|conversion|purchase|order|sale|sold|customer|paid|completed|kauf|gewonnen|abgeschlossen und gewonnen|abschluss|bestellung|verkauf|verkauft|1|true|yes|ja",
  refund: "refund|refunded|return|chargeback|storno|erstattung|ruckerstattung|gutschrift|retoure",
  ignore: "lost|closed lost|closedlost|deal lost|open|verloren|abgeschlossen und verloren|unsubscribe",
};
const MEANING = new Map(
  (Object.entries(WORDS) as [EventKind, string][]).flatMap(([k, s]) => s.split("|").map((w): [string, EventKind] => [w, k])),
);

const simple = (s: string) =>
  s.toLowerCase().replaceAll("ß", "ss").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
const meaningOf = (value: string, deals: boolean): EventKind | undefined => {
  const word = simple(value);
  // In a list of deals an open deal is not a sale yet. In a list of events "open" is an opened email.
  if (deals && ["open", "0", "false", "no", "nein", "opportunity", "angebot", "proposal", "quote"].includes(word)) return "ignore";
  if (!deals && word === "open") return "touch";
  return MEANING.get(word);
};

const DISTINCT = 40;
export function describe(table: Table): Column[] {
  return table.header.map((name, i) => {
    const samples: string[] = [];
    const values = new Set<string>();
    for (const { cells } of table.rows) {
      const v = cells[i];
      if (!v) continue;
      if (samples.length < 3 && !samples.includes(v)) samples.push(v.slice(0, 60));
      if (values.size <= DISTINCT) values.add(v.toLowerCase());
    }
    return { name: name || `Column ${i + 1}`, samples, values: values.size > DISTINCT ? null : [...values] };
  });
}

const SEPARATORS = [" > ", ">", "→", "»", "|", ";", ",", " / ", "/"];
const touchName = /^(?:(first|original|initial|erster?)|(last|latest|letzter?)|)\s*(?:touch(?: ?point)?|interaction|channel|source|traffic source|marketing channel|kontakt|kanal|step)s?\s*(\d*)\s*(date|time|datum|zeit|timestamp)?$/;

function findTouchColumns(header: string[]): TouchColumn[] {
  const found = new Map<number, { channel?: number; date?: number }>();
  header.forEach((name, i) => {
    const m = touchName.exec(simple(name));
    if (!m) return;
    const place = m[1] ? 0 : m[2] ? 1e6 : m[3] ? Number(m[3]) : -1;
    if (place < 0) return;
    const slot = found.get(place) ?? {};
    if (m[4]) slot.date ??= i;
    else slot.channel ??= i;
    found.set(place, slot);
  });
  return [...found]
    .sort(([a], [b]) => a - b)
    .flatMap(([, s]) => (s.channel === undefined ? [] : [{ channel: s.channel, date: s.date ?? null }]));
}

export function guess(table: Table, columns: Column[], zone: string): Mapping {
  const heads = table.header.map(simple);
  const taken = new Set<number>();
  const pick = (field: Field, fits: (c: Column) => boolean = () => true): number | undefined => {
    for (const exact of [true, false])
      for (const name of NAMES[field]) {
        if (!exact && name.length < 5) continue;
        const i = heads.findIndex((h, n) => !taken.has(n) && (exact ? h === name : ` ${h} `.includes(` ${name} `)) && fits(columns[n]!));
        if (i >= 0) {
          taken.add(i);
          return i;
        }
      }
    return undefined;
  };
  const filled = (c: Column) => c.samples.length > 0;
  // Half is enough: a few bad cells must not hide the right column. They are reported row by row later.
  const mostly = (test: (v: string) => boolean) => (c: Column) => !filled(c) || c.samples.filter(test).length * 2 >= c.samples.length;
  const dates = mostly(looksLikeDate);
  const amounts = mostly(looksLikeNumber);

  const touchColumns = findTouchColumns(table.header);
  const known = (deals: boolean) => (c: Column) => Boolean(c.values?.some((v) => meaningOf(v, deals)));
  const separatorIn = (i: number) => {
    const column = columns[i]!;
    return SEPARATORS.find((s) => column.samples.some((v) => v.includes(s) && !looksLikeDate(v) && !looksLikeNumber(v)));
  };
  const listed = heads.findIndex((h, i) => NAMES.list.includes(h) && separatorIn(i) !== undefined);
  const dealRows = touchColumns.length > 1 || listed >= 0;
  // A clear list of events always wins: person, time and event are all there.
  const eventRows = heads.some((h) => NAMES.event.includes(h)) && heads.some((h) => NAMES.contact.includes(h)) && touchColumns.length < 2;
  const layout = dealRows && !eventRows ? "deals" : "events";
  const found: Mapping["columns"] = {};
  const set = (field: Field, i: number | undefined) => i !== undefined && (found[field] = i);
  let separator = " > ";

  if (layout === "events") {
    set("contact", pick("contact"));
    set("time", pick("time", dates));
    set("amount", pick("amount", amounts));
    set("event", pick("event", known(false)));
    set("deal", pick("deal"));
    set("channel", pick("channel"));
    set("source", pick("source"));
    set("medium", pick("medium"));
    set("campaign", pick("campaign"));
    set("currency", pick("currency"));
    // Only a "source" column and no channel: the source is the best channel there is.
    if (found.channel === undefined && found.source !== undefined && found.medium === undefined) {
      found.channel = found.source;
      delete found.source;
    }
  } else {
    for (const t of touchColumns) {
      taken.add(t.channel);
      if (t.date !== null) taken.add(t.date);
    }
    if (listed >= 0) {
      taken.add(listed);
      set("list", listed);
      separator = separatorIn(listed)!;
    }
    set("deal", pick("deal"));
    set("amount", pick("amount", amounts));
    set("closed", pick("closed", dates));
    set("status", pick("status", known(true)));
    set("currency", pick("currency"));
    set("lead", pick("lead", dates));
    set("opportunity", pick("opportunity", dates));
  }
  const mapping: Mapping = {
    layout,
    columns: found,
    meanings: {},
    touchMode: listed >= 0 ? "list" : "columns",
    separator,
    touchColumns,
    numbers: "auto",
    dates: "auto",
    zone,
    touchOnSale: false,
  };
  mapping.meanings = guessMeanings(mapping, columns);
  mapping.touchOnSale = saleNamesChannel(table, mapping);
  return mapping;
}

export const meaningColumn = (m: Mapping): number | undefined => (m.layout === "events" ? m.columns.event : m.columns.status);

export function guessMeanings(m: Mapping, columns: Column[]): Mapping["meanings"] {
  const i = meaningColumn(m);
  const values = i === undefined ? [] : (columns[i]?.values ?? []);
  return Object.fromEntries(values.flatMap((v) => {
    const k = meaningOf(v, m.layout === "deals");
    return k ? [[v, k]] : [];
  }));
}

function saleNamesChannel(table: Table, m: Mapping): boolean {
  const { event, amount, channel } = m.columns;
  if (m.layout !== "events" || channel === undefined) return false;
  let sales = 0;
  let named = 0;
  for (const { cells } of table.rows) {
    const won = event === undefined ? amount !== undefined && hasAmount(cells[amount] ?? "") : m.meanings[(cells[event] ?? "").toLowerCase()] === "won";
    if (!won) continue;
    sales++;
    if (cells[channel]) named++;
  }
  return sales > 0 && named * 2 > sales;
}
const hasAmount = (v: string) => v !== "" && !/^[0.,\s€$£-]*$/.test(v);

export type Formats = { numbers: NumberStyle; numbersSure: boolean; dates: DateOrder; datesSure: boolean };

/** Reads every value of the date and amount columns, because one 13th of a month can settle the question. */
export function formats(table: Table, m: Mapping, delimiter: string, monthFirst: boolean): Formats {
  const column = (i: number | null | undefined) => (i == null ? [] : table.rows.map((r) => r.cells[i] ?? "").filter(Boolean));
  const c = m.columns;
  const timeColumns = m.layout === "events" ? [c.time] : [c.closed, c.lead, c.opportunity, ...(m.touchMode === "columns" ? m.touchColumns.map((t) => t.date) : [])];
  const times = guessDates(timeColumns.flatMap(column), monthFirst ? "mdy" : "dmy");
  const amounts = guessNumbers(column(c.amount), delimiter === ";" ? "comma" : "dot");
  return {
    numbers: m.numbers === "auto" ? amounts.value : m.numbers,
    numbersSure: m.numbers !== "auto" || amounts.sure,
    dates: m.dates === "auto" ? times.value : m.dates,
    datesSure: m.dates !== "auto" || times.sure,
  };
}

/** What is still missing before the file can be used. Empty means ready. */
export type Gap = { field: string; text: string };
export function gaps(m: Mapping, columns: Column[]): Gap[] {
  const out: Gap[] = [];
  const need = (field: Field, text: string) => m.columns[field] === undefined && out.push({ field, text });
  if (m.layout === "events") {
    need("contact", "Choose the column that tells people apart, such as a contact or user number.");
    need("time", "Choose the column with the date or time.");
    if (m.columns.channel === undefined && m.columns.source === undefined)
      out.push({ field: "channel", text: "Choose the column with the channel, or a UTM source." });
    if (m.columns.event === undefined && m.columns.amount === undefined)
      out.push({ field: "event", text: "Choose the column that says what happened, or an amount. Without one we cannot see which rows are sales." });
  } else {
    if (m.touchMode === "list") need("list", "Choose the column that lists the channels.");
    else if (!m.touchColumns.length) out.push({ field: "touches", text: "Choose at least one column with a channel." });
    if (m.touchMode === "columns" && m.touchColumns.some((t) => t.date !== null)) {
      need("closed", "The channels have dates, so the date of the sale is needed too.");
      if (m.touchColumns.some((t) => t.date === null)) out.push({ field: "touches", text: "Give every channel column a date, or none of them." });
    }
  }
  const i = meaningColumn(m);
  if (i !== undefined) {
    const values = columns[i]?.values;
    if (!values) out.push({ field: m.layout === "events" ? "event" : "status", text: "This column has more than 40 different values, so it is probably not the right one." });
    else {
      const open = values.filter((v) => !m.meanings[v]);
      if (open.length) out.push({ field: "meanings", text: `Say what ${open.slice(0, 3).map((v) => `“${v}”`).join(", ")}${open.length > 3 ? ` and ${open.length - 3} more values` : ""} ${open.length === 1 ? "means" : "mean"}.` });
      else if (!Object.values(m.meanings).includes("won")) out.push({ field: "meanings", text: "Mark the value that means a sale." });
    }
  }
  return out;
}

export type Imported = { ds: Dataset; names: Map<string, string>; dated: boolean; hasMoney: boolean; problems: Problem[]; rows: number };
type Options = { formats: Formats; skip?: boolean; onRows?: (n: number) => void };

const REPEAT = /\s*[×x]\s*(\d{1,3})$/;
export function splitList(text: string, separator: string): string[] {
  return text.split(separator.trim() || separator).flatMap((part) => {
    // Some tools write "Email × 2" for two visits in a row.
    const name = strip(part);
    const m = REPEAT.exec(name);
    return m ? Array<string>(Number(m[1])).fill(name.slice(0, m.index)) : name ? [name] : [];
  });
}

/** Turns the rows into one data set. Bad rows are listed. With `skip` they are left out and counted. */
export function importTable(table: Table, m: Mapping, o: Options): Imported {
  const all = new Collector();
  const problems: Problem[] = [];
  const { numbers, dates } = o.formats;
  const c = m.columns;
  const hasMoney = c.amount !== undefined;
  const dated = m.layout === "events" || (m.touchMode === "columns" && m.touchColumns.length > 0 && m.touchColumns.every((t) => t.date !== null));
  const amount = (raw: string): number => {
    if (!hasMoney) return 100;
    if (!raw) throw new RowError("missing_amount", "a sale has no amount");
    return readAmount(raw, numbers);
  };
  const unit = (cells: string[]) =>
    ((c.currency === undefined ? "" : cells[c.currency]) || (c.amount === undefined ? "" : splitMoney(cells[c.amount] ?? "").currency) || "EUR").toUpperCase();
  const moment = (raw: string, end = false) => {
    if (!raw) throw new RowError("bad_timestamp", "the date is empty");
    return readMoment(raw, dates, m.zone, end).at;
  };

  const eventRow = (line: number, cells: string[]) => {
    const get = (f: Field) => (c[f] === undefined ? "" : (cells[c[f]] ?? ""));
    const said = get("event").toLowerCase();
    if (c.event !== undefined && !said) throw new RowError("bad_event", "the event is empty");
    const kind: EventKind = c.event === undefined ? (hasAmount(get("amount")) ? "won" : "touch") : (m.meanings[said] ?? "ignore");
    if (kind === "ignore") return all.note("rows_ignored");
    const contact = get("contact");
    if (!contact) throw new RowError("missing_contact", "the person is empty");
    // A date without a time: touches count from the start of the day, sales to its end.
    const at = moment(get("time"), kind !== "touch");
    const raw = { channel: get("channel"), source: get("source"), medium: get("medium"), campaign: get("campaign") };
    if (kind === "touch") {
      if (!raw.channel && !raw.source && !raw.medium) all.note("channel_empty");
      return all.touch(contact, at, raw);
    }
    if (kind === "lead") return all.lead(contact, at);
    const id = get("deal");
    if (kind === "opportunity") {
      if (c.deal === undefined) return all.note("rows_ignored");
      return all.opportunity(contact, at, all.dealId(id, "deal"));
    }
    if (kind === "refund" && !id) throw new RowError("refund_without_id", "a refund needs the number of its sale");
    let cents = amount(get("amount"));
    if (kind === "refund") cents = Math.abs(cents);
    else if (cents < 0) throw new RowError("negative_amount", `the amount "${get("amount")}" is negative`);
    if (kind === "won" && m.touchOnSale && (raw.channel || raw.source || raw.medium)) {
      all.touch(contact, readMoment(get("time"), dates, m.zone, false).at, raw);
      all.note("touch_on_sale");
    }
    all.money(kind, { line, id: id || `row ${line}`, contact, at: kind === "refund" ? at + 86_400_000 : at, cents }, unit(cells));
  };

  const dealRow = (line: number, cells: string[]) => {
    const get = (f: Field) => (c[f] === undefined ? "" : (cells[c[f]] ?? ""));
    const said = get("status").toLowerCase();
    const won = c.status === undefined || m.meanings[said] === "won";
    // Every row is its own journey, so it gets its own key instead of a person.
    const contact = `row ${line}`;
    let touches: { channel: string; at: number }[];
    let closed = won && c.closed !== undefined && get("closed") ? moment(get("closed"), true) : 0;
    if (won && dated && !closed) throw new RowError("bad_timestamp", "the date of the sale is empty");
    if (dated)
      touches = m.touchColumns.flatMap((t) => {
        const channel = cells[t.channel] ?? "";
        const date = cells[t.date!] ?? "";
        if (!channel && !date) return [];
        if (!channel) throw new RowError("touch_without_channel", `the touch on ${date} has no channel`);
        if (!date) throw new RowError("touch_without_date", `the touch "${channel}" has no date`);
        return [{ channel, at: moment(date) }];
      });
    else {
      const names = m.touchMode === "list" ? splitList(get("list"), m.separator) : m.touchColumns.map((t) => cells[t.channel] ?? "").filter(Boolean);
      closed ||= 86_400_000 * 10_000;
      // Only the order is known. The times below keep it and are never shown.
      touches = names.map((channel, i) => ({ channel, at: closed - (names.length - i) * 1000 }));
    }
    if (won) {
      const cents = amount(get("amount"));
      if (cents < 0) throw new RowError("negative_amount", `the amount "${get("amount")}" is negative`);
      const id = get("deal") || `row ${line}`;
      all.money("won", { line, id, contact, at: closed, cents }, unit(cells));
      if (dated && get("lead")) all.lead(contact, moment(get("lead"), true));
      if (dated && get("opportunity")) all.opportunity(contact, moment(get("opportunity"), true), id);
    } else all.note("deals_not_won");
    for (const t of touches) all.touch(contact, t.at, { channel: t.channel, source: "", medium: "", campaign: "" });
  };

  const width = table.header.length;
  table.rows.forEach(({ line, cells }, n) => {
    if (o.onRows && n % 10_000 === 0) o.onRows(n);
    try {
      if (cells.length > width && cells.slice(width).some(Boolean))
        throw new RowError("column_count", `has ${cells.length} values, but the first row names ${width}`);
      if (m.layout === "events") eventRow(line, cells);
      else dealRow(line, cells);
    } catch (error) {
      if (!(error instanceof RowError)) throw error;
      problems.push({ line, code: error.code, message: error.message });
    }
  });
  const ds = all.finish(problems);
  if (o.skip && problems.length) all.note("rows_skipped", new Set(problems.map((p) => p.line)).size);
  return { ds, names: all.names(), dated, hasMoney, problems, rows: table.rows.length };
}

export type PreviewRow = { line: number; who: string; when: string; what: string; channels: string; amount: string; problem?: string };

/** The first rows as we understand them, so a wrong match is visible before anything is calculated. */
export function preview(table: Table, m: Mapping, f: Formats): PreviewRow[] {
  const c = m.columns;
  const get = (cells: string[], field: Field) => (c[field] === undefined ? "" : (cells[c[field]] ?? ""));
  const day = (raw: string): string => {
    if (!raw) return "";
    const { at, dateOnly } = readMoment(raw, f.dates, m.zone);
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric", month: "short", year: "numeric", timeZone: m.zone, ...(dateOnly ? {} : { hour: "2-digit", minute: "2-digit" }),
    }).format(at);
  };
  const money = (raw: string): string =>
    raw && c.amount !== undefined ? new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2 }).format(readAmount(raw, f.numbers) / 100) : "";
  // One row of every kind says more than five touches in a row.
  const chosen: Row[] = table.rows.slice(0, 3);
  const i = meaningColumn(m);
  if (i !== undefined) {
    const seen = new Set(chosen.map((r) => m.meanings[(r.cells[i] ?? "").toLowerCase()]));
    for (const r of table.rows) {
      const kind = m.meanings[(r.cells[i] ?? "").toLowerCase()];
      if (kind && kind !== "ignore" && !seen.has(kind)) {
        seen.add(kind);
        chosen.push(r);
      }
      if (seen.size > 5) break;
    }
  } else if (c.amount !== undefined && !chosen.some((r) => hasAmount(r.cells[c.amount!] ?? ""))) {
    const sale = table.rows.find((r) => hasAmount(r.cells[c.amount!] ?? ""));
    if (sale) chosen.push(sale);
  }
  return chosen.map(({ line, cells }) => {
    const row: PreviewRow = { line, who: "", when: "", what: "", channels: "", amount: "" };
    try {
      const said = i === undefined ? "" : (cells[i] ?? "").toLowerCase();
      if (m.layout === "events") {
        row.who = get(cells, "contact");
        const kind = i === undefined ? (hasAmount(get(cells, "amount")) ? "won" : "touch") : m.meanings[said];
        row.what = kind ? KIND_LABELS[kind] : `“${said}” is not matched yet`;
        row.channels = kind === "touch" || (kind === "won" && m.touchOnSale) ? get(cells, "channel") || [get(cells, "source"), get(cells, "medium")].filter(Boolean).join(" / ") : "";
        row.when = day(get(cells, "time"));
        row.amount = kind === "won" || kind === "refund" ? money(get(cells, "amount")) : "";
      } else {
        row.who = get(cells, "deal");
        row.what = i === undefined || m.meanings[said] === "won" ? "Sale" : m.meanings[said] ? "No sale" : `“${said}” is not matched yet`;
        row.channels = (m.touchMode === "list" ? splitList(get(cells, "list"), m.separator) : m.touchColumns.map((t) => cells[t.channel] ?? "").filter(Boolean)).join(" → ");
        row.when = day(get(cells, "closed"));
        row.amount = money(get(cells, "amount"));
      }
    } catch (error) {
      row.problem = error instanceof RowError ? error.message : "cannot be read";
    }
    return row;
  });
}

export const KIND_LABELS: Record<EventKind, string> = {
  touch: "Contact with a channel",
  lead: "Became a lead",
  opportunity: "Deal opened",
  won: "Sale",
  refund: "Refund",
  ignore: "Leave out",
};
