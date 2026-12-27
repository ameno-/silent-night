#!/usr/bin/env node
// Run the silent-night review gate from the built plugin against a note, pack and documents.
// The issue list is recomputed from the original documents; no issues.json is trusted.
// Usage: node plugin/tools/gate_proof.mjs NOTE [PACK_FIGURES_JSON] [DOCS_DIR]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkNote } from "../silent-night/dist/gate.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const notePath = process.argv[2];
if (!notePath) {
  console.error("usage: gate_proof.mjs NOTE [PACK_FIGURES_JSON] [DOCS_DIR]");
  process.exit(2);
}
const packPath = process.argv[3] ?? path.join(here, "../../../tax-estate-room/pack/figures.json");
const docsPath = process.argv[4] ?? path.join(path.dirname(packPath), "..", "household");
const pack = JSON.parse(fs.readFileSync(packPath, "utf8"));
const note = fs.readFileSync(notePath, "utf8");
let issues = null;
let coverageError = "";
try {
  const reviewScript = path.join(path.dirname(packPath), "..", "calc", "review.py");
  const out = execFileSync("python3", [reviewScript, "--docs", docsPath, "--figures", packPath, "--stdout"], {
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 4_000_000,
  });
  issues = JSON.parse(out);
  if (!Array.isArray(issues)) throw new Error("finder output is not a JSON list");
} catch (e) {
  coverageError = String(e.message || e).replace(/\s+/g, " ").trim();
}
console.log(JSON.stringify({ note: notePath, docs: docsPath, issues: Array.isArray(issues) ? issues.length : null, ...checkNote(note, pack, issues, coverageError) }, null, 2));
