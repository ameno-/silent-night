// Deterministic review gate for the room's one note. It reads only the note text and the pack's
// figures.json (no household documents, no answer key, no model). Every check is a fixed rule.

export const FIXED_DISCLAIMER =
  "Preparation for a licensed CPA and estate attorney, not advice. Figures from the 2026 pack and the calculator; nothing verified live.";

export type PackItem = { key: string; value: unknown; unit?: string; retrieved?: string };
export type Pack = { items?: PackItem[] };
export type ReviewIssue = { id: string; title: string; owner: string };
export type GateCheck = { ok: boolean; failures: string[] };
export type GateResult = { ok: boolean; passed: number; total: number; failures: string[]; checks?: GateCheck[] };

const KEY_RE = /\b[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}\b/g;
const USD_RE = /\$\s?(-?[\d,]+(?:\.\d+)?)/g;
const PCT_RE = /(-?\d+(?:\.\d+)?)\s*%/g;
const MAX_LINES = 18;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function numbers(re: RegExp, text: string): number[] {
  const out: number[] = [];
  re.lastIndex = 0;
  for (const m of text.matchAll(re)) {
    const n = Number(String(m[1]).replace(/,/g, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function same(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

function usd(value: number): string {
  const frac = Math.abs(value - Math.round(value)) > 1e-9;
  return "$" + value.toLocaleString("en-US", { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: frac ? 2 : 0 });
}

function rate(value: number): string {
  const pct = value * 100;
  const s = Number.isInteger(pct) ? String(pct) : String(Number(pct.toFixed(4)));
  return s + "%";
}

function dateFromObject(value: unknown): { text: string; iso: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const month = o.month;
  if (typeof month !== "string" || typeof o.day !== "number" || typeof o.year !== "number") return null;
  const idx = MONTHS.findIndex((m) => m.toLowerCase() === month.toLowerCase());
  if (idx < 0) return null;
  const mon = month;
  const day = o.day;
  const year = o.year;
  const iso = `${String(year).padStart(4, "0")}-${String(idx + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { text: `${mon} ${day}, ${year}`, iso };
}

function citedKeys(line: string): string[] {
  const out: string[] = [];
  KEY_RE.lastIndex = 0;
  for (const m of line.matchAll(KEY_RE)) out.push(m[0]);
  return [...new Set(out)];
}

const TAG = /^\[(CPA|Attorney)\]/;

/**
 * One line can belong to both audiences, so it may start with one or more consecutive
 * [CPA]/[Attorney] tags, either adjacent ([CPA][Attorney]) or space-separated
 * ([CPA] [Attorney]). Each tag must be followed by whitespace, the next valid tag, or the
 * end of the line. Untagged lines and unknown tags ([CPA][Lawyer]) fail.
 */
function startsWithAudienceTags(line: string): boolean {
  let rest = line;
  while (true) {
    const m = TAG.exec(rest);
    if (!m) return false;
    rest = rest.slice(m[0].length);
    const ws = /^\s+/.exec(rest);
    if (ws) {
      rest = rest.slice(ws[0].length);
      if (rest === "") return true;
      if (rest.startsWith("[")) continue; // another tag must be valid
      return true; // whitespace then prose
    }
    if (rest === "") return true;
    if (rest.startsWith("[")) continue; // adjacent tag must be valid
    return false; // a tag must be followed by whitespace, another tag, or end of line
  }
}

export function checkNote(
  text: string,
  pack: Pack,
  issues: readonly ReviewIssue[] | null = null,
  coverageError = "",
): GateResult {
  // A different sender can reach the same route. Stop before diagnostics can echo a number.
  if (/(?<![0-9])[0-9]{3}[- ]?[0-9]{2}[- ]?[0-9]{4}(?![0-9])/.test(text.normalize("NFKC"))) {
    const reason = "Remove the possible SSN. Review stopped before the seven checks.";
    return { ok: false, passed: 0, total: 7, failures: [reason],
      checks: Array.from({ length: 7 }, () => ({ ok: false, failures: [reason] })) };
  }
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  const items = new Map<string, PackItem>();
  for (const item of pack.items ?? []) if (item && typeof item.key === "string") items.set(item.key, item);

  const failuresByCheck: string[][] = [[], [], [], [], [], [], []];

  // 1. Line 1 is the fixed disclaimer.
  if ((lines[0] ?? "").trim() !== FIXED_DISCLAIMER) {
    failuresByCheck[0]!.push("Line 1: first line must be the fixed disclaimer.");
  }

  // 2. The note is at most 18 lines.
  if (lines.length > MAX_LINES) {
    failuresByCheck[1]!.push(`Note: ${lines.length} lines; the limit is ${MAX_LINES}.`);
  }

  // 3. Every finding (every line after line 1) starts with one or more [CPA]/[Attorney] tags.
  for (let i = 1; i < lines.length; i++) {
    if (!startsWithAudienceTags(lines[i]!)) {
      failuresByCheck[2]!.push(`Line ${i + 1}: finding does not start with [CPA] or [Attorney].`);
    }
  }

  // 4-6. Cited pack keys exist, and figure/date citations match the pack.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const n = i + 1;
    const keys = citedKeys(line);
    if (keys.length === 0) continue;
    const dollars = numbers(USD_RE, line);
    const percents = numbers(PCT_RE, line);
    for (const key of keys) {
      const item = items.get(key);
      if (!item) {
        failuresByCheck[3]!.push(`Line ${n}: cited key ${key} is not in pack/figures.json.`);
        continue;
      }
      const v = item.value;
      const unit = item.unit;
      if (typeof v === "number" && unit === "USD") {
        if (!dollars.some((d) => same(d, v))) {
          const found = dollars.length ? dollars.map(usd).join(", ") : "none";
          failuresByCheck[4]!.push(`Line ${n}: ${key} is ${usd(v)} in the pack, but the line has ${found}.`);
        }
      } else if (typeof v === "number" && unit === "rate") {
        const pct = v * 100;
        if (!percents.some((p) => same(p, pct))) {
          const found = percents.length ? percents.map((p) => String(p) + "%").join(", ") : "none";
          failuresByCheck[4]!.push(`Line ${n}: ${key} is ${rate(v)} in the pack, but the line has ${found}.`);
        }
      } else {
        const d = dateFromObject(v);
        if (d && !line.includes(d.text) && !line.includes(d.iso)) {
          failuresByCheck[5]!.push(`Line ${n}: ${key} is ${d.text} in the pack, but that date is not on the line.`);
        }
      }
    }
  }

  // 7. Count IDs only on findings addressed to the right professional.
  if (coverageError) {
    failuresByCheck[6]!.push(`Coverage: could not recompute issues.json from the documents: ${coverageError.slice(0, 200)}`);
  } else if (!issues) {
    failuresByCheck[6]!.push("Coverage: issues were not supplied to the gate.");
  } else {
    const expected = new Map(issues.map((issue) => [issue.id, issue]));
    const cited = new Set<string>();
    for (const line of lines.slice(1)) {
      const tags = line.match(/^(?:\[(?:CPA|Attorney)\]\s*)+/)?.[0] ?? "";
      const body = line.slice(tags.length);
      const hasWords = /\p{L}/u.test(body.replace(/\bI\d+\b/g, ""));
      for (const id of body.match(/\bI\d+\b/g) ?? []) {
        const issue = expected.get(id);
        if (!issue) failuresByCheck[6]!.push(`Coverage: unknown issue id ${id} appears in the note.`);
        else if (hasWords && tags.includes(`[${issue.owner}]`)) cited.add(id);
      }
    }
    for (const { id, title, owner } of issues) {
      if (!cited.has(id)) failuresByCheck[6]!.push(`Coverage: missing ${id} (${title}) on a [${owner}] finding with text.`);
    }
  }

  const failures = failuresByCheck.flat();
  const passed = failuresByCheck.filter((f) => f.length === 0).length;
  const checks = failuresByCheck.map((f) => ({ ok: f.length === 0, failures: [...f] }));
  return { ok: passed === 7, passed, total: 7, failures, checks };
}
