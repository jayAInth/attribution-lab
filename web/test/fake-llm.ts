/** A local stand-in for the AI service. It reads the plan request and answers from the figures it was given. */
import { createServer, type Server } from "node:http";

export type Handler = (call: { system: string; user: string; schema: Record<string, unknown>; n: number }) => unknown;

export const honest: Handler = ({ user }) => {
  const at = user.indexOf("\n\nYour last draft");
  const body = JSON.parse(at < 0 ? user : user.slice(0, at)) as { question: string; figures?: { tag: string; what: string; channel?: string; method?: string }[] };
  if (!body.figures) {
    if (/spend|roas|cost/i.test(body.question)) return { missing: "cost", queries: [] };
    return { missing: "", queries: [{ tool: "method", channel: null, other_channel: null, method: "last_touch", other_method: null }] };
  }
  const shares = body.figures.filter((f) => f.what === "share").slice(0, 2);
  return { sentences: [`${shares.map((f) => `${f.channel} gets ${f.tag}`).join(" and ")} with ${shares[0]!.method}.`] };
};

export async function fakeLlm(handler: Handler = honest, port = 0): Promise<{ url: string; server: Server; bodies: string[] }> {
  const bodies: string[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    bodies.push(raw);
    const { messages, response_format } = JSON.parse(raw) as { messages: { content: string }[]; response_format: { json_schema: { schema: Record<string, unknown> } } };
    const content = handler({ system: messages[0]!.content, user: messages[1]!.content, schema: response_format.json_schema.schema, n: bodies.length });
    if (typeof content === "number") return void res.writeHead(content).end("{}");
    const delay = Number(process.env.FAKE_DELAY_MS ?? 0);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: {} }));
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, server, bodies };
}
