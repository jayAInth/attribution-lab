# Decisions

## 1. Whole cents and whole-number weights

**Choice.** Every model returns integer weights. One function splits the cents with the largest-remainder method.

**Why.** The old code multiplied floats, so parts did not always add up to the revenue. Now "credit equals revenue" holds in one place and is tested with random data. Time decay uses only basic arithmetic, because `pow` can differ in the last bit between systems and that can move a cent.

**Rejected.** Decimal numbers with rounding at the end: each share is rounded alone, so the total can still be off.

## 2. Stage dates decide the key touches

**Choice.** W-shaped and full path use the last touch at or before the lead date and the opportunity date.

**Why.** The old code took the middle touch as the lead and the last touch as the opportunity. That gives a believable but wrong answer. If a date is missing, its part is left out and the others keep their proportions. The data check reports how often this happens.

**Rejected.** Guessing a stage from its position. Refusing deals with a missing date: real CRM data has many.

## 3. Judge models against a known truth

**Choice.** A generator where each touch has a fixed chance to trigger a purchase. The revenue a channel really adds is calculated from those chances, not estimated.

**Why.** On real data nobody knows the right answer, so no accuracy claim is possible. Four situations are used because one would only reward the model that matches its assumptions. An equal split is included as a baseline that uses no data. The situation without any marketing effect shows what every model does wrong: it hands out revenue that would have come in anyway.

**Rejected.** Comparing models with each other and calling the average "right". Claiming that the best model here is best in general.

## 4. Shapley by a shortcut, and what that means

**Choice.** The Shapley value is calculated as an equal split between the different channels of each sale.

**Why.** If a group of channels is worth the sales made with only those channels, this shortcut is the exact Shapley value. A test compares it with the full formula over every group. It also shows that this common version of "data-driven" attribution learns nothing from people who did not buy. The Markov model does use them, and its error was still higher than Shapley's in all three situations.

**Rejected.** Using conversion rates per group of channels as the value: most groups have very few people, and the result can be negative.

## 5. The agent may only repeat numbers

**Choice.** Tools return finished text such as `15.1%` or `77,263.20 EUR`. The answer is shown only if every number in it, with its unit, was returned by a tool. The model gets two more tries, then the program shows no answer. There is a limit for steps and for tokens.

**Why.** A fluent sentence with a wrong number is the worst result for a finance reader. The check is plain code, so it cannot be talked out of it. Campaign names come from outside, so digits inside a name do not count as proof.

**Rejected.** A second model as a judge: slower, costs more, and can be wrong too. Letting the model calculate. An agent framework: the loop is about 60 lines, and only one feature of the endpoint is needed (JSON-schema output), so more endpoints work.

## 6. Two implementations with shared test files

**Choice.** The website has its own TypeScript version of the import and the models. Both languages are tested on the same hand-worked cases, refused files and larger data sets.

**Why.** Uploaded customer journeys stay in the browser, and the site needs no server. A content security policy also stops the page from sending data to another site.

**Rejected.** A Python API: it would receive customer data and need hosting. Python in the browser: a download of several megabytes for simple arithmetic.

## 7. HubSpot is read-only and goes through the same CSV

**Choice.** GET requests on two endpoints of the 2026-09 API. The result is a CSV that goes through the normal import.

**Why.** Two read scopes are easy to approve. One import path means one set of checks. Contact ids are hashed with a key before anything is written, and no personal property is requested. The connector says clearly that it has not been tested on a live account.

**Rejected.** The official SDK: two GET endpoints with paging and retries do not need it. Writing results back to contacts, as the old version did: that changes customer records on the basis of a model that may be wrong.

## 8. What was removed

- **Uploads to ad platforms.** Sending conversions to Google, Meta and others needs consent handling, contracts and test accounts. It also makes bidding systems act on credit that is not proof of cause. The old code was never tested against any of them.
- **n8n workflows.** They called an API server that could not start, because two of its modules were missing.
- **RAG.** The questions are about numbers in a table. Tools give exact answers and text search does not.
- **Database, API server and setup guides.** A file and a command do the same job.
