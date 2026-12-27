// The reducer: OpenShell audit events (OCSF JSON) in, content-free tuples out.
//
//   tuple = [bar, class, count]            count is 1..3
//   tuple = [bar, "blocked", count, prog]  prog is one of PROGRAMS
//
// PRIVACY CONTRACT. This file reads exactly these fields of an event and nothing else:
//   class_uid                       (event class)
//   activity_id                     (process start only: 1)
//   disposition / action (+ _id)    (allow or deny)
//   firewall_rule.name              (the rule name)
//   time                            (which bar)
//   kind, state, rule, program, disposition   (the pre-reduced format from room/events.sh only)
//   message                         (config events only; ONLY the rule-name token that follows
//                                    "add-rule|add-endpoint|remove-rule" is taken, see ruleFromConfig)
//   actor.process.name              (blocked events only; mapped through the fixed PROGRAMS list)
// Hosts, paths, URLs, command lines, process arguments and sizes are never read, so they
// cannot reach a tuple, the score or a log. test/reducer.test.js plants a canary in every
// string of every fixture to prove it.

export const CLASSES = ["model", "activity", "door_open", "door_cross", "door_close", "waiting", "blocked", "end"];
export const PROGRAMS = ["python3", "curl", "node", "a program"];
export const MAX_COUNT = 3;

const NETWORK = new Set([4001, 4002]); // Network Activity, HTTP Activity
const PROCESS = 1007; // Process Activity
const FILE = 1001; // File System Activity
const CONFIG = 5019; // Device Config State Change (policy changes arrive here)

const isDenied = (e) =>
  e.action_id === 2 || e.disposition_id === 2 || e.action === "Denied" || e.disposition === "Blocked" || e.disposition === "Denied";
const isAllowed = (e) => !isDenied(e) && (e.action_id === 1 || e.disposition_id === 1 || e.action === "Allowed" || e.disposition === "Allowed");

// Returns one of PROGRAMS. Anything whose file name does not start with one of the three known names is "a program".
export function programOf(event) {
  const name = event?.actor?.process?.name;
  if (typeof name !== "string") return "a program";
  const base = name.split("/").pop();
  // The kernel-resolved path is /usr/bin/python3.12, so match on the file name's prefix.
  for (const p of ["python3", "curl", "node"]) if (base.startsWith(p)) return p;
  return "a program";
}

// Policy changes carry the rule name only inside the message ("... op: add-endpoint door endpoints=[...]").
// Take the single token after the verb and drop everything else.
const CONFIG_OP = /\b(add-rule|add-endpoint|remove-rule) ([A-Za-z0-9_.-]+)/;
function ruleFromConfig(event) {
  if (typeof event.message !== "string") return null;
  const m = CONFIG_OP.exec(event.message);
  return m ? { op: m[1], name: m[2] } : null;
}

// Second accepted format: already-reduced lines from the room's own script (room/events.sh).
//   {"time":ms,"kind":"net","disposition":"allowed"|"denied","rule":"local_model"|"door"|"other","program":...}
//   {"time":ms,"kind":"door","state":"open"|"closed"}
// Only these five fields are read; program goes through the same fixed list.
function classifyReduced(e, rules) {
  if (e.kind === "net") {
    if (e.disposition === "denied") {
      const p = PROGRAMS.includes(e.program) ? e.program : "a program";
      return { cls: "blocked", prog: p };
    }
    if (e.disposition !== "allowed") return null;
    if (e.rule === rules.model) return { cls: "model" };
    if (e.rule === rules.door) return { cls: "door_cross" };
    return null;
  }
  if (e.kind === "door") {
    if (e.state === "open") return { cls: "door_open" };
    if (e.state === "closed") return { cls: "door_close" };
  }
  return null;
}

// One event -> one class (or null, or a program for blocked). Pure.
export function classify(event, rules = { model: "local_model", door: "door" }) {
  if (!event || typeof event !== "object") return null;
  if (typeof event.kind === "string" && event.class_uid === undefined) return classifyReduced(event, rules);
  const cls = event.class_uid;
  if (NETWORK.has(cls)) {
    if (isDenied(event)) return { cls: "blocked", prog: programOf(event) };
    if (!isAllowed(event)) return null;
    const rule = event.firewall_rule?.name;
    if (rule === rules.model) return { cls: "model" };
    if (rule === rules.door) return { cls: "door_cross" };
    return null;
  }
  if (cls === PROCESS) return event.activity_id === 1 ? { cls: "activity" } : null;
  if (cls === FILE) return { cls: "activity" };
  if (cls === CONFIG) {
    const r = ruleFromConfig(event);
    if (r?.name !== rules.door) return null;
    return { cls: r.op === "remove-rule" ? "door_close" : "door_open" };
  }
  return null;
}

