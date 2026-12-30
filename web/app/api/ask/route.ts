import { askInput } from "@/lib/ask/input";
import { answer } from "@/lib/ask/run";
import { liveRoute } from "@/lib/live/route";

export const runtime = "nodejs";
export const maxDuration = 60;
export const POST = liveRoute({ input: askInput, maxBytes: 32_000, run: answer });
