// The sealed room behind the everyday chat. The plugin is its door: the everyday chat shows what the
// room's walls refuse, and the owner opens one narrow, time-limited door for one note.
//
// Two reductions, kept apart (see the plugin README):
//   - This file names the program, host and port. That text stays in the owner's own session.
//   - The receipt counts come from room/events.py, which keeps only type, verdict, rule and program.
//
// Nothing here opens a network path of its own: the door rule is added by room/door-open.sh, which
// asks the prover first. The listener, not the network rule, limits accepted notes.
import { isUtf8 } from "node:buffer";
import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { followDenials, type LocalDenial } from "./local.js";
import { checkNote, type GateResult, type Pack, type ReviewIssue } from "./gate.js";
import { receiptLimit, type ModelHosting } from "./hosting.js";

export type Decision = "allow-once" | "allow-always" | "deny" | null;
export type RoomIssue = { id: string; owner: string; title: string; must: string };
export type RoomFile = { name: string; size: number };
const execFileAsync = promisify(execFile);

export type RoomOptions = {
  /** The OpenShell sandbox name, e.g. "tax-room". */
  roomName: string;
  /** Absolute path of the room scripts (the Gateway runs a copy of the plugin folder, so never relative). */
  roomDir: string;
  /** The room's Control UI port. */
  uiPort: number;
  /** The port the door listens on, on the host's loopback. */
  doorPort: number;
  /** Where a released note is written. */
  outboxDir: string;
  /** Where the room's model runs. The receipt says what this means for prompt text. */
  modelHosting?: ModelHosting;
  /** Absolute path of the reference pack; the gate reads only its figures.json. */
  packDir: string;
  /** Post a line in the owner's own session. */
  say: (text: string) => Promise<void>;
  /** Host workspace seeded into the SSH sandbox workspace (for read-tool roots). */
  workspaceDir?: () => string;
};

export type RoomEvent = { time: number; kind: string; disposition?: string; rule?: string; program?: string; state?: string };

const DOOR_MINUTES = 3;

// The door's host as the room sees it, and the port it is knocked on.
const DOOR_HOST = "host.openshell.internal";
const apiWarn = (what: string, e: unknown) => console.error(`silent-night: ${what}: ${(e as Error).message}`);


export class Room {
  state: "closed" | "opening" | "open" = "closed";
  /** The everyday session that opened the room. Refusals and cards go there. */
  sessionKey: string | null = null;
  openedAt = 0;
  notesOut = 0;
  events: RoomEvent[] = [];
  private follower: ChildProcess | null = null;
  private eventFeed: ChildProcess | null = null;
  private listener: Server | null = null;
  private doorTimer: NodeJS.Timeout | null = null;
  private doorAsked = false;
  private eventError: string | null = null;
  private note: { buf: Buffer; sha256: string; size: number; approved: boolean } | null = null;
  private gate: GateResult | null = null;
  private preflight: string | null = null;
  private docsDir: string | null = null;
  private issues: RoomIssue[] | null = null;
  private issuesDirty = true;
  private issuesError: string | null = null;
  private files: RoomFile[] = [];
  private filesDirty = true;
  private refreshing: Promise<void> | null = null;
  private lastNote: { size: number; sha256: string } | null = null;
  private noteIds: string[] = [];
  private hostModelCalls = 0;

  constructor(private readonly opts: RoomOptions) {}

  /** A room opened by the plugin (button/fallback) runs tools-only over SSH from the host room agent. */
  private stateDir() {
    return this.opts.roomName === "silent-room" ? "/dev/shm/silent-night-room" : `/dev/shm/silent-night-room-${this.opts.roomName}`;
  }

  private sshTarget() {
    const file = path.join(this.stateDir(), "ssh_config");
    const m = /^\s*Host\s+(\S+)/m.exec(readFileSync(file, "utf8"));
    if (!m?.[1]) throw new Error("the room SSH config names no host");
    return { file, host: m[1] };
  }

  /** Run one command inside the sealed sandbox without passing content in arguments. */
  private async runSsh(command: string): Promise<{ code: number; out: string; stdout: string }> {
    const { file, host } = this.sshTarget();
    try {
      const { stdout, stderr } = await execFileAsync("ssh", ["-F", file, "-T", host, command], { timeout: 60_000, maxBuffer: 8e6 });
      return { code: 0, out: String(stdout ?? "") + String(stderr ?? ""), stdout: String(stdout ?? "") };
    } catch (e) {
      const err = e as { code?: unknown; stdout?: unknown; stderr?: unknown; message?: string };
      const stdout = String(err.stdout ?? "");
      return {
        code: typeof err.code === "number" ? err.code : 1,
        out: stdout + String(err.stderr ?? "") + (err.stdout || err.stderr ? "" : String(err.message ?? "")),
        stdout,
      };
    }
  }