// Control lines are not audit events: {"control":"waiting"|"release"|"end"|"blocked","time":ms}.
// "blocked" is the doorbell's own drop of a second or late note (program: a program).
const CONTROLS = new Set(["waiting", "release", "end", "blocked"]);

/**
 * Stateful reducer. ingest(event, bar) buffers into a bar; closeBar(bar) returns that bar's tuples.
 * Batch and live use the same two calls, so a replay and a live session reduce identically.
 */
export class Reducer {
  constructor({ rules } = {}) {
    this.rules = rules ?? { model: "local_model", door: "door" };
    this.pending = new Map(); // key -> {bar, cls, prog, n}
    this.doorOpen = false;
    this.waiting = false;
    this.waitTouched = false;
    this.endAt = null;
    this.ended = false;
  }

  ingest(event, bar) {
    if (this.ended) return;
    const control = typeof event?.control === "string" && CONTROLS.has(event.control) ? event.control : null;
    if (control === "waiting") {
      this.waiting = true;
      this.waitTouched = true;
      return;
    }
    if (control === "release") {
      this.waiting = false;
      return;
    }
    if (control === "blocked") {
      const slot = this.pending.get("blocked|a program") ?? { cls: "blocked", prog: "a program", n: 0 };
      slot.n += 1;
      this.pending.set("blocked|a program", slot);
      return;
    }
    if (control === "end") {
      this.endAt = bar;
      return;
    }
    const c = classify(event, this.rules);
    if (!c) return;
    // room/events.sh states the door's current state once at start; "closed" with no opening is not a closing.
    if (event.kind === "door" && event.class_uid === undefined) {
      const open = c.cls === "door_open";
      if (open === this.doorOpen) return;
      this.doorOpen = open;
    }
    const key = c.cls + "|" + (c.prog ?? "");
    const slot = this.pending.get(key) ?? { cls: c.cls, prog: c.prog, n: 0 };
    slot.n += 1;
    this.pending.set(key, slot);
  }

  closeBar(bar) {
    if (this.ended) return [];
    const out = [];
    // One knock per bar is all the song can play (and the receipt can carry), so every blocked
    // request in a bar becomes one tuple: counts add up, the program is the first one seen.
    let blocked = null;
    for (const s of this.pending.values()) {
      if (s.cls === "blocked") {
        blocked ??= { ...s, n: 0 };
        blocked.n += s.n;
      } else out.push([bar, s.cls, Math.min(MAX_COUNT, s.n)]);
    }
    if (blocked) out.push([bar, "blocked", Math.min(MAX_COUNT, blocked.n), blocked.prog]);
    this.pending.clear();
    if (this.waiting || this.waitTouched) out.push([bar, "waiting", 1]);
    this.waitTouched = false;
    if (this.endAt !== null) {
      out.push([bar, "end", 1]);
      this.ended = true;
    }
    return out.sort(compareTuples);
  }
}

const order = Object.fromEntries(CLASSES.map((c, i) => [c, i]));
export const compareTuples = (a, b) => a[0] - b[0] || order[a[1]] - order[b[1]] || String(a[3] ?? "").localeCompare(String(b[3] ?? ""));

/** Batch: events (in order) -> tuples. t0 defaults to the first event's time. */
export function reduce(events, { barMs = 3000, t0, rules } = {}) {
  const r = new Reducer({ rules });
  const start = t0 ?? events.find((e) => typeof e?.time === "number")?.time ?? 0;
  const barOf = (e) => Math.max(0, Math.floor(((typeof e?.time === "number" ? e.time : start) - start) / barMs));
  const tuples = [];
  let cur = 0;
  for (const e of events) {
    const b = barOf(e);
    while (cur < b) tuples.push(...r.closeBar(cur++));
    r.ingest(e, Math.max(b, cur));
    if (r.endAt !== null) break;
  }
  tuples.push(...r.closeBar(cur));
  return tuples;
}
