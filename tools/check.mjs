#!/usr/bin/env node
// Offline check: no Docker, OpenShell, model or npm install. Needs Node 23.6+ and Python 3.
// 1. Runs the issue finder on the fictional household and lists its findings.
// 2. Replays the note released in the recorded run (run3) through the plugin's real gate.
// 3. Replays the same note with every line that mentions I13 removed, which the gate must block.
// Usage: node tools/check.mjs [NOTE]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkNote } from "../plugin/silent-night/src/gate.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const packPath = path.join(root, "pack/figures.json");
const docs = path.join(root, "household");
const notePath = process.argv[2] ?? path.join(root, "examples/run3-note.md");

const issues = JSON.parse(
  execFileSync("python3", ["-I", path.join(root, "calc/review.py"), "--docs", docs, "--figures", packPath, "--stdout"], {
    encoding: "utf8",
    timeout: 30000,
  }),
);
const pack = JSON.parse(fs.readFileSync(packPath, "utf8"));
const note = fs.readFileSync(notePath, "utf8");

console.log(`1. Issue finder (rules only, no model): ${issues.length} issues`);
for (const i of issues) console.log(`   ${i.id.padEnd(4)} ${(i.owner ?? i.tag ?? "").padEnd(9)} ${i.title}`);

const sha = createHash("sha256").update(note).digest("hex");
const r = checkNote(note, pack, issues, "");
console.log(`\n2. Gate on ${path.relative(root, notePath)} (sha256 ${sha.slice(0, 16)}…): ${r.passed}/${r.total} checks passed`);
for (const f of r.failures) console.log(`   FAIL ${f}`);

const lines = note.split("\n");
const broken = lines.filter((l) => !/\bI13\b/.test(l)).join("\n");
const b = checkNote(broken, pack, issues, "");
console.log(`\n3. Control: same note without the lines that mention I13: ${b.passed}/${b.total}, ${b.ok ? "PASSED (unexpected)" : "blocked"}`);
for (const f of b.failures) console.log(`   FAIL ${f}`);

process.exit(r.ok && !b.ok ? 0 : 1);
