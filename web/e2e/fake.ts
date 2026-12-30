import { fakeLlm } from "../test/fake-llm.ts";

await fakeLlm(undefined, Number(process.env.FAKE_PORT ?? 4955));
console.info("fake AI service is ready");
