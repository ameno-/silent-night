// Event sources share one interface: an async iterable of parsed events.
// Unparseable lines are skipped without being logged (a line may hold content).
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

export async function* lines(stream) {
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && typeof e === "object") yield e;
    } catch {
      /* skip */
    }
  }
}

/** Replay a JSONL file. */
export const replayFile = (path) => lines(createReadStream(path));

/** Any live source can be piped into stdin, one JSON event per line. */
export const stdinEvents = () => lines(process.stdin);
