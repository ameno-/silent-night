// A narrow, time-limited rule on one session's sandbox, as room/door-open.sh does for the room:
// build the candidate policy, ask the prover whether it stays within the boundary, then `openshell policy update`.
// The rule is one host:port, one program, L4 only. The boundary is the sandbox's own sealed policy plus the grants
// currently open plus this one, so the prover would refuse a candidate that opens anything else.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type Grant = { rule: string; host: string; port: number; exe: string };

const sh = (cmd: string, args: string[]) =>
  new Promise<{ ok: boolean; out: string; stdout: string }>((res) =>
    execFile(cmd, args, { timeout: 60000, maxBuffer: 8e6 }, (e, out, err) => res({ ok: !e, stdout: String(out ?? ""), out: String(out ?? "") + String(err ?? "") })));

const ruleYaml = (g: Grant) =>
  `  ${g.rule}:\n    name: ${g.rule}\n    endpoints:\n      - host: ${g.host}\n        port: ${g.port}\n    binaries:\n      - path: ${g.exe}\n`;

const flags = (g: Grant) => ["--add-endpoint", `${g.host}:${g.port}`, "--binary", g.exe, "--rule-name", g.rule];

export function validGrant(g: Grant) {
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(g.host) && Number.isInteger(g.port) && g.port > 0 && g.port < 65536 && /^\/[\w./+-]+$/.test(g.exe);
}

export type Standing = { kind: "within" } | { kind: "exceeds"; line: string } | { kind: "unsure" };

// Is the session's policy plus this one rule within the owner's boundary file? Only an explicit within_boundary is a yes;
// unsupported, a prover error or an unreadable file all come back as "unsure", which the caller treats as a card.
export async function standing(sandbox: string, g: Grant, boundaryFile: string): Promise<Standing> {
  if (!validGrant(g)) return { kind: "unsure" };
  const dir = await mkdtemp(path.join(os.tmpdir(), "sn-standing-"));
  try {
    const dry = await sh("openshell", ["policy", "update", sandbox, ...flags(g), "--dry-run"]);
    const at = dry.stdout.indexOf("Policy:\n");
    if (!dry.ok || at < 0) return { kind: "unsure" };
    await writeFile(path.join(dir, "candidate.yaml"), dry.stdout.slice(at + 8).split("\n").map((l) => l.replace(/^ {2}/, "")).join("\n").trim() + "\n");
    const check = await sh("openshell-prover", ["check", path.join(dir, "candidate.yaml"), "--boundary", boundaryFile.replace(/^~/, os.homedir())]);
    const result = /^result: (\w+)$/m.exec(check.stdout)?.[1];
    if (result === "within_boundary") return { kind: "within" };
    if (result !== "exceeds_boundary") return { kind: "unsure" };
    const ce = check.stdout.match(/^counterexample: (.*)$/m)?.[1] ?? "";
    const host = /host=([^\s]+)/.exec(ce)?.[1] ?? `${g.host}:${g.port}`;
    const bin = /binary=([^\s]+)/.exec(ce)?.[1];
    const who = bin && bin !== "-" ? path.basename(bin) : "any program";
    return { kind: "exceeds", line: `New for your standing allowance: ${who} reaching ${host}.` };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function openGrant(sandbox: string, g: Grant, active: Grant[], basePolicy: string): Promise<{ ok: boolean; why?: string }> {
  if (!validGrant(g)) return { ok: false, why: "bad destination" };
  const dir = await mkdtemp(path.join(os.tmpdir(), "sn-grant-"));
  try {
    const dry = await sh("openshell", ["policy", "update", sandbox, ...flags(g), "--dry-run"]);
    const at = dry.stdout.indexOf("Policy:\n");
    if (!dry.ok || at < 0) return { ok: false, why: "could not build the candidate policy" };
    const candidate = dry.stdout.slice(at + 8).split("\n").map((l) => l.replace(/^ {2}/, "")).join("\n").trim() + "\n";
    const base = await readFile(basePolicy.replace(/^~/, os.homedir()), "utf8");
    const boundary = base.replace(/^network_policies:.*$/m, "network_policies:\n" + [...active, g].map(ruleYaml).join(""));
    await writeFile(path.join(dir, "candidate.yaml"), candidate);
    await writeFile(path.join(dir, "boundary.yaml"), boundary);
    const check = await sh("openshell-prover", ["check", path.join(dir, "candidate.yaml"), "--boundary", path.join(dir, "boundary.yaml")]);
    if (!/^result: within_boundary$/m.test(check.out)) return { ok: false, why: "the prover did not confirm the rule stays within the boundary" };
    const set = await sh("openshell", ["policy", "update", sandbox, ...flags(g), "--wait"]);
    return set.ok ? { ok: true } : { ok: false, why: "openshell refused the update" };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function closeGrant(sandbox: string, g: Grant) {
  return (await sh("openshell", ["policy", "update", sandbox, "--remove-rule", g.rule, "--wait"])).ok;
}
