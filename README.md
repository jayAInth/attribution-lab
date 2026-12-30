# Attribution lab

Which channels led to your sales? Drop in a CSV export and see who gets the credit, and how much that depends on the way you count.

**[Open the app](https://attribution-lab.amplify.app)**. No login. It opens with example data, and your own file stays in your browser.

![Dashboard with revenue over time, credit by channel and the paths before a sale](docs/screens/desktop-start.png)

- **Website:** a dashboard with key figures, a chart, channels, paths and single sales. Click a row to filter everything. The line under each channel shows how far its share moves between nine counting methods. It reads most exports (one row per event or one row per sale, German dates and amounts, semicolons) and answers questions about the figures on the page.
- **Python library and command line:** the same nine models in exact cents, strict CSV import, data checks.
- **Analyst agent and MCP server:** answer questions with read-only tools. A number that no tool returned is not shown.
- **HubSpot connector:** read-only. **Not yet tested against a live HubSpot account.**

## Quick start

You need [uv](https://docs.astral.sh/uv/). No key or account is needed.

```bash
uv sync
uv run attribution-lab sample --out sample.csv     # synthetic data with known true effects
uv run attribution-lab check sample.csv            # what limits the result
uv run attribution-lab report sample.csv           # all nine models side by side
uv run attribution-lab ask --recorded              # recorded agent answers, marked as recorded
```

Website (Node 24):

```bash
cd web && npm ci && npm run dev                    # http://localhost:4951
```

Everything except the questions works without settings. For questions, copy `web/.env.example` to `web/.env.local` and fill in the first three lines.

For the command line, your own data is one CSV with one row per event:

```csv
contact_id,timestamp,event,channel,deal_id,amount
anna,2026-02-02T09:00:00Z,touch,webinar,,
anna,2026-02-09T18:31:00Z,lead,,,
anna,2026-02-21T10:00:00Z,opportunity,,A-1,
anna,2026-03-03T15:00:00Z,won,,A-1,4800.00
```

Events are `touch`, `lead`, `opportunity`, `won` and `refund`. Optional columns: `currency`, `utm_source`, `utm_medium`, `utm_campaign`. If `channel` is empty it is worked out from the UTM values. Times need a zone, or pass `--assume-timezone Europe/Berlin`. A file with problems is refused with line numbers. Contact ids are replaced by keyed hashes and unknown columns such as names are dropped.

### Live answers

Any OpenAI-compatible endpoint that supports `response_format: json_schema` works.

```bash
export LLM_BASE_URL=... LLM_API_KEY=... LLM_MODEL=...
uv run attribution-lab ask sample.csv "Which channel depends most on the model?"
```

As an MCP server, for a client that starts local servers: `uv run attribution-lab mcp sample.csv`

### HubSpot

```bash
export HUBSPOT_ACCESS_TOKEN=...    # scopes: crm.objects.deals.read, crm.objects.contacts.read
uv run attribution-lab hubspot-pull --out hubspot.csv
```

It reads the history of each contact's latest traffic source as touches, the first "lead" stage as the lead date, and the deal's create date as the opportunity date. It sends GET requests only and never asks for names or email addresses.

## How it works

```mermaid
flowchart LR
  CSV[Journey CSV] --> I[Import: check, hash, drop]
  H[HubSpot, read only] --> CSV
  S[Synthetic data, known truth] --> CSV
  I --> M[9 models, whole cents]
  M --> R[Report and website]
  M --> T[Read-only tools]
  T --> A[Agent] --> N{Every number in a tool result?}
  N -- yes --> O[Answer]
  N -- no --> A
  T --> P[MCP server]
```

On the website, all calculation runs in a background worker in the browser. A filter picks sales, and then every method is calculated again on those. The server is only used for questions. It gets the totals on the page and the filters, never rows, people or sale numbers:

1. A language model picks which figures it needs, from six read-only queries.
2. Code reads those figures from the totals.
3. The model writes sentences with placeholders such as `[[f3]]` instead of numbers.
4. Code checks that every figure stands next to its own channel and method, that there is no other number, and that no sentence claims a cause. One retry, then the page shows the figures without sentences.

Each model turns a journey into whole-number weights. One function splits the cents, so credit always adds up to revenue. Python and TypeScript have to give the same cents on the same files in `fixtures/golden`.

## Results

Measured on 30 December 2026. All data is synthetic.

### Which model is closest to the truth?

Average part of the credit that sits on the wrong channel, in percentage points, with the 95% interval of the average. 200 data sets per situation, 2,000 people each. Lower is better.

| Model | Fair test | Search takes the credit | Slow decisions |
|---|---:|---:|---:|
| First touch | 24.6 (24.2 to 25.0) | 24.8 (24.5 to 25.2) | **15.3** (15.0 to 15.7) |
| Last touch | **10.8** (10.4 to 11.1) | 22.9 (22.6 to 23.3) | 34.9 (34.5 to 35.3) |
| Linear | 19.0 (18.8 to 19.2) | 21.7 (21.5 to 21.9) | 19.0 (18.8 to 19.3) |
| Time decay | 14.2 (13.9 to 14.4) | 23.3 (23.1 to 23.6) | 29.9 (29.5 to 30.2) |
| Position-based | 17.9 (17.6 to 18.1) | 21.4 (21.2 to 21.6) | 19.5 (19.3 to 19.8) |
| W-shaped | 19.6 (19.4 to 19.9) | 21.6 (21.3 to 21.8) | 17.6 (17.3 to 17.8) |
| Full path | 17.5 (17.3 to 17.7) | 21.6 (21.4 to 21.9) | 20.5 (20.2 to 20.8) |
| Markov removal | 20.1 (20.0 to 20.1) | 28.4 (28.3 to 28.5) | 25.4 (25.3 to 25.5) |
| Shapley | 17.9 (17.8 to 18.1) | **21.2** (21.0 to 21.4) | 18.0 (17.8 to 18.2) |
| *No model: equal split* | 14.8 (14.7 to 14.8) | 32.9 (32.8 to 32.9) | 26.4 (26.3 to 26.4) |

- No model wins everywhere. Last touch is best in one situation and worst in another.
- In "Fair test", giving every channel the same share beats all but two of the models.
- The data-driven Markov model is never among the best here, and it is the worst of the nine in "Search takes the credit".
- In that situation the best models are close together, so the order at the top means little.
- In a fourth situation marketing causes no sales at all. The models still credit it with 85.0% of revenue. The other 15.0% had no touch.

These rankings follow from how the situations were built (`src/attribution_lab/synth.py`). They show that the choice matters. They do not show which model fits your business.

```bash
uv run python -m evals.model_error
```

### Does the command line agent get the numbers right?

This was measured on the Python agent, before the check for the right channel was added to it. It does not describe the website, which works differently.

30 questions with computed answers, one run, model `claude-haiku-5-5` through an OpenAI-compatible endpoint. Graded by exact match, without a judge model.

| Correct | Wrong | No answer | Drafts sent back by the number check |
|---:|---:|---:|---:|
| 29 of 30 (95% interval 83% to 99%) | 0 | 1 | 3 |

The one miss said it could not answer although a tool holds the number. The questions were written by the author of the tools, so expect a lower score on real questions. Only one question tests an instruction hidden in a campaign name.

```bash
uv run python -m evals.agent_eval            # needs the LLM_ settings
uv run python -m evals.agent_eval --replay   # no key: recomputes the tools and regrades
```

## Limits

- **Credit is not cause.** No model here shows what would have happened without a channel. That needs an experiment.
- A filter on a channel keeps only sales with that channel, so its share goes up. The page says so. Use filters to look closer, not to compare channels.
- The website checks that each figure stands with its own channel and method. It does not check words such as "most". The Python agent has a simpler check: it works per sentence and ignores plus and minus signs.
- The live website was tried with only eight questions on synthetic data. Five were answered and three were correctly declined. In three of the five the first draft was refused and written again. That is a smoke test, not a measurement.
- A report with several sales per row, such as a path report from an analytics tool, gives the right shares but the wrong number of sales. The page says so when it recognises one.
- The HubSpot connector was written from the 2026-09 API reference and tested on made-up replies. HubSpot records changes of source, so repeated visits from one source are missing. If a deal has several contacts, only the one seen first is used. The property names for traffic sources are not in the API reference and need a check on a real account.
- One currency per file, and only currencies with two decimals.
- At most 200,000 rows per file.

The reasons behind the main choices are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Development

```bash
uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest
cd web && npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e
```

The browser tests use a local stand-in for the AI service. If the data files shared with Python change, copy them to `web/data/` again. A test fails until you do.

### Hosting

The site is a Next.js app in `web/` with two server routes, `/api/ask` and `/api/live`. It needs a host that runs Node, not static hosting. Settings are explained in [`web/.env.example`](web/.env.example). On a public server, questions stay off until there is a key, a `LIVE_SECRET` and a DynamoDB table for the daily limits (10 questions per visitor, 150 in total by default). Everything else works without them.

## Licence

[MIT](LICENSE)
