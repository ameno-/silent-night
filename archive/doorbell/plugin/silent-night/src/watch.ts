// Follows the sandboxes the Gateway creates, reduces their allow/deny events with the existing room/events.py
// (type, verdict, rule, program from a fixed list, nothing else) and keeps counters per sandbox.
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import type { LocalDenial } from "./local.js";

export type Reduced = { time: number; kind: "net" | "door"; disposition?: string; rule?: string; program?: string; state?: string };
export type Wall = { sandbox: string; sessionKey: string | null; counts: { allowed: number; denied: number }; lastDenied: string | null };

const here = path.dirname(fileURLToPath(import.meta.url));
// The Gateway runs a captured copy of this folder, so a path relative to it cannot reach ../room. Absolute default for this machine.
const EVENTS_PY = process.env.SILENT_NIGHT_EVENTS_PY ?? path.join(os.homedir(), "dev/openclaw-challenge/silent-night/room/events.py");
const run = (cmd: string, args: string[]) => new Promise<string>((res) => execFile(cmd, args, { timeout: 30000, maxBuffer: 8e6 }, (_e, out) => res(String(out ?? ""))));

// `follower` is the in-session reduction (local.ts); the counters here come from the stripped room/events.py only.
export function startWatching(follower: (sandbox: string, cb: (d: LocalDenial) => void) => ChildProcess, onDenied: (w: Wall, d: LocalDenial) => void, onGone: (w: Wall) => void = () => {}) {
  const walls = new Map<string, Wall>();
  const procs = new Map<string, ChildProcess>();
  let stopped = false;

  // No public API maps a sandbox to its session. `openclaw sandbox list --json` hangs when run from inside the Gateway,
  // so read the Gateway's own registry table read-only. The key ends in ":workspace:<hash>"; the chat session is the part before it.
  const resolveSession = async (name: string) => {
    for (let i = 0; i < 12 && !stopped; i++) {
      try {
        const db = new DatabaseSync(path.join(os.homedir(), ".openclaw/state/openclaw.sqlite"), { readOnly: true });
        const row = db.prepare("select session_key from sandbox_registry_entries where container_name = ?").get(name) as { session_key?: string } | undefined;
        db.close();
        if (row?.session_key) return row.session_key.replace(/:workspace:[0-9a-f]+$/, "");
      } catch { /* registry not ready yet */ }
      await new Promise((r) => setTimeout(r, 2000));
    }
    return null;
  };

  const follow = async (name: string) => {
    const w: Wall = { sandbox: name, sessionKey: null, counts: { allowed: 0, denied: 0 }, lastDenied: null };
    walls.set(name, w);
    w.sessionKey = await resolveSession(name);
    const p = spawn("python3", ["-I", EVENTS_PY], { env: { ...process.env, ROOM_NAME: name, DOOR_PORT: "0", FWD_PORT: "18811", FROM_START: "0" }, stdio: ["ignore", "pipe", "ignore"] });
    procs.set(name, p);
    p.on("error", () => procs.delete(name));
    createInterface({ input: p.stdout! }).on("line", (line) => {
      let ev: Reduced; try { ev = JSON.parse(line); } catch { return; }
      if (ev.kind !== "net") return;
      if (ev.disposition === "allowed") w.counts.allowed++;
      if (ev.disposition === "denied") { w.counts.denied++; w.lastDenied = ev.program ?? "a program"; }
    });
    p.on("exit", () => procs.delete(name));
    procs.set(name + "#local", follower(name, (d) => onDenied(w, d)));
  };

  const tick = async () => {
    const out = await run("openshell", ["sandbox", "list"]);
    if (!out.includes("NAME")) return; // a failed list must not look like "every sandbox is gone"
    const names = new Set(out.split("\n").map((l) => l.split(/\s+/)[0]).filter((n) => n.startsWith("oc-")));
    for (const [n, w] of walls) if (!names.has(n) && !stopped) { for (const k of [n, n + "#local"]) { procs.get(k)?.kill(); procs.delete(k); } walls.delete(n); onGone(w); }
    for (const n of names) if (!walls.has(n) || (!procs.has(n) && !stopped)) { if (!walls.has(n)) void follow(n).catch(() => walls.delete(n)); }
  };
  const timer = setInterval(() => void tick(), 5000);
  void tick();
  return { walls, stop() { stopped = true; clearInterval(timer); for (const p of procs.values()) p.kill(); } };
}
