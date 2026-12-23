// Renders the room's Control UI without a sandbox.
//
// The room view is a plain DOM tree built by the plugin's Control UI module,
// so it can be mounted against a stub host and screenshotted. This is how the
// wording of the room (which model, where it runs, what the certificate says)
// is checked without opening a sandbox.
//
// Usage: node plugin/tools/room_ui_states.mjs [--out DIR] [--hosted] [--local]
//
// The stub answers the plugin's gateway methods with fixed data: an open room,
// two models, a full issue list, a gate that passed 7 of 7, and a refusal in
// the sign-in log. Nothing here talks to a Gateway, a model or a sandbox.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const OUT = opt("out", join(process.cwd(), ".amp/in/room-ui-states"));
const MODE = args.includes("--local") ? "local" : "hosted";

const repoRoot = join(fileURLToPath(new URL("../..", import.meta.url)));
const manifest = JSON.parse(
  await import("node:fs").then((fs) => fs.readFileSync(join(repoRoot, "plugin/silent-night/openclaw.plugin.json"), "utf8")),
);
const bundlePath = join(repoRoot, "plugin/silent-night", manifest.controlUi.entry);

const ISSUES = [
  ["I1", "CPA", "401(k) contribution deadline"],
  ["I2", "CPA", "Both spouses eligible for a 401(k)"],
  ["I3", "CPA", "Catch-up contributions are age 50+"],
  ["I4", "Attorney", "Contingent beneficiary on the 401(k)"],
  ["I5", "Attorney", "Life insurance beneficiary form"],
  ["I6", "CPA", "Maryland income tax on the rental"],
  ["I7", "CPA", "Rental income on the Maryland return"],
  ["I8", "CPA", "Payroll stub totals for 2026"],
  ["I9", "Attorney", "Maryland estate tax threshold"],
  ["I10", "Attorney", "Who raises the children"],
  ["I11", "Attorney", "Guardian of the property"],
  ["I12", "CPA", "Roth IRA is not a pack figure"],
  ["I13", "CPA", "Account balances at year end"],
  ["I14", "Attorney", "Old 401(k) from the first job"],
  ["I15", "CPA", "December pay stub is missing"],
  ["I16", "Attorney", "Estate documents need review"],
  ["I17", "CPA", "Contribution limit for 2026"],
  ["I18", "Attorney", "Beneficiary forms need updating"],
].map(([id, owner, title]) => ({ id, owner, title, must: "the pack figure for " + id }));

const MODEL_OPTIONS = MODE === "hosted"
  ? [
      { id: "magpie/group/deepseek-v4.1-flash", provider: "magpie", model: "group/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash (hosted via Magpie)", local: true, hosting: "hosted" },
    ]
  : [
      { id: "local-glimmer/muse-glimmer-1.5-q4", provider: "local-glimmer", model: "muse-glimmer-1.5-q4", label: "Muse Glimmer 1.5 30B Q4 (local)", local: true, hosting: "local" },
    ];

const EVENTS = MODE === "hosted"
  ? [
      { time: Date.now() - 90000, kind: "net", disposition: "denied", rule: "other", program: "curl" },
      { time: Date.now() - 30000, kind: "net", disposition: "denied", rule: "other", program: "python3" },
    ]
  : [
      { time: Date.now() - 110000, kind: "net", disposition: "allowed", rule: "local_model", program: "node" },
      { time: Date.now() - 90000, kind: "net", disposition: "denied", rule: "other", program: "curl" },
      { time: Date.now() - 30000, kind: "net", disposition: "denied", rule: "other", program: "python3" },
    ];

const SNAPSHOT = {
  state: "open",
  roomName: "tax-room-video",
  sessionKey: "agent:room:demo",
  openedAt: Date.now() - 120000,
  notesOut: 0,
  preflight: "Pre-flight check: Sealed.",
  events: EVENTS,
  issues: ISSUES,
  files: [
    { name: "questions.md", size: 2048 }, { name: "accounts.csv", size: 512 },
    { name: "estate-documents.md", size: 4096 }, { name: "paystubs-2026-12.csv", size: 1024 },
    { name: "rental-2026.csv", size: 768 }, { name: "beneficiary-forms.md", size: 3072 },
    { name: "README.md", size: 640 },
  ],
  gate: { ok: true, passed: 7, total: 7, failures: [], checks: Array.from({ length: 7 }, () => ({ ok: true, failures: [] })) },
  modelCalls: 6,
};

