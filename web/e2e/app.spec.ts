import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/** Every test is a new visitor with its own daily allowance. A page error fails the test. */
const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use, info) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && !/status of (4|5)\d\d/.test(m.text()) && errors.push(m.text()));
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${info.workerIndex % 250}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
const LIVE_OFF = "http://localhost:3154";
const upload = (page: Page, name: string, text: string | Buffer) =>
  page.locator("input[type=file]").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
// Colours are only final when a window has finished fading in.
const settled = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))).then(() => {}));
const accessible = async (page: Page, not: string[] = []) => (await settled(page), expect((await new AxeBuilder({ page }).disableRules(not).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]));
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const dataMenu = (page: Page) => title(page).getByRole("button");
const tile = (page: Page, name: RegExp) => page.getByRole("region", { name: "Key figures" }).getByRole("button", { name });
const credit = (page: Page) => page.getByRole("region", { name: "Who gets the credit" });
const paths = (page: Page) => page.getByRole("region", { name: "How people came to buy" });
const chips = (page: Page) => page.getByRole("group", { name: "Filters" });
const dialog = (page: Page) => page.getByRole("dialog");
const setTheme = (page: Page, theme: string) => page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
const inBoth = async (page: Page) => {
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    await accessible(page);
  }
};
const start = async (page: Page, url = "/") => {
  await page.goto(url);
  await expect(tile(page, /^Sales/)).toBeVisible();
};
const openImport = async (page: Page) => {
  await page.getByRole("button", { name: "Open CSV" }).click();
  await expect(dialog(page)).toContainText("Your file stays in this browser.");
};
const lookback = async (page: Page, days: string) => {
  await page.getByRole("button", { name: /^Method:/ }).click();
  await page.getByLabel("Contacts count for").selectOption(days);
  await page.keyboard.press("Escape");
};
const method = async (page: Page, name: RegExp) => {
  await page.getByRole("button", { name: /^Method:/ }).click();
  await page.getByRole("radio", { name }).click();
};
const more = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "Copy and download" }).click();
  await page.getByRole("menuitem", { name }).click();
};

test("the dashboard opens with example data, and method and window change the figures", async ({ page }) => {
  await start(page);
  await expect(title(page)).toContainText("Search takes the creditExample");
  await expect(tile(page, /^Revenue/)).toHaveAttribute("aria-pressed", "true");
  await expect(tile(page, /^Top channel/)).toContainText("31.3%Paid social");
  await inBoth(page);
  await fits(page);

  await method(page, /^Last touch/);
  await expect(tile(page, /^Top channel/)).toContainText("29.8%");
  await lookback(page, "7");
  await expect(tile(page, /^Top channel/)).not.toContainText("29.8%");
  await lookback(page, "90");
  await expect(tile(page, /^Top channel/)).toContainText("29.8%");

  await tile(page, /^Top channel/).click();
  await expect(page.getByText("Paid social gets 29.8% of revenue with this method. Across all 9 methods it is between 24.0% and 32.5%.")).toBeVisible();
  await inBoth(page);
  await fits(page);
  await credit(page).getByRole("tab", { name: "Methods" }).click();
  await expect(credit(page).getByRole("radio")).toHaveCount(9);
  await credit(page).getByRole("radio", { name: /^First touch/ }).click();
  await expect(tile(page, /^Top channel/)).toContainText("32.5%");
});

test("the chart follows the tile, the keyboard and the click", async ({ page }) => {
  await start(page);
  const chart = page.getByRole("slider");
  await expect(chart).toHaveAttribute("aria-label", /^Revenue/);
  await tile(page, /^Average sale/).click();
  await expect(chart).toHaveAttribute("aria-label", /^Average sale/);
  await chart.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(chart).toHaveAttribute("aria-valuenow", "3");
  await expect(chart).toHaveAttribute("aria-valuetext", /19 Jan to 25 Jan 2026: €/);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Dates of the sales: 19 Jan to 25 Jan 2026" })).toBeVisible();
  await expect(tile(page, /^Sales/)).toContainText("of 400");
  await page.getByRole("button", { name: "Show as table" }).click();
  await expect(page.getByRole("region", { name: "Average sale over time" }).getByRole("row")).toHaveCount(8);
  await accessible(page);
  await fits(page);
  await page.getByRole("button", { name: /^Dates of the sales/ }).click();
  await accessible(page);
  await page.getByRole("button", { name: "All dates", exact: true }).click();
  await expect(tile(page, /^Sales/)).toHaveText("Sales400");
});