  /** The deterministic finder inside the sandbox, on the real /sandbox/docs read-only files. */
  async recomputeIssues(): Promise<RoomIssue[]> {
    const r = await this.runSsh("python3 /sandbox/calc/review.py --docs /sandbox/docs --figures /sandbox/pack/figures.json --stdout");
    if (r.code !== 0) throw new Error((r.out.trim().split("\n").pop() || "issue finder failed").slice(0, 200));
    const parsed: unknown = JSON.parse(r.stdout);
    if (!Array.isArray(parsed)) throw new Error("issue finder returned a non-list");
    return parsed.map((item) => {
      const o = item as { id?: unknown; owner?: unknown; title?: unknown; facts?: unknown };
      const facts = Array.isArray(o.facts) ? o.facts.map(String) : [];
      const mustFact = facts.find((f) => /^Must mention:/i.test(f.trim())) ?? "";
      return {
        id: String(o.id ?? ""),
        owner: String(o.owner ?? ""),
        title: String(o.title ?? ""),
        must: mustFact.replace(/^Must mention:\s*/i, "").trim(),
      };
    }).filter((i) => /^I\d+$/.test(i.id) && i.title);
  }

  async listFiles(): Promise<RoomFile[]> {
    const r = await this.runSsh("find /sandbox/docs -maxdepth 1 -type f -printf '%f\\t%s\\n' | sort");
    if (r.code === 0) {
      return r.stdout.split("\n").map((l) => l.split("\t")).filter((p) => p.length === 2 && p[0])
        .map(([name, size]) => ({ name: name!, size: Number(size) || 0 }));
    }
    if (this.docsDir) {
      try {
        return readdirSync(this.docsDir).filter((n) => statSync(path.join(this.docsDir!, n)).isFile())
          .sort().map((name) => ({ name, size: statSync(path.join(this.docsDir!, name)).size }));
      } catch { /* fall through */ }
    }
    return [];
  }

  /** Drop-zone upload: host RAM temp file -> root-owned read-only file on the sandbox's tmpfs /sandbox/docs. */
  async upload(name: string, data: Buffer): Promise<{ files: RoomFile[] }> {
    if (!(await this.alive())) throw new Error("The room is not open.");
    const safe = path.basename(name).replace(/[^A-Za-z0-9._ -]/g, "_").replace(/^\.+/, "").trim();
    if (!safe) throw new Error("A document needs a file name.");
    if (data.length > 8 * 1024 * 1024) throw new Error(`${safe} is larger than 8 MB.`);
    const ps = await execFileAsync("docker", ["ps", "--format", "{{.Names}}"], { timeout: 10_000 });
    const container = String(ps.stdout).split("\n").map((s) => s.trim())
      .find((n) => n.startsWith(`openshell-default--${this.opts.roomName}-`) && !n.includes("supervisor"));
    if (!container) throw new Error("The room's sandbox container was not found.");
    const target = `/sandbox/docs/${safe}`;
    // No host sudo: write the bytes through a root process inside the container, straight into the tmpfs.
    await new Promise<void>((ok, fail) => {
      const p = spawn("docker", [
        "exec", "-i", "-u", "0", container, "sh", "-c",
        `cat > "$1" && chown root:root "$1" && chmod 444 "$1"`, "sh", target,
      ], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (c: Buffer) => { err += c.toString(); });
      p.on("error", fail);
      p.on("close", (code) => code === 0 ? ok() : fail(new Error(err.trim().slice(0, 200) || `docker exec exited ${code}`)));
      p.stdin.end(data);
    });
    this.filesDirty = true;
    this.issuesDirty = true;
    await this.refreshCached();
    return { files: [...this.files] };
  }

  private async refreshCached() {
    if (this.state !== "open") return;
    if (this.refreshing) { await this.refreshing; return; }
    this.refreshing = (async () => {
      if (this.filesDirty) {
        try { this.files = await this.listFiles(); this.filesDirty = false; } catch { /* keep previous list */ }
      }
      if (this.issuesDirty) {
        try {
          this.issues = await this.recomputeIssues();
          this.issuesError = null;
          this.issuesDirty = false;
        } catch (e) {
          this.issuesError = (e as Error).message.slice(0, 200);
        }
      }
    })().finally(() => { this.refreshing = null; });
    await this.refreshing;
  }

