// The IN-SESSION reduction. It keeps the destination (host, port) and the refused program's full path, because the
// owner decided that notices and approval cards inside his own session may name where the call was going.
// Never use this output for anything that leaves the session (sound, receipt, phone). That is the job of the
// stripped reduction in watch.ts, which runs the existing room/events.py (type, verdict, rule, program, nothing else).
// The two are kept apart on purpose: this file never feeds counters or sound, and watch.ts never sees a host.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

export type LocalDenial = { time: number; host: string; port: number; exe: string; program: string };

// [1797525529.273] ... NET:OPEN [MED] DENIED /usr/bin/curl(191) -> github.com:443 [policy:- ...
const OPEN = /^\[(\d+)\.(\d+)\] .*NET:OPEN \[\w+\] DENIED (\S+?)\(\d+\) -> (\S+?):(\d+) \[/;
const base = (exe: string) => (exe.split("/").pop() ?? "a program").replace(/[^\w.-]/g, "").slice(0, 40);
const program = (exe: string) => {
  const b = base(exe);
  if (b.startsWith("git-remote")) return "git";
  return ["python3", "curl", "node", "git", "pip", "npm"].find((p) => b.startsWith(p)) ?? b;
};

export function followDenials(sandbox: string, onDenial: (d: LocalDenial) => void): ChildProcess {
  const floor = Date.now();
  const p = spawn("openshell", ["logs", sandbox, "--tail", "-n", "0", "--source", "sandbox"], { stdio: ["ignore", "pipe", "ignore"] });
  createInterface({ input: p.stdout! }).on("line", (line) => {
    const m = OPEN.exec(line);
    if (!m) return;
    const time = Number(m[1]) * 1000 + Number(m[2]);
    if (time <= floor) return;
    onDenial({ time, exe: m[3]!, host: m[4]!, port: Number(m[5]), program: program(m[3]!) });
  });
  return p;
}