const LIMIT = MODE === "hosted"
  ? "Limit: the room's memory is covered, but the hosted model provider and the OpenClaw gateway run outside the room; the prompt text went to the provider and left this machine."
  : "Limit: the room's memory is covered, but the local model server and the OpenClaw gateway run outside the room and hold prompt text in their own memory.";

const RECEIPT = [
  "Room closed. Model calls: 6.",
  "Refusals by program: curl 1, python3 1.",
  "Notes out: 1.",
  "Minutes open: 12.4.",
  "Event list SHA-256: 6f1d2c8ab0e5c4f7a9d3b1e0c5f8a2d6b4e9c1a7f3d5b8e2c4a6f9d1b3e5c7a9.",
  "Pre-flight check: Sealed.",
  LIMIT,
  "Transport: OpenSSH_9.6p1; server offers (in order): sntrup761x25519-sha512; post-quantum first (sntrup761x25519-sha512).",
].join("\n");

const state = {
  open: true,
  snapshot: SNAPSHOT,
  model: {
    primary: MODEL_OPTIONS[0].id,
    label: MODEL_OPTIONS[0].label,
    hosting: MODE,
    options: MODEL_OPTIONS,
  },
};

// The stub host is built inside the page, because functions cannot cross a
// JSON boundary. Nothing it answers reaches the network: the state below is
// fixed data. The replacement the plugin registers is kept so the room view
// can be mounted directly.
const stubHostSource = `
  const RECEIPT = ${JSON.stringify(RECEIPT)};
  const state = ${JSON.stringify(state)};
  let replacement = null;
  const host = {
    connection: { canAdmin: true, connected: true },
    ui: {
      showToast: () => {},
      registerAction: () => {},
      registerReplacement: (descriptor) => { replacement = descriptor; host.__replacement = descriptor; },
      selectReplacement: () => {},
      registerNoticeView: () => {},
    },
    request: async (method) => {
      if (method === "silent-night.room.state") return state;
      if (method === "silent-night.room.entry") return { ready: true, incognito: false };
      if (method === "silent-night.room.purge") return { ok: true, removed: 0 };
      if (method === "silent-night.room.close") return { ok: true, message: "closed", receipt: RECEIPT };
      return {};
    },
    sessions: { patch: async () => {}, open: async () => {} },
  };
`;

const bundle = await import(bundlePath);
const plugin = bundle.default;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ["--no-sandbox", "--disable-gpu"],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e.message || e)));

// The plugin's activate() registers a workspace replacement; mount it by hand
// against the stub so the room view renders without a Gateway.
await page.setContent("<!doctype html><html><body><div id=root></div></body></html>");
// The bundle is an ES module with one export. It is injected as a classic
// script with the export rewritten, so the page can load it from a string.
const bundleSource = await (await import("node:fs")).promises.readFile(bundlePath, "utf8");
const asScript = bundleSource.replace(/export\{([^}]*)\}/, (m, names) => {
  const alias = names.split(",").map((part) => part.trim()).filter(Boolean)[0];
  const local = (alias.split(" as ")[0] || alias).trim();
  return `globalThis.__plugin = ${local};`;
});
await page.addScriptTag({ content: asScript });
await page.waitForFunction(() => Boolean(globalThis.__plugin), { timeout: 15000 });

const mounted = await page.evaluate(async (hostSource) => {
  const makeHost = new Function(hostSource + "; return host;");
  const host = makeHost();
  const p = globalThis.__plugin;
  const container = document.getElementById("root");
  p.activate(host);
  const replacement = host.__replacement;
  if (!replacement || !replacement.mount) return "no replacement registered";
  const fakeContext = {
    props: { agentId: "room", sessionKey: "agent:room:demo" },
    host,
    signal: new AbortController().signal,
    mountDefault: () => () => {},
  };
  replacement.mount(container, fakeContext);
  return "mounted";
}, stubHostSource);

await page.waitForTimeout(2500);
await page.screenshot({ path: join(OUT, `room-${MODE}.png`) });

// The certificate: the room is closed the way the owner closes it.
await page.getByRole("button", { name: /close the room/i }).first().click().catch(() => {});
await page.waitForTimeout(3500);
await page.screenshot({ path: join(OUT, `certificate-${MODE}.png`) });

const text = await page.evaluate(() => document.body.innerText);
writeFileSync(join(OUT, `room-${MODE}.txt`), text);
writeFileSync(join(OUT, `room-${MODE}.json`), JSON.stringify({ mode: MODE, mounted, errors }, null, 2));

console.log(JSON.stringify({ mode: MODE, mounted, errors, out: OUT }, null, 2));
await browser.close();
process.exit(errors.length ? 1 : 0);