  noteModelCall() { this.hostModelCalls++; }

  async stateSnapshot() {
    await this.refreshCached();
    const gate = this.gate;
    return {
      state: this.state,
      roomName: this.opts.roomName,
      sessionKey: this.sessionKey,
      openedAt: this.openedAt,
      notesOut: this.notesOut,
      preflight: this.preflight,
      events: this.events.slice(-300),
      issues: this.issues ?? [],
      issuesError: this.issuesError,
      files: this.files,
      gate,
      note: this.note ? { size: this.note.size, sha256: this.note.sha256 } : null,
      lastNote: this.lastNote,
      noteIds: this.noteIds,
      modelCalls: this.hostModelCalls + this.events.filter((e) => e.kind === "net" && e.disposition === "allowed" && e.rule === "local_model").length,
    };
  }

  private async script(name: string, args: string[] = [], env: Record<string, string> = {}) {
    return new Promise<{ code: number; out: string }>((res) =>
      execFile("bash", [path.join(this.opts.roomDir, name), ...args], {
        env: { ...process.env, SILENT_NIGHT_ROOM: this.opts.roomName, ...env },
        timeout: 600_000,
        maxBuffer: 8e6,
      }, (e, o, er) => res({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, out: String(o ?? "") + String(er ?? "") })));
  }

  /**
   * Is the room really there? The plugin's own flag can go stale (the Gateway restarts, the room is
   * closed by hand), so the sandbox list is the truth.
   */
  private async alive(): Promise<boolean> {
    const r = await this.script("status.sh");
    return /sandbox ready:\s+yes/.test(r.out);
  }

  /** Run the host pre-flight check (no root, changes nothing). */
  private async runPreflight(mode: "--receipt" | "--fixes" = "--receipt"): Promise<string> {
    const r = await this.script("preflight.sh", [this.opts.roomName, mode]);
    const out = r.out.trim();
    if (!out) {
      return mode === "--receipt"
        ? "Pre-flight check: Sealed with warnings.\n- Warning: pre-flight check returned no output."
        : "Room pre-flight check: Sealed with warnings.\n- Warning: pre-flight check returned no output.";
    }
    return out;
  }

  /** `/room check`: the same check with a copy-paste fix for each warning. */
  async check(): Promise<string> {
    return await this.runPreflight("--fixes");
  }

  /**
   * Open the room. The documents folder becomes /sandbox/docs, the reference pack /sandbox/pack and
   * the calculator /sandbox/calc, all read-only and in RAM. The skills go into the room's workspace.
   *
   * The room takes about a minute to open, so the work runs in the background: the caller is told at
   * once, and the room's own line is posted here when it is up.
   */
  async open(opts: { docs: string; pack: string; calc: string; skills: string[]; sessionKey: string }) {
    this.docsDir = opts.docs;
    if (await this.alive()) {
      // The room is already up (maybe the Gateway restarted, or the owner opened it by hand): attach
      // to it and say how to reach it, so the refusals and the receipt still work.
      this.state = "open";
      this.sessionKey = opts.sessionKey;
      if (!this.openedAt) { this.openedAt = Date.now(); this.notesOut = 0; }
      if (!this.preflight) this.preflight = await this.runPreflight();
      if (!this.follower) { this.eventError = null; this.followRefusals(); this.followEvents(); }
      await this.opts.say(this.reachMessage(opts.docs));
      return { message: "The room was already open. Here is how to reach it." };
    }
    this.state = "opening";
    this.sessionKey = opts.sessionKey;
    void this.openInBackground(opts);
    return { message: "Opening the room. It takes about a minute; I will post here when it is up." };
  }

  private async openInBackground(opts: { docs: string; pack: string; calc: string; skills: string[]; sessionKey: string }) {
    const env = {
      SILENT_NIGHT_PACK_DIR: opts.pack,
      SILENT_NIGHT_CALC_DIR: opts.calc,
      SILENT_NIGHT_SKILL_DIRS: opts.skills.join(":"),
      SILENT_NIGHT_UI_PORT: String(this.opts.uiPort),
    };
    const r = await this.script("up.sh", [opts.docs], env);
    if (r.code !== 0) {
      this.state = "closed";
      const why = r.out.trim().split("\n").filter(Boolean).pop() ?? "the room did not open";
      await this.opts.say(`The room did not open: ${why}`);
      return;
    }
    this.stageReadableWorkspace(opts.docs, opts.calc);
    this.preflight = await this.runPreflight();
    this.state = "open";
    this.openedAt = Date.now();
    this.events = [];
    this.notesOut = 0;   // the counter belongs to this room, not to the plugin's life
    this.eventError = null;
    this.gate = null;
    this.followRefusals();
    this.followEvents();
    await this.opts.say(this.reachMessage(opts.docs));
  }

