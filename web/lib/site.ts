export const SITE = "https://attribution-lab.amplify.app";
export const REPO = "https://github.com/jayAInth/attribution-lab";
export const OTHER_APPS = [
  { name: "AI Act reader", url: "https://ai-act-reader-8ij0ig.amplify.app" },
  { name: "Brandcheck", url: "https://brandcheck.amplify.app" },
  { name: "German chat judge", url: "https://german-chat-judge.amplify.app" },
  { name: "Belegt", url: "https://belegt.amplify.app" },
  { name: "LLM cost gateway", url: "https://llm-cost-gateway.amplify.app" },
];

export type Example = { id: string; title: string; about: string };
/** The files are written by evals/make_fixtures.py. The first one is shown when the page opens. */
export const EXAMPLES: Example[] = [
  { id: "harvest", title: "Search takes the credit", about: "Paid search is always there but causes little" },
  { id: "balanced", title: "Fair test", about: "Channels reach everyone equally" },
  { id: "slow", title: "Slow decisions", about: "The purchase follows about 25 days later" },
  { id: "no_effect", title: "Marketing does nothing", about: "No channel causes any sale" },
  { id: "deals", title: "CRM report", about: "One row per sale, channels in one column" },
  { id: "german", title: "German export", about: "Semicolons, 01.03.2026 and 1.234,50 €" },
];
export const MAX_FILE_BYTES = 60_000_000;
