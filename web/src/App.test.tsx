import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

const PUBLIC = resolve(import.meta.dirname, "../public");
const chart = () => screen.getByRole("region", { name: "Credit by channel" });
const cells = (channel: string) =>
  within(within(chart()).getByRole("row", { name: new RegExp(`^${channel}`) }))
    .getAllByRole("cell")
    .slice(-2)
    .map((c) => c.textContent);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (path: string) => new Response(readFileSync(resolve(PUBLIC, path)))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openExample() {
  render(<App />);
  await screen.findByRole("option", { name: "Fair test" });
  await userEvent.selectOptions(screen.getByLabelText("Data"), "example");
  return screen.findByLabelText<HTMLTextAreaElement>("Journey CSV");
}

test("sample shows credit, the known truth and the error", async () => {
  render(<App />);
  await waitFor(() => expect(cells("paid search")).toEqual(["15.1%", "€77,263.20"]));
  expect(chart().textContent).toMatch(/20\.3 of every 100 credited euros are on the wrong channel/);
  await userEvent.click(screen.getByRole("radio", { name: "First touch" }));
  expect(cells("paid search")).toEqual(["1.5%", "€7,492.87"]);
});

test("editing the example recalculates, and there is no error figure without a known truth", async () => {
  const box = await openExample();
  await userEvent.click(screen.getByRole("radio", { name: "First touch" }));
  expect(cells("webinar")).toEqual(["74.5%", "€6,000.00"]);
  expect(cells("\\(no touch found\\)")).toEqual(["3.7%", "€300.00"]);
  expect(chart().textContent).not.toMatch(/wrong channel/);
  fireEvent.change(box, { target: { value: box.value.replace("4800.00", "8800.00") } });
  await waitFor(() => expect(cells("webinar")[1]).toBe("€10,000.00"));
});

test("a broken row is explained and no result is shown", async () => {
  const box = await openExample();
  fireEvent.change(box, { target: { value: box.value.replace("4800.00", "4.800") } });
  expect((await screen.findByRole("alert")).textContent).toMatch(/Line 8: cannot read the amount "4\.800"/);
  expect(screen.queryByRole("region", { name: "Credit by channel" })).toBeNull();
});

test("own file: missing time zones can be fixed with one click", async () => {
  render(<App />);
  const csv = "contact_id,timestamp,event,channel,deal_id,amount\nc,2026-01-01 10:00,touch,tv,,\nc,2026-01-02 10:00,won,,D,10\n";
  await userEvent.upload(screen.getByLabelText("CSV file"), new File([csv], "mine.csv", { type: "text/csv" }));
  await userEvent.click(await screen.findByRole("button", { name: /as UTC/ }));
  await waitFor(() => expect(cells("tv")).toEqual(["100.0%", "€10.00"]));
  expect(screen.getByRole("option", { name: "mine.csv" })).toBeTruthy();
});

test("a file that is not text is refused", async () => {
  render(<App />);
  await userEvent.upload(screen.getByLabelText("CSV file"), new File([new Uint8Array([0xff, 0xfe, 0])], "x.csv", { type: "text/csv" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/not a UTF-8 text file/);
});

test("Markov explains why it has no single-sale view", async () => {
  await openExample();
  await userEvent.click(screen.getByRole("radio", { name: "Markov removal" }));
  expect(screen.getByText(/has no result for a single sale/)).toBeTruthy();
});

test("the scenario without any effect says that no model can see it", async () => {
  render(<App />);
  await screen.findByRole("option", { name: "Marketing does nothing" });
  await userEvent.selectOptions(screen.getByLabelText("Data"), "no_effect");
  expect(await screen.findByText(/no channel caused any sale/)).toBeTruthy();
});

test("a sample that cannot be loaded gives a message", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toMatch(/could not be loaded/);
});