  /**
   * Open the room for the native Control UI view and wait until its tmpfs docs/pack/calc are staged.
   * The host room agent reaches this sandbox through OpenClaw's SSH backend (room/ssh.sh).
   */
  /** Stage documents, calculator and skill references inside the SSH workspace root so OpenClaw's read tool and `python3 -m calc` work. */
  private stageReadableWorkspace(docs: string, calc?: string) {
    const ws = this.opts.workspaceDir?.();
    if (!ws) return;
    try {
      const dstDocs = path.join(ws, "docs");
      rmSync(dstDocs, { recursive: true, force: true });
      mkdirSync(dstDocs, { recursive: true });
      cpSync(docs, dstDocs, { recursive: true, dereference: true });
      if (calc && existsSync(calc)) {
        const dstCalc = path.join(ws, "calc");
        rmSync(dstCalc, { recursive: true, force: true });
        mkdirSync(dstCalc, { recursive: true });
        cpSync(calc, dstCalc, { recursive: true, dereference: true });
      }
      const srcSkills = path.join(ws, "skills");
      const skillRoot = path.join(ws, ".openclaw", "sandbox-skills");
      const dstSkills = path.join(skillRoot, "skills");
      rmSync(skillRoot, { recursive: true, force: true });
      mkdirSync(dstSkills, { recursive: true });
      try { if (statSync(srcSkills).isDirectory()) cpSync(srcSkills, dstSkills, { recursive: true }); } catch { /* no workspace skills */ }
    } catch (e) {
      apiWarn("could not stage read-only workspace copies", e);
    }
  }

  /** Remove the workspace copies staged for the read tool; the originals stay wherever the owner keeps them. */
  private unstageReadableWorkspace() {
    const ws = this.opts.workspaceDir?.();
    if (!ws) return;
    try {
      rmSync(path.join(ws, "docs"), { recursive: true, force: true });
      rmSync(path.join(ws, "calc"), { recursive: true, force: true });
      rmSync(path.join(ws, ".openclaw", "sandbox-skills"), { recursive: true, force: true });
    } catch { /* best effort */ }
  }

  async openNow(opts: { docs: string; pack: string; calc: string; skills: string[]; sessionKey: string }) {
    this.docsDir = opts.docs;
    if (await this.alive()) {
      this.state = "open";
      this.sessionKey = opts.sessionKey;
      if (!this.openedAt) this.openedAt = Date.now();
      if (!this.preflight) this.preflight = await this.runPreflight();
      if (!this.follower) { this.eventError = null; this.followRefusals(); this.followEvents(); }
      this.stageReadableWorkspace(opts.docs, opts.calc);
      this.filesDirty = true;
      this.issuesDirty = true;
      await this.refreshCached();
      return { message: "The room was already open." };
    }
    this.state = "opening";
    this.sessionKey = opts.sessionKey;
    const env = {
      SILENT_NIGHT_PACK_DIR: opts.pack,
      SILENT_NIGHT_CALC_DIR: opts.calc,
      SILENT_NIGHT_SKILL_DIRS: opts.skills.join(":"),
      SILENT_NIGHT_UI_PORT: String(this.opts.uiPort),
      SILENT_NIGHT_TOOL_ONLY: "1",
    };
    const r = await this.script("up.sh", [opts.docs, "--tool-only"], env);
    if (r.code !== 0) {
      this.state = "closed";
      const why = r.out.trim().split("\n").filter(Boolean).pop() ?? "the room did not open";
      throw new Error(why.slice(0, 300));
    }
    this.stageReadableWorkspace(opts.docs, opts.calc);
    this.preflight = await this.runPreflight();
    this.state = "open";
    this.openedAt = Date.now();
    this.events = [];
    this.notesOut = 0;
    this.eventError = null;
    this.gate = null;
    this.lastNote = null;
    this.noteIds = [];
    this.issues = null;
    this.issuesDirty = true;
    this.issuesError = null;
    this.files = [];
    this.filesDirty = true;
    this.hostModelCalls = 0;
    this.followRefusals();
    this.followEvents();
    await this.refreshCached();
    return { message: "Private room opened." };
  }

