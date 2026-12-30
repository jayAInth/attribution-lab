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

This describes the Python agent. The website goes further, see decision 9.

**Choice.** Tools return finished text such as `15.1%` or `77,263.20 EUR`. The answer is shown only if every number in it, with its unit, was returned by a tool. The model gets two more tries, then the program shows no answer. There is a limit for steps and for tokens.

**Why.** A fluent sentence with a wrong number is the worst result for a finance reader. The check is plain code, so it cannot be talked out of it. Campaign names come from outside, so digits inside a name do not count as proof.

A real number can still stand with the wrong channel. So a second check refuses a number that belongs to one channel in a sentence that names only others. It allows for "That is 15.0% of ..." after a sentence about the channel, because two of the 30 saved correct answers are written that way.

**Rejected.** A second model as a judge: slower, costs more, and can be wrong too. Letting the model calculate. An agent framework: the loop is about 60 lines, and only one feature of the endpoint is needed (JSON-schema output), so more endpoints work.

## 6. Two implementations with shared test files

**Choice.** The website has its own TypeScript version of the import and the models. Both languages are tested on the same hand-worked cases, refused files and larger data sets.

**Why.** Uploaded customer journeys stay in the browser. A content security policy also stops the page from sending data to another site. The data checks are compared too, not only the cents.

**Rejected.** A Python API: it would receive customer data and need hosting. Python in the browser: a download of several megabytes for simple arithmetic.

## 7. HubSpot is read-only and goes through the same CSV

**Choice.** GET requests on two endpoints of the 2026-09 API. The result is a CSV that goes through the normal import.

**Why.** Two read scopes are easy to approve. One import path means one set of checks. Contact ids are hashed with a key before anything is written, and no personal property is requested. The connector says clearly that it has not been tested on a live account.

**Rejected.** The official SDK: two GET endpoints with paging and retries do not need it. Writing results back to contacts, as the old version did: that changes customer records on the basis of a model that may be wrong.

## 8. The website accepts messy files, the library does not

**Choice.** `web/lib/match.ts` guesses the columns, dates and amounts, shows the first rows as it understands them, and asks when a value fits two readings. The Python import still refuses anything it would have to guess. Both end in the same data set and the same calculation.

**Why.** A person at the page can confirm a guess. A script cannot. A file in the standard format skips the question.

**Rejected.** Guessing silently: 01/02/2026 or 1.234 read the wrong way gives a believable wrong answer. Refusing real exports: that is where most people would give up.

A method that the file cannot support is left out. For example, without dates for a lead or a deal, W-shaped would show numbers that mean nothing and would widen the range.

## 9. On the website the model never writes a number

**Choice.** The model writes `[[c1]] gets [[f3]] with [[last_touch]]` and code fills in the text. Every figure carries its channel and method, and code checks that it stands next to them. Comparisons carry their direction in the text, such as "5.1 percentage points less", so the order of the names is checked as well. A question that needs costs, a forecast or proof of cause gets a fixed text written by us.

**Why.** Searching for numbers in free text can only show that a number exists. With placeholders it exists by construction, and the harder question, whose number it is, can be checked too.

**Rejected.** Sending rows so that the model can answer more: the promise that they stay in the browser is worth more. Changing the Python agent to the same design now: its published test would no longer describe it.

## 10. A filter calculates everything again

**Choice.** A filter picks sales by channel, path or date. All nine methods then run on what is left, and every number on the page comes from that one result. People who did not buy are filtered by the same rules, with the date of their last contact, because the Markov model compares with them. A buyer whose sale was filtered out is removed completely and does not count as somebody who did not buy.

**Why.** The key figures, the chart and the lists always agree. Tests check that a filter and its opposite add up to the whole, to the cent, and that the months do too.

**Rejected.** Cutting the finished totals by channel: "sales with email before them" cannot be read from totals. Switching the Markov model off under a filter: the range over all methods would change for a reason that nobody sees. Comparing with an earlier period by default: a file has no agreed earlier period, so an arrow would be an invention.

The price is a trap: filter by one channel and it looks strong. The page says this next to the result, and the filter goes along with every question, copy and image.

## 11. A dashboard that is never empty

**Choice.** The site opens with example data, marked as an example. A file is opened and matched in a dialog, with its own worker, and replaces the data only when it has a result.

**Why.** A visitor sees at once what the tool does. A wrong file cannot destroy what is on the page.

**Rejected.** A start page with an upload field: it asks for work before it shows anything. Keeping the file in browser storage so that it survives a reload: it is customer data, and nobody expects it to stay on a shared computer.

## 12. What was removed

- **Uploads to ad platforms.** Sending conversions to Google, Meta and others needs consent handling, contracts and test accounts. It also makes bidding systems act on credit that is not proof of cause. The old code was never tested against any of them.
- **n8n workflows.** They called an API server that could not start, because two of its modules were missing.
- **RAG.** The questions are about numbers in a table. Tools give exact answers and text search does not.
- **Database, API server and setup guides.** A file and a command do the same job.

## 13. Another model takes over when one is full

The public site runs on free plans, which allow few requests a day and a minute. The server therefore has an ordered list of models. When one is full, down, too slow or refuses a text, the next one gets the same request, and a full model is skipped until it says it has room again. If all are full for only a few seconds, the server waits. If they are full for hours, the visitor reads that today's free requests are used up, and the saved examples still work.

Rejected: a paid plan, because this is a demo without a budget; and a gateway service in between, because the rule is about 60 lines and needs no further account.