test("a row filters everything, and the filter can be turned round and removed", async ({ page }) => {
  await start(page);
  await credit(page).getByRole("button", { name: /^Email, / }).click();
  await expect(chips(page)).toContainText("ChannelisEmail");
  await expect(tile(page, /^Sales/)).toContainText("154of 400");
  await expect(page.getByText("The filter favours what it keeps")).toBeVisible();
  await expect(page.getByText("The leader is steady")).toHaveCount(0);
  await inBoth(page);
  await fits(page);
  await chips(page).getByRole("button", { name: "is", exact: true }).click();
  await expect(tile(page, /^Sales/)).toContainText("246of 400");
  await expect(credit(page).getByRole("button", { name: /^Email, / })).toHaveCount(0);
  await paths(page).getByRole("button", { name: /^Webinar, / }).click();
  await expect(chips(page)).toContainText("PathisWebinar");
  await expect(tile(page, /^Sales/)).toContainText("21of 400");
  await page.getByRole("button", { name: "Remove all filters" }).click();
  await expect(tile(page, /^Sales/)).toHaveText("Sales400");

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Path", exact: true }).click();
  await page.getByLabel("Find a path").fill("webinar");
  await accessible(page);
  await page.getByRole("button", { name: /^Webinar → / }).first().click();
  await expect(chips(page)).toContainText("PathisWebinar →");
});