  /** How the owner reaches the room's own chat screen. The room's token is never printed here. */
  private reachMessage(docs: string) {
    const tokenFile = `/dev/shm/silent-night-room-${this.opts.roomName}/token`;
    return [
      `The room is open (${this.opts.roomName}). Its documents are ${docs}, read-only in the sandbox.`,
      `Its chat screen: forward port ${this.opts.uiPort} from this machine, then open http://127.0.0.1:${this.opts.uiPort}/ in your browser.`,
      `The token is not in this chat: read it yourself with \`cat ${tokenFile}\` and put it after #token= in the URL.`,
      "The room's session keeps nothing: switch on Incognito before the first message in that window.",
      ...(this.preflight ? [this.preflight.split("\n")[0]!] : []),
      "When you want the door open for one note, say: open the room's door for one note.",
    ].join("\n");
  }

  /** Follow the room's sandbox log and report every refusal in the owner's own session. */
  private followRefusals() {
    this.follower = followDenials(this.opts.roomName, (d) => void this.reportRefusal(d));
  }

  private async reportRefusal(d: LocalDenial) {
    if (!this.sessionKey) return;
    await this.opts.say(`Sandbox: ${d.program} tried to reach ${d.host}:${d.port}. The room refused it.`);
  }

  /** Follow the room's reduced event stream: this is the list the receipt is hashed from. */
  private followEvents() {
    const child = spawn("bash", [path.join(this.opts.roomDir, "events.sh"), this.opts.roomName, "--from-start"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, SILENT_NIGHT_ROOM: this.opts.roomName },
    });
    this.eventFeed = child;
    let buf = "", err = "";
    child.stdout.on("data", (c: Buffer) => {
      buf += c.toString();
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const l of lines) {
        if (!l.trim()) continue;
        try { this.events.push(JSON.parse(l) as RoomEvent); } catch { /* not an event */ }
      }
    });
    child.stderr?.on("data", (c: Buffer) => { err += c.toString(); });
    child.on("exit", (code, signal) => {
      // An intentional stop (closeInBackground detaches eventFeed before killing it) is not an
      // error. A feed that dies while it is still the current one is: report its real status.
      if (this.eventFeed !== child) return;
      this.eventFeed = null;
      const status = code !== null ? `exited with code ${code}` : signal ? `stopped by signal ${signal}` : "exited";
      const detail = err.trim() ? `: ${err.trim()}` : "";
      this.eventError = `event feed ${status}${detail}`;
    });
  }

  /**
   * The owner asked for the door. The card comes from the tool call the agent makes, and an agent
   * turn only carries an approval surface when the owner started it, so the owner is told the words
   * to use and the agent finds the tool from the question.
   */
  async door(sessionKey: string) {
    if (!(await this.alive())) return { message: "There is no room open. Use /room open first." };
    if (this.doorAsked) return { message: "The door card is already waiting for an answer." };
    this.doorAsked = true;
    setTimeout(() => { this.doorAsked = false; }, 240_000).unref();
    return { message: "Asking for the door. Say: open the room's door for one note." };
  }

  /** The owner asked about the waiting note; the card comes from the tool call the agent makes. */
  async release(sessionKey: string) {
    if (!this.note) return { message: "There is no note waiting." };
    return { message: "Asking about the waiting note. Say: release the waiting note." };
  }

  /** Open the door for real: the listener first, then the rule the prover allows. */
  async openDoor(): Promise<{ ok: boolean; message: string }> {
    if (this.listener || this.note) return { ok: false, message: "A door or note is already pending." };
    try {
      await this.listen();
    } catch (e) {
      await this.stopListener();
      const why = `the door could not listen on port ${this.opts.doorPort}: ${(e as Error).message}`;
      await this.opts.say(`Sandbox: ${why}.`);
      return { ok: false, message: `Sandbox: ${why}.` };
    }
    const opening = this.listener;
    const r = await this.script("door-open.sh", [String(this.opts.doorPort)]);
    if (!opening || opening !== this.listener) {
      if (r.code === 0) await this.closeDoorRule();
      return { ok: false, message: "Opening cancelled." };
    }
    if (r.code !== 0) {
      const why = r.out.trim().split("\n").filter(Boolean).pop() ?? "the prover refused the door";
      await this.stopListener();
      const line = `Sandbox: the door stayed shut: ${why}`;
      await this.opts.say(line);
      return { ok: false, message: line };
    }
    this.doorTimer = setTimeout(() => void this.closeDoor("the door closed after three minutes"), DOOR_MINUTES * 60_000);
    this.doorTimer.unref();
    const line = `Sandbox: the door is open for one note, up to ${DOOR_MINUTES} minutes.`;
    await this.opts.say(line);
    return { ok: true, message: line };
  }

  /** The one-note listener. It holds the note in memory; the text never touches the disk here. */
  private listen(): Promise<void> {
    return new Promise((ok, fail) => {
      const server = createServer((req, res) => {
        if (req.method !== "POST" || req.url !== "/note" || this.listener !== server || !this.doorTimer || this.note) {
          res.writeHead(403, { "connection": "close" }).end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on("data", (c) => chunks.push(c as Buffer));
        req.on("end", () => {
          void (async () => {
            const buf = Buffer.concat(chunks);
            if (!isUtf8(buf)) {
              res.writeHead(422, { "content-type": "text/plain" }).end("The note must be UTF-8 text.");
              return;
            }
            // The deterministic gate runs before a note is accepted. If it fails, the note stays
            // outside: the sender gets the failure list, and the door remains open until its timer
            // for a corrected note.
            const gate = await this.runGate(buf);
            // Another request can win or the room can close while the finder runs.
            if (this.listener !== server || !this.doorTimer || this.note) {
              res.writeHead(403, { "connection": "close" }).end();
              return;
            }
            const sha256 = createHash("sha256").update(buf).digest("hex");
            this.lastNote = { size: buf.length, sha256 };
            if (!gate.ok) {
              this.gate = gate;
              const lines = gate.failures.map((f) => `- ${f}`).join("\n");
              const failure = `Sandbox: review gate failed (${gate.passed}/${gate.total} checks passed). The note was not accepted; fix it and send it again while the door stays open.\n${lines}\n`;
              res.writeHead(422, { "content-type": "text/plain" }).end(failure);
              void this.opts.say(failure.trim());
              return;
            }
            res.writeHead(200, { "content-type": "text/plain" }).end(`sha256=${sha256} size=${buf.length}\n`);
            this.noteIds = [...new Set(buf.toString("utf8").match(/\bI\d+\b/g) ?? [])];
            this.gate = gate;
            this.note = { buf, sha256, size: buf.length, approved: false };
            void this.onNote({ buf, sha256, size: buf.length });
          })().catch((e) => {
            if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
            res.end(`gate error: ${(e as Error).message.slice(0, 160)}\n`);
          });
        });
      });
      this.listener = server;
      server.on("error", fail);
      server.listen(this.opts.doorPort, "127.0.0.1", () => ok());
    });
  }

  private async stopListener() {
    const s = this.listener;
    this.listener = null;
    if (s) await new Promise<void>((ok) => { s.close(() => ok()); s.closeAllConnections?.(); });
  }

  /**
   * The deterministic review gate reads the note, the pack's figures.json, and recomputes
   * the issue list from the original documents folder; it never trusts the room's copy of
   * issues.json. The seven checks are fixed rules.
   */
  private async runGate(buf: Buffer): Promise<GateResult> {
    try {
      const figures = path.join(this.opts.packDir, "figures.json");
      const pack = JSON.parse(readFileSync(figures, "utf8")) as Pack;
      let issues: ReviewIssue[] | null = null;
      let coverageError = "";
      try {
        // Prefer the sandbox's own read-only docs through SSH, so drop-zone uploads are included
        // and no document text is read on the host for coverage.
        issues = await this.recomputeIssues();
      } catch (sshError) {
        try {
          if (!this.docsDir) throw sshError;
          const reviewScript = path.resolve(this.opts.packDir, "..", "calc", "review.py");
          const out = execFileSync(
            "python3",
            [reviewScript, "--docs", this.docsDir, "--figures", figures, "--stdout"],
            { encoding: "utf8", timeout: 30_000, maxBuffer: 4_000_000 },
          );
          const parsed: unknown = JSON.parse(out);
          if (!Array.isArray(parsed)) throw new Error("finder output is not a JSON list");
          const list = parsed.map((item) => ({
            id: String((item as { id?: unknown }).id ?? ""),
            title: String((item as { title?: unknown }).title ?? ""),
            owner: String((item as { owner?: unknown }).owner ?? ""),
          }));
          if (list.some((issue) => !/^I\d+$/.test(issue.id) || !issue.title.trim())) {
            throw new Error("finder returned an invalid issue");
          }
          issues = list;
        } catch (e) {
          coverageError = (e as Error).message.replace(/\s+/g, " ").trim();
        }
      }
      return checkNote(buf.toString("utf8"), pack, issues, coverageError);
    } catch (e) {
      return {
        ok: false, passed: 0, total: 7,
        failures: [`Gate could not read pack/figures.json: ${(e as Error).message.slice(0, 120)}`],
        checks: Array.from({ length: 7 }, (_, i) => ({ ok: false, failures: i === 0 ? [`Gate could not read pack/figures.json: ${(e as Error).message.slice(0, 120)}`] : ["Gate stopped before this check."] })),
      };
    }
  }

  /** The gate result for the waiting note, if one has been received. */
  gateResult(): GateResult | null {
    return this.gate;
  }

  /** An accepted note crossed: the door closes, and the owner is asked about the note. */
  private async onNote(n: { buf: Buffer; sha256: string; size: number }) {
    const gate = this.gate;
    if (!gate?.ok) return;
    if (this.doorTimer) { clearTimeout(this.doorTimer); this.doorTimer = null; }
    const closed = await this.closeDoorRule();
    await this.stopListener();
    if (!closed) await this.opts.say("Sandbox: the listener stopped but rule removal failed. Check /wall.");
    if (this.note?.buf === n.buf) await this.opts.say(`Sandbox: one note is waiting: ${n.size} bytes, sha256 ${n.sha256}. Checks: ${gate.passed}/${gate.total} passed. Say: release the waiting note.`);
  }

  /** Where this released note goes without overwriting an earlier one. */
  outboxTarget(sha256: string): string {
    let target = path.join(this.opts.outboxDir, `${sha256}.bin`);
    for (let i = 1; existsSync(target); i++) target = path.join(this.opts.outboxDir, `${sha256}-${i}.bin`);
    return target;
  }

  /** The owner allowed the note: write it to the outbox. */
  async releaseNote(): Promise<{ ok: boolean; message: string }> {
    const n = this.note;
    if (!n) return { ok: false, message: "There is no note waiting." };
    if (!n.approved) return { ok: false, message: "This note needs its own approval." };
    if (!this.gate?.ok) return { ok: false, message: "The review gate did not pass; the note cannot be released." };
    n.approved = false;
    mkdirSync(this.opts.outboxDir, { recursive: true });
    const target = this.outboxTarget(n.sha256);
    writeFileSync(target, n.buf, { mode: 0o600, flag: "wx" });
    this.notesOut++;
    this.note = null;
    this.gate = null;
    const line = `One note released (${n.size} bytes, sha256 ${n.sha256}) to ${target}.`;
    await this.opts.say(`Sandbox: ${line}`);
    return { ok: true, message: line };
  }

  /** The owner refused the note: drop it. */
  async dropNote(): Promise<{ ok: boolean; message: string }> {
    const n = this.note;
    if (!n) return { ok: false, message: "There is no note waiting." };
    n.buf.fill(0);
    this.note = null;
    this.gate = null;
    const line = `One note dropped (${n.size} bytes, sha256 ${n.sha256}).`;
    await this.opts.say(`Sandbox: ${line}`);
    return { ok: true, message: line };
  }

  /** A late decision must not save or discard a replacement, even with identical bytes. */
  waitingNote() {
    const n = this.note;
    if (!n) return null;
    return { size: n.size, sha256: n.sha256, onResolution: (decision: string) => {
      if (this.note !== n) return;
      if (decision === "allow-once") n.approved = true;
      else void this.dropNote();
    } };
  }

  /** Remove the door rule. */
  private async closeDoorRule() {
    const r = await this.script("door-close.sh");
    return r.code === 0;
  }

  private async closeDoor(why: string) {
    if (!this.listener) return;
    if (this.doorTimer) { clearTimeout(this.doorTimer); this.doorTimer = null; }
    const ok = await this.closeDoorRule();
    await this.stopListener();
    await this.opts.say(`Sandbox: ${why}${ok ? "" : " (the rule could not be removed; check /wall)"}.`);
  }

  /** Close the room and write the receipt. The receipt is posted in the owner's chat. */
  async close() {
    if (this.state === "closed" && !(await this.alive())) return { message: "There is no room open." };
    void this.closeInBackground();
    return { message: "Closing the room. The receipt will be posted here." };
  }

  /** UI close path: tear down the room, then delete the chat and show the returned receipt on the certificate. */
  async closeNow(): Promise<{ ok: boolean; receipt: string; message: string }> {
    if (this.state === "closed" && !(await this.alive())) return { ok: true, receipt: "", message: "There is no room open." };
    this.follower?.kill();
    const feed = this.eventFeed;
    this.eventFeed = null;
    feed?.kill();
    this.follower = null;
    if (this.doorTimer) { clearTimeout(this.doorTimer); this.doorTimer = null; }
    await this.closeDoorRule();
    await this.stopListener();
    if (this.note) { this.note.buf.fill(0); this.note = null; }
    const r = await this.script("down.sh");
    this.unstageReadableWorkspace();
    const transport = await this.transportLine();
    const receipt = this.receipt(this.preflight, transport);
    this.state = "closed";
    this.sessionKey = null;
    this.docsDir = null;
    this.issues = null;
    this.files = [];
    this.gate = null;
    this.lastNote = null;
    this.noteIds = [];
    const ok = r.code === 0;
    return { ok, receipt, message: receipt + (ok ? "" : " The room did not close cleanly; check /wall.") };
  }

  private async transportLine(): Promise<string> {
    const r = await this.script("transport.sh");
    return r.out.split("\n").map((l) => l.trim()).find((l) => l.startsWith("Transport:")) ?? "Transport: unavailable.";
  }

  private async closeInBackground() {
    this.follower?.kill();
    const feed = this.eventFeed;
    this.eventFeed = null; // detach first: the exit handler must ignore this intentional stop
    feed?.kill();
    this.follower = null;
    if (this.doorTimer) { clearTimeout(this.doorTimer); this.doorTimer = null; }
    await this.closeDoorRule();
    await this.stopListener();
    if (this.note) { this.note.buf.fill(0); this.note = null; }
    this.gate = null;
    const r = await this.script("down.sh");
    this.unstageReadableWorkspace();
    const transport = await this.transportLine();
    const receipt = this.receipt(this.preflight, transport);
    this.state = "closed";
    const line = receipt + (r.code === 0 ? "" : " The room did not close cleanly; check /wall.");
    // the receipt goes to the session that opened the room, so it is posted before the session is cleared
    await this.opts.say(line);
    this.sessionKey = null;
    this.docsDir = null;
  }

  /**
   * The receipt: counts of model calls, refusals by program, notes out, minutes open, and the
   * SHA-256 of the event list. The event list is the reduced one: type, verdict, rule, program.
   * The pre-flight result was captured at /room open; the transport line reads sshd's version and
   * offered kex order without changing its config.
   */
  receipt(preflight: string | null = null, transport = "Transport: not recorded."): string {
    const list = [...this.events].sort((a, b) => a.time - b.time);
    const canonical = JSON.stringify(list);
    const sha = createHash("sha256").update(canonical).digest("hex");
    const modelCalls = this.hostModelCalls + list.filter((e) => e.kind === "net" && e.disposition === "allowed" && e.rule === "local_model").length;
    const refusals = new Map<string, number>();
    for (const e of list) if (e.kind === "net" && e.disposition === "denied") refusals.set(e.program ?? "other", (refusals.get(e.program ?? "other") ?? 0) + 1);
    const byProgram = [...refusals.entries()].map(([p, n]) => `${p} ${n}`).join(", ") || "none";
    const minutes = this.openedAt ? ((Date.now() - this.openedAt) / 60000).toFixed(1) : "0.0";
    const feed = this.eventError ? ` Event feed: ${this.eventError.trim().slice(0, 120)}.` : "";
    return [
      `Room closed. Model calls: ${modelCalls}.`,
      `Refusals by program: ${byProgram}.`,
      `Notes out: ${this.notesOut}.`,
      `Minutes open: ${minutes}.`,
      `Event list SHA-256: ${sha}.${feed}`,
      ...(preflight ? preflight.split("\n") : ["Pre-flight check: not run."]),
      receiptLimit(this.opts.modelHosting ?? "local"),
      transport,
    ].join("\n");
  }

  /** Wait for the next note (kept for callers that poll). */
  async waitForNote(timeoutMs: number): Promise<{ buf: Buffer; sha256: string; size: number } | null> {
    if (this.note) return this.note;
    return new Promise((ok) => {
      const t = setTimeout(() => ok(null), timeoutMs);
      t.unref();
    });
  }
}
export const defaultOutbox = () => path.join(homedir(), "SilentNight", "outbox");
export const doorHost = DOOR_HOST;
