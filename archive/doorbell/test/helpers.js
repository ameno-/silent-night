import { readFileSync } from "node:fs";
import * as f from "../src/fixture-events.js";
import { demoSession } from "../src/demo-session.js";

export const EVIDENCE = new URL("../../evidence/", import.meta.url).pathname;
export const readJsonl = (p) => readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

export const realEvents = () =>
  ["sealed-events.jsonl", "ocsf-sample.jsonl", "live-tail-gateway-ocsf.jsonl"].flatMap((n) => {
    try {
      return readJsonl(EVIDENCE + n);
    } catch {
      return [];
    }
  });

export const fixtureEvents = () => [
  f.modelCall(1000), f.doorCross(2000), f.blockedCall(3000), f.blockedCall(3100, "/usr/bin/node"),
  f.processStart(4000), f.fileEvent(5000), f.doorOpen(6000), f.doorClose(7000), f.otherConfig(8000),
];

export const demoEvents = () => demoSession();

// Fields the reducer must read verbatim (rule name, allow/deny words); everything else gets the canary.
const EXACT = new Set(["firewall_rule.name", "action", "disposition", "control"]);
export function plantCanary(value, canary, path = "") {
  if (typeof value === "string") return EXACT.has(path) ? value : value + " " + canary;
  if (Array.isArray(value)) return value.map((v) => plantCanary(v, canary, path));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plantCanary(v, canary, path ? path + "." + k : k)]));
  return value;
}
export function countStrings(v) {
  if (typeof v === "string") return 1;
  if (Array.isArray(v)) return v.reduce((n, x) => n + countStrings(x), 0);
  if (v && typeof v === "object") return Object.values(v).reduce((n, x) => n + countStrings(x), 0);
  return 0;
}