test("drawers and full lists open, search, and close with the back button", async ({ page }) => {
  await start(page);
  await credit(page).getByRole("button", { name: "Details for Paid search" }).click();
  await expect(dialog(page).getByRole("radio")).toHaveCount(9);
  await inBoth(page);
  await page.goBack();
  await expect(dialog(page)).toHaveCount(0);

  await paths(page).getByRole("tab", { name: "Sales" }).click();
  await paths(page).getByRole("button", { name: "Open all sales" }).click();
  await expect(dialog(page)).toContainText("400 sales");
  await dialog(page).getByLabel("Search sales").fill("D-00139");
  await expect(dialog(page)).toContainText("1 sale found");
  await inBoth(page);
  await dialog(page).getByRole("button", { name: "D-00139" }).click();
  await expect(dialog(page).getByRole("listitem")).toHaveCount(9);
  await inBoth(page);
  await page.keyboard.press("Escape");
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText("Sales");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);

  await method(page, /^What if it were gone/);
  await paths(page).getByRole("button", { name: /^Sale / }).first().click();
  await expect(dialog(page)).toContainText("gives no credit for a single one");
  await page.keyboard.press("Escape");
  await credit(page).getByRole("button", { name: "Open all channels with every method" }).click();
  await expect(dialog(page).getByRole("row")).toHaveCount(8);
  await inBoth(page);
  await dialog(page).getByRole("button", { name: "Show only sales with Webinar" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(chips(page)).toContainText("Webinar");
});

test("a question gets a checked answer", async ({ page }) => {
  await start(page);
  await page.getByLabel("Your question").fill("What about last touch?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText("Choosing the figures")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(page.locator(".answer")).toContainText("Paid social gets 29.8% and Email gets 16.2% with “Last touch”.");
  await expect(page.getByRole("heading", { level: 3, name: "What about last touch?" })).toBeFocused();
  await expect(page.getByText("1 of 2 questions left today")).toBeVisible();
  await inBoth(page);
  await fits(page);
  // Other figures on the page make the answer wrong, so it goes away.
  await credit(page).getByRole("button", { name: /^Email, / }).click();
  await expect(page.locator(".answer")).toHaveCount(0);
});

test("your own file: match a word, leave out bad rows, read the warnings", async ({ page }) => {
  await start(page);
  await openImport(page);
  await accessible(page);
  await upload(page, "mein export.csv", "Kontakt;Datum;Aktion;Kanal;Betrag\na;01.02.2026;Klick;E-Mail;\na;99.02.2026;Klick;Ads;\nb;03.02.2026;Demo gebucht;Ads;\nb;05.02.2026;Kauf;;500,00\na;06.02.2026;Kauf;;9.500,00\n");
  await expect(dialog(page).getByRole("heading", { level: 2, name: "Match the columns" })).toBeVisible();
  const show = page.getByRole("button", { name: "Show the result" });
  await expect(show).toBeDisabled();
  await inBoth(page);
  await fits(page);
  await page.getByLabel("demo gebucht").selectOption("touch");
  await show.click();
  const trouble = page.getByRole("alert").filter({ hasText: "1 of 5 rows cannot be used" });
  await expect(trouble).toContainText("99.02.2026");
  await expect(trouble).toBeFocused();
  await page.getByRole("button", { name: "Leave this row out and go on" }).click();
  await expect(title(page)).toContainText("mein export.csv");
  await expect(tile(page, /^Top channel/)).toContainText("95.0%E-Mail");
  const trust = page.getByRole("region", { name: "How far to trust this" });
  await expect(trust).toContainText("1 row left out");
  await expect(trust).toContainText("Too few sales for a firm picture");
  await expect(page.getByRole("link", { name: "3 things to check" })).toBeVisible();

  // The file is still there after a look at another page and at an example.
  await page.getByRole("button", { name: "Help and about" }).click();
  await page.getByRole("menuitem", { name: "How it works" }).click();
  await expect(title(page)).toHaveText("How it works");
  await page.goBack();
  await expect(title(page)).toContainText("mein export.csv");
  await dataMenu(page).click();
  // A menu is drawn at the end of the page, outside the landmarks. That is how the menu pattern works.
  await accessible(page, ["region"]);
  await page.getByRole("menuitem", { name: /CRM report/ }).click();
  await expect(title(page)).toContainText("CRM reportExample");
  await dataMenu(page).click();
  await page.getByRole("menuitem", { name: "mein export.csv" }).click();
  await expect(title(page)).toContainText("mein export.csv");
  await expect(trust).toContainText("1 row left out");

  await dataMenu(page).click();
  await page.getByRole("menuitem", { name: "Check or change the columns" }).click();
  await expect(page.getByLabel("demo gebucht")).toHaveValue("touch");
  await page.reload();
  await expect(page.getByText("Your file is not kept")).toBeVisible();
  await expect(title(page)).toContainText("Search takes the creditExample");
});

test("the file never leaves the browser, and the page shows what a question sends", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
  await start(page);
  await openImport(page);
  await upload(page, "secret-name.csv", readFileSync("public/samples/harvest.csv"));
  await expect(title(page)).toContainText("secret-name.csv");
  await credit(page).getByRole("button", { name: /^Email, / }).click();
  await expect(tile(page, /^Sales/)).toContainText("154");
  await page.getByLabel("Your question").fill("What about last touch?");
  await page.getByRole("button", { name: "See what is sent" }).click();
  const shown = JSON.parse((await page.getByLabel("Data that is sent").textContent())!);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.locator(".answer")).toContainText("Last touch");
  const posts = sent.filter((s) => s.includes("/api/ask"));
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0]!.slice(posts[0]!.indexOf("{")))).toEqual(shown);
  // The service has to know that this is only a part of the file.
  expect(shown.result.sales).toBe(154);
  expect(shown.result.warnings[0]).toBe("Only sales with Email before them");
  expect(sent.join("\n")).not.toMatch(/synthetic-0|D-0\d{4}|secret-name/);
});

test("copy and downloads, also from a file without contact dates", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page, "/?example=deals");
  await expect(title(page)).toContainText("CRM reportExample");
  await expect(tile(page, /^Days to a sale/)).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: /^Method:/ }).click();
  await expect(page.getByLabel("Contacts count for")).toHaveCount(0);
  await expect(page.getByText("needs a date for every contact")).toBeVisible();
  await page.keyboard.press("Escape");
  await more(page, "Copy summary");
  await expect(page.getByText("Summary copied.")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Across all 6 methods");
  expect(copied).toContain("Credit is not proof of cause");
  const get = async (name: string) => {
    const wait = page.waitForEvent("download");
    await more(page, name);
    return readFileSync(await (await wait).path());
  };
  expect((await get("Download CSV")).toString()).toContain("Paid social");
  const image = await get("Download image");
  expect(image.subarray(1, 4).toString()).toBe("PNG");
  expect(image.readUInt32BE(16)).toBe(1600);
});

test("wrong files say what to do, and the dashboard behind them stays", async ({ page }) => {
  await start(page);
  await openImport(page);
  for (const [name, content, words] of [["a.xlsx", "PK\u0003\u0004", /Save as/], ["b.csv", "", /empty/], ["c.csv", "just text\nmore\n", /Only one column/]] as const) {
    await upload(page, name, content);
    await expect(page.getByRole("alert").filter({ hasText: words })).toBeVisible();
  }
  await upload(page, "german.csv", readFileSync("public/samples/german.csv"));
  await expect(page.getByRole("button", { name: "Show the result" })).toBeEnabled();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(title(page)).toContainText("Search takes the creditExample");
  await expect(tile(page, /^Sales/)).toHaveText("Sales400");
});

test("200,000 rows keep the page usable, and Stop works", async ({ page }) => {
  const rows = ["contact_id,timestamp,event,channel,deal_id,amount"];
  for (let i = 0; rows.length <= 199_992; i++) {
    for (let k = 1; k < 8; k++) rows.push(`p${i},2026-03-0${k} 10:00,touch,channel ${(i + k * k) % 11},,`);
    rows.push(`p${i},2026-03-09 10:00,won,,d${i},${i % 900}.50`);
  }
  const text = rows.join("\n");
  await start(page);
  await page.evaluate(() => {
    const w = window as unknown as { longest: number };
    w.longest = 0;
    let last = performance.now();
    const tick = () => {
      w.longest = Math.max(w.longest, performance.now() - last);
      last = performance.now();
      requestAnimationFrame(tick);
    };
    tick();
  });
  await openImport(page);
  await upload(page, "big.csv", text);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopped.")).toBeVisible();
  await page.evaluate(() => ((window as unknown as { longest: number }).longest = 0));
  await upload(page, "big.csv", text);
  await expect(title(page)).toContainText("big.csv", { timeout: 25_000 });
  await credit(page).getByRole("button", { name: /^Channel / }).first().click();
  await expect(tile(page, /^Sales/)).toContainText("of ", { timeout: 15_000 });
  const longest = await page.evaluate(() => (window as unknown as { longest: number }).longest);
  console.info(`longest pause of the page: ${Math.round(longest)} ms`);
  // The shared machines of GitHub are about half as fast as a laptop.
  expect(longest).toBeLessThan(process.env.CI ? 1_500 : 700);
});

test("the daily limit and a stopped question", async ({ page }) => {
  await start(page);
  const question = page.getByLabel("Your question");
  await question.fill("What about last touch?");
  await question.press("Enter");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.locator(".answer")).toHaveCount(0);
  await expect(question).toHaveValue("What about last touch?");
  await question.press("Enter");
  await expect(page.locator(".answer .figures")).toBeVisible();
  await expect(page.getByText("No questions left today")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask", exact: true })).toBeDisabled();
});

test("without a key everything but questions works", async ({ page }) => {
  await start(page, LIVE_OFF);
  await expect(page.getByText("Live answers are switched off right now.")).toBeVisible();
  await expect(page.getByLabel("Your question")).toHaveCount(0);
  await accessible(page);
});

test("light and dark are remembered", async ({ page }) => {
  await start(page);
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(before);
});

for (const path of ["/examples", "/how-it-works", "/privacy", "/nothing-here"])
  test(`${path} is accessible and fits`, async ({ page }) => {
    await page.goto(path);
    await expect(title(page)).toBeVisible();
    await inBoth(page);
    await fits(page);
  });
