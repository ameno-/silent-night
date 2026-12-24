import { defineFeaturePlugin } from "openclaw/plugin-sdk/feature-plugin";
import { getToolPluginMetadata } from "openclaw/plugin-sdk/tool-plugin";
import { contract } from "./contract.js";
import { startWatching } from "./watch.js";
import { followDenials, type LocalDenial } from "./local.js";
import { closeGrant, openGrant, standing, type Grant } from "./grant.js";
import { Room, defaultOutbox } from "./room.js";
import { modelHosting, sealedNotice, type ModelHosting } from "./hosting.js";
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statfsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Two reductions, kept apart. Inside the owner's own session (this file) lines may name host and port: that is
// local.ts. Anything that leaves the session (sound, receipt, phone) may only use the stripped form from watch.ts.
const NOTICE_PREFIX = "Sandbox: ";
const refusedLine = (d: LocalDenial) => `${NOTICE_PREFIX}${d.program} tried to reach ${d.host}:${d.port}. The sandbox refused it.`;
// The one sentence the agent gets, fixed. It names the destination because the agent must be able to ask for it.
const agentLine = (d: LocalDenial) =>
  `The sandbox policy refused ${d.host}:${d.port} for ${d.program}. This is a policy decision, not a network fault, so do not retry or look for another route. ` +
  `If you need it, call sandbox_allow_request with destinations [{ host: "${d.host}", port: ${d.port} }], adding any other refused destinations you will also need; the user may be asked to approve.`;

// Tools that run in the Gateway process, so the sandbox wall never sees them (docs/gateway/sandboxing/what-gets-sandboxed.md).
const HOST_NET_TOOLS = new Set(["github_read", "github_search", "github_publish", "web_fetch", "web_search"]);
const BASE_POLICY = process.env.SILENT_NIGHT_BASE_POLICY ?? "~/.openclaw/policies/deny.yaml";

// The sealed room lives outside the plugin folder, which the Gateway copies, so every path is absolute.
const HOME = os.homedir();
const ROOM_HOME = path.join(HOME, "dev/openclaw-challenge/silent-night/room");
const TAX_ROOM = path.join(HOME, "dev/openclaw-challenge/tax-estate-room");

type ModelOption = { id: string; provider: string; model: string; label: string; local: boolean; hosting: ModelHosting };
const isLocalBase = (baseUrl?: string) => {
  if (!baseUrl) return false;
  try {
    const h = new URL(baseUrl).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h === "0.0.0.0"
      || h.startsWith("172.17.") || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
  } catch { return false; }
};
// The room's picker is built from the Gateway's own config/model policy, never a fixed model name.
// A model served from this machine through a proxy still leaves the machine when the provider is
// hosted, so the room's own setting decides what the badge says.
const roomModelInfo = (config: unknown, hosting: ModelHosting = "local") => {
  const c = (config ?? {}) as any;
  const roomAgent = c?.agents?.entries?.room ?? {};
  const defaults = c?.agents?.defaults ?? {};
  const providers = c?.models?.providers ?? {};
  const rawPrimary = roomAgent?.model?.primary ?? (typeof roomAgent?.model === "string" ? roomAgent.model : undefined)
    ?? defaults?.model?.primary ?? (typeof defaults?.model === "string" ? defaults.model : undefined);
  const primary = typeof rawPrimary === "string" ? rawPrimary : "";
  const allowRaw = roomAgent?.modelPolicy?.allow ?? defaults?.modelPolicy?.allow;
  const allow: string[] = Array.isArray(allowRaw) ? allowRaw.filter((x): x is string => typeof x === "string") : [];
  const refs = allow.length ? allow : (primary ? [primary] : []);
  const options: ModelOption[] = [];
  const add = (ref: string) => {
    const slash = ref.indexOf("/");
    if (slash <= 0) return;
    const provider = ref.slice(0, slash);
    const model = ref.slice(slash + 1);
    const p = providers?.[provider] ?? {};
    const m = Array.isArray(p?.models) ? p.models.find((x: any) => x?.id === model) : undefined;
    const label = typeof m?.name === "string" && m.name.trim() ? m.name.trim() : model;
    if (!options.some((o) => o.id === ref)) options.push({ id: ref, provider, model, label, local: isLocalBase(p?.baseUrl), hosting });
  };
  for (const ref of refs) add(ref);
  if (primary) add(primary);
  const chosen = options.find((o) => o.id === primary) ?? options[0];
  return { primary: chosen?.id ?? primary, label: chosen?.label ?? chosen?.model ?? primary, options, hosting };
};

// The room's no-trace promise needs the room agent's SQLite state and archives on tmpfs. OpenClaw
// supports a per-agent `agentDir`; its sibling `sessions/` directory receives the archive files.
const TMPFS_MAGIC = 0x01021994;
const isMemoryPath = (p: string) => {
  let cur = path.resolve(p);
  while (!existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  try { return statfsSync(cur).type === TMPFS_MAGIC; } catch { return false; }
};

const plugin = defineFeaturePlugin({
  contract,
  name: "Silent Night",
  description: "Shows what the sandbox wall refuses, in the session where it happened, and lets the user open a narrow door.",
  setup(api) {
    let watcher: ReturnType<typeof startWatching> | undefined;
    const lastNotice = new Map<string, number>(); // one line per destination per 30 s: a refused curl retries
    const refused = new Map<string, Map<string, LocalDenial>>(); // sessionKey -> "host:port" -> the denial
    const active = new Map<string, Grant[]>(); // sandbox -> grants currently open
    let serial = 0;
    type Open = { g: Grant; sandbox: string; sessionKey: string; program: string; how: "standing" | "approved"; closesAt: number; timer: ReturnType<typeof setTimeout> };
    const open = new Map<string, Open>(); // rule name -> grant currently open, each with its own timer
    const standingForSession = new Set<string>(); // sessions whose next sandbox_allow_request the standing allowance already covered
    let standingCount = 0;
    const cfg = () => (api.pluginConfig ?? {}) as { holdHostCalls?: boolean; boundaryFile?: string; grantMinutes?: number; roomName?: string; roomIncognito?: boolean; roomUiPort?: number; doorPort?: number; roomDir?: string; roomDocs?: string; roomPack?: string; roomCalc?: string; roomSkills?: string; modelHosting?: string };
    const hosting = modelHosting(cfg().modelHosting);
    const minutes = () => Math.min(60, Math.max(1, Math.floor(cfg().grantMinutes ?? 5)));
    const holdHostCalls = () => cfg().holdHostCalls === true;
    const abs = (p: string) => p.replace(/^~(?=\/|$)/, HOME);

    const say = async (sessionKey: string, text: string, key: string) => {
      const agentId = sessionKey.split(":")[1] ?? "main";
      try {
        const generation = await api.runtime.system.captureSessionGeneration({ agentId, sessionKey });
        if (!generation) return;
        await api.runtime.system.postSessionNotice({ generation, idempotencyKey: key, notice: { type: "wall-refused", text, data: {} } });
      } catch (e) { api.logger.warn(`silent-night: notice failed: ${(e as Error).message.slice(0, 120)}`); }
    };

    // The door and the note are asked for with OpenClaw's own approval card. A plugin cannot raise a
    // card by itself (only bundled plugins may call Gateway methods), and a turn that a plugin
    // injected context or an event started has no approval-capable surface, so the card only works
    // when the owner says something and the agent calls the plugin's tool. The plugin therefore
    // never injects context into the next turn: doing so would take the approval surface away.
    const room = new Room({
      roomName: cfg().roomName ?? "tax-room",
      roomDir: abs(cfg().roomDir ?? ROOM_HOME),
      uiPort: cfg().roomUiPort ?? 18790,
      doorPort: cfg().doorPort ?? 19002,
      outboxDir: defaultOutbox(),
      modelHosting: hosting,
      packDir: abs(cfg().roomPack ?? path.join(TAX_ROOM, "pack")),
      say: async (text) => { if (room.sessionKey) await say(room.sessionKey, text, `silent-night:room:${Date.now()}`); },
      workspaceDir: () => roomAgentInfo(api.config).workspaceDir,
    });
    const roomPaths = (folder?: string) => {
      const docs = folder ? abs(folder) : abs(cfg().roomDocs ?? path.join(TAX_ROOM, "household"));
      const pack = abs(cfg().roomPack ?? path.join(TAX_ROOM, "pack"));
      const calc = abs(cfg().roomCalc ?? path.join(TAX_ROOM, "calc"));
      // the publishable (clean-room) skills; the derived ones under private-derived-skills are never copied
      const skills = (cfg().roomSkills ?? `${path.join(TAX_ROOM, "skills/estate-planning-md")}:${path.join(TAX_ROOM, "skills/year-end-tax-md")}`).split(":").filter(Boolean).map(abs);
      return { docs, pack, calc, skills };
    };
    const sandboxOf = (sessionKey?: string) => (sessionKey ? [...(watcher?.walls.values() ?? [])].find((w) => w.sessionKey === sessionKey) : undefined);

    const roomAgentInfo = (config: unknown) => {
      const c = (config ?? {}) as any;
      const roomAgent = c?.agents?.entries?.room ?? {};
      const rawDir = typeof roomAgent?.agentDir === "string" ? roomAgent.agentDir.trim() : "";
      const stateDir = process.env.OPENCLAW_STATE_DIR?.trim() || path.join(HOME, ".openclaw");
      const defaultRoomRoot = path.join(stateDir, "agents", "room");
      const agentDir = path.resolve(abs(rawDir || path.join(defaultRoomRoot, "agent")));
      const memorySearch = roomAgent?.memory?.search?.enabled ?? c?.memory?.search?.enabled ?? true;
      const workspaceDir = typeof roomAgent?.workspace === "string" && roomAgent.workspace.trim() ? path.resolve(abs(roomAgent.workspace)) : path.join(stateDir, "room-workspace");
      return { stateDir, defaultRoomRoot, agentDir, memorySearch, workspaceDir };
    };
    const roomPrivacyError = (config: unknown): string => {
      if (cfg().roomIncognito === true) return "";
      const { defaultRoomRoot, agentDir, memorySearch } = roomAgentInfo(config);
      const archiveDir = path.join(defaultRoomRoot, "sessions");
      if (!isMemoryPath(agentDir) || !isMemoryPath(archiveDir)) {
        const where = !isMemoryPath(agentDir) ? agentDir : archiveDir;
        return `The room agent's state is on disk (${where}). Make ${defaultRoomRoot} a tmpfs directory (for example symlink it to /dev/shm/silent-night-video/agents/room), set agents.entries.room.agentDir to a tmpfs path such as /dev/shm/silent-night-video/agents/room/agent, and restart the Gateway before opening the room.`;
      }
      if (memorySearch !== false) {
        return "The room agent's memory search is on. Set agents.entries.room.memory.search.enabled=false before opening the room.";
      }
      return "";
    };

    // Count host-side model calls for the room receipt while the room's agent session is active.
    api.on("before_model_request", async (_event, ctx) => {
      if (room.state === "open" && room.sessionKey && ctx.sessionKey === room.sessionKey) room.noteModelCall();
    });

    // /room typed in the built-in chat is a fallback trigger: the native Control UI polls and
    // creates/opens the incognito room session. The call is admin-only, same as incognito create.
    let pendingRoom: { folder?: string } | null = null;
    api.registerGatewayMethod("silent-night.room.trigger.take", async () => {
      const p = pendingRoom;
      pendingRoom = null;
      return { pending: Boolean(p), folder: p?.folder ?? null };
    }, { scope: "operator.admin" });
    api.registerGatewayMethod("silent-night.room.entry", async () => {
      const why = roomPrivacyError(api.config);
      return { incognito: cfg().roomIncognito === true, ready: !why, why };
    }, { scope: "operator.admin" });
    api.registerGatewayMethod("silent-night.room.start", async ({ params }) => {
      const sessionKey = typeof params.sessionKey === "string" ? params.sessionKey : "";
      if (!sessionKey.startsWith("agent:room:")) throw new Error("The private room needs a session on the room agent.");
      if (!cfg().roomIncognito && /(^|:)incognito-/.test(sessionKey)) {
        throw new Error("Incognito room sessions are switched off. Set roomIncognito=true once OpenClaw fixes incognito tool continuation.");
      }
      const privacy = roomPrivacyError(api.config);
      if (privacy) throw new Error(privacy);
      const folder = typeof params.folder === "string" && params.folder.trim() ? params.folder.trim() : undefined;
      const paths = roomPaths(folder);
      const started = await room.openNow({ ...paths, sessionKey });
      const model = roomModelInfo(api.config, hosting);
      await say(sessionKey, "Room opened. Memory is empty. Nothing from the everyday chat came in.", "silent-night:room:opened");
      const opened = await room.stateSnapshot();
      await say(sessionKey, `${sealedNotice(hosting, model.label)} Documents sealed: ${opened.files.length} files, read-only in the sandbox.`, "silent-night:room:sealed");
      return { ok: true, message: started.message, snapshot: await room.stateSnapshot(), model };
    }, { scope: "operator.admin" });
    api.registerGatewayMethod("silent-night.room.state", async () => ({
      open: room.state === "open",
      snapshot: await room.stateSnapshot(),
      model: roomModelInfo(api.config, hosting),
    }), { scope: "operator.admin" });
    api.registerGatewayMethod("silent-night.room.upload", async ({ params }) => {
      const sessionKey = typeof params.sessionKey === "string" ? params.sessionKey : "";
      if (room.sessionKey && sessionKey && sessionKey !== room.sessionKey) throw new Error("This is not the open room's session.");
      const name = typeof params.name === "string" ? params.name : "";
      const b64 = typeof params.dataBase64 === "string" ? params.dataBase64 : "";
      if (!name || !b64) throw new Error("Missing file name or content.");
      const uploaded = await room.upload(name, Buffer.from(b64, "base64"));
      await say(room.sessionKey ?? sessionKey, `Sealed file added read-only: ${name}.`, `silent-night:room:upload:${Date.now()}`);
      return { ok: true, files: uploaded.files, snapshot: await room.stateSnapshot() };
    }, { scope: "operator.admin" });
    api.registerGatewayMethod("silent-night.room.close", async () => {
      const closed = await room.closeNow();
      return closed;
    }, { scope: "operator.admin" });
    // Called after sessions.delete: the room agent's deleted-session archives live on tmpfs with its
    // agentDir, and are removed so a closed room leaves no session artifact there either.
    api.registerGatewayMethod("silent-night.room.purge", async () => {
      if (room.state !== "closed") throw new Error("Close the room before purging its archives.");
      const { defaultRoomRoot, agentDir } = roomAgentInfo(api.config);
      if (path.basename(agentDir) !== "agent") {
        throw new Error("The room agent's directory must end in /agent so its sessions archive directory is separable.");
      }
      const dirs = [...new Set([path.join(defaultRoomRoot, "sessions"), path.join(path.dirname(agentDir), "sessions")])];
      let removed = 0;
      for (const sessionsDir of dirs) {
        if (!isMemoryPath(sessionsDir)) throw new Error(`The room archive directory is not in memory: ${sessionsDir}`);
        if (!existsSync(sessionsDir)) continue;
        for (const name of readdirSync(sessionsDir)) {
          rmSync(path.join(sessionsDir, name), { recursive: true, force: true });
          removed++;
        }
      }
      // OpenClaw's deleted-session archive cleanup leaves the room agent's SQLite file (and the
      // deleted session key/id bytes inside it) on tmpfs. After sessions.delete, remove the whole
      // real tmpfs room directory and recreate it empty; the state-dir symlink stays in place.
      const realRoot = existsSync(defaultRoomRoot) ? realpathSync(defaultRoomRoot) : path.dirname(path.dirname(agentDir));
      if (!isMemoryPath(realRoot)) {
        throw new Error(`The room state directory is not in memory: ${realRoot}`);
      }
      if (realRoot === path.dirname(defaultRoomRoot) || realRoot === agentDir) {
        throw new Error("Refusing to wipe a room root that is not the dedicated room directory.");
      }
      rmSync(realRoot, { recursive: true, force: true });
      mkdirSync(realRoot, { recursive: true, mode: 0o700 });
      return { ok: true, removed, dirs, wiped: realRoot };
    }, { scope: "operator.admin" });

    api.registerService({
      id: "silent-night-wall",
      start() {
        watcher = startWatching(followDenials, async (w, d) => {
          if (!w.sessionKey) return;
          const dest = `${d.host}:${d.port}`;
          (refused.get(w.sessionKey) ?? refused.set(w.sessionKey, new Map()).get(w.sessionKey)!).set(dest, d);
          const key = `${w.sandbox}:${dest}`;
          if (Date.now() - (lastNotice.get(key) ?? 0) < 30000) return;
          lastNotice.set(key, Date.now());
          await say(w.sessionKey, refusedLine(d), `silent-night:${w.sandbox}:${d.time}`);
          const r = await api.session.workflow.steerActiveRun({ sessionKey: w.sessionKey, text: agentLine(d), displayText: "Told the agent the sandbox refused " + dest + ".", idempotencyKey: `silent-night-steer:${key}:${Math.floor(d.time / 30000)}` });
          api.logger.info(`silent-night: steer ${r.steered ? "accepted" : "rejected: " + (r as { reason?: string }).reason}`);
        }, (w) => {
          // The session's sandbox is gone, so its rules are gone with it: drop the timers and the bookkeeping.
          for (const [rule, o] of open) if (o.sandbox === w.sandbox) { clearTimeout(o.timer); open.delete(rule); }
          active.delete(w.sandbox);
        });
      },
      stop() { watcher?.stop(); },
    });

    // Hold the agent's request for the user's approval, naming program, host and port. The tool only runs once approved.
    api.on("before_tool_call", async (event, ctx) => {
      if (event.toolName === "room_door_request") {
        return { requireApproval: { title: "Allow Python to POST a draft to this host?", description: "OpenShell checks the route to /note. The host receives each attempt, including rejected drafts. The plugin requests removal after one accepted note or three minutes.", severity: "warning", allowedDecisions: ["allow-once", "deny"], timeoutMs: 180_000 } };
      }
      if (event.toolName === "room_note_release") {
        const n = room.waitingNote();
        if (!n) return { block: true, blockReason: "There is no note waiting." };
        const gate = room.gateResult();
        if (!gate) return { block: true, blockReason: "The note has not been checked by the review gate yet." };
        if (!gate.ok) {
          const list = gate.failures.map((f) => `- ${f}`).join("\n");
          return { block: true, blockReason: `Review gate blocked the release (${gate.passed}/${gate.total} checks passed):\n${list}` };
        }
        const target = path.basename(room.outboxTarget(n.sha256));
        return {
          requireApproval: {
            title: `Release one note, ${n.size} bytes, sha256 ${n.sha256.slice(0, 8)}... ?`,
            description: `Checks: ${gate.passed}/${gate.total} passed. The room sent one note (${n.size} bytes, sha256 ${n.sha256}). Allow writes it to ~/SilentNight/outbox as ${target}. Deny drops it. The text is not shown here.`,
            severity: "warning",
            allowedDecisions: ["allow-once", "deny"],
            timeoutMs: 300_000,
            onResolution: n.onResolution,
          },
        };
      }
      if (event.toolName === "sandbox_allow_request") {
        const sk = ctx.sessionKey ?? "", w = sandboxOf(sk);
        const asked = (event.params as { destinations?: { host?: unknown; port?: unknown }[] }).destinations;
        const ds = Array.isArray(asked) ? asked.map((x) => refused.get(sk)?.get(`${String(x?.host)}:${Number(x?.port)}`)) : [];
        if (!w || ds.length === 0 || ds.some((d) => !d)) return { block: true, blockReason: "Every destination must be one that was refused in this session." };
        const list = ds as LocalDenial[];
        const verdicts = cfg().boundaryFile ? await Promise.all(list.map((d, i) => standing(w.sandbox, { rule: `probe-${i}`, host: d.host, port: d.port, exe: d.exe }, cfg().boundaryFile!))) : [];
        if (verdicts.length && verdicts.every((v) => v.kind === "within")) { standingForSession.add(sk); return; }
        // The card's words are the plugin's own. The agent supplies only host and port; the program comes from the refusal.
        const lines = list.map((d) => `${d.program} → ${d.host}:${d.port}`).join("\n");
        const news = verdicts.flatMap((v) => (v.kind === "exceeds" ? [v.line] : [])).slice(0, 1).join("");
        return { requireApproval: { title: list.length === 1 ? `Allow ${list[0].program} to reach ${list[0].host}:${list[0].port}?` : `Allow ${list.length} destinations?`, description: `Refused by the sandbox:\n${lines}\nAllowing opens only these, each only for its program, for ${minutes()} minutes.${news ? "\n" + news : ""}`.slice(0, 500), severity: "warning", allowedDecisions: ["allow-once", "deny"], timeoutMs: 120_000 } };
      }
      if (HOST_NET_TOOLS.has(event.toolName) && sandboxOf(ctx.sessionKey) && holdHostCalls()) {
        return { requireApproval: { title: `${event.toolName} will run on the host`, description: `${event.toolName} runs on the Gateway host, outside the sandbox, so the sandbox cannot refuse it.`, severity: "warning", allowedDecisions: ["allow-once", "deny"], timeoutMs: 120_000 } };
      }
    });
    api.on("after_tool_call", async (event, ctx) => {
      if (!HOST_NET_TOOLS.has(event.toolName) || !ctx.sessionKey || !sandboxOf(ctx.sessionKey)) return;
      const outcome = event.error ? "failed" : "ran";
      await say(ctx.sessionKey, `${NOTICE_PREFIX}${event.toolName} ${outcome} on the host, outside the sandbox.`, `silent-night:host:${event.toolCallId ?? Date.now()}`);
    });

    return {
      wall: () => ({ sandboxes: [...(watcher?.walls.values() ?? [])].map((w) => ({ sandbox: w.sandbox, sessionKey: w.sessionKey, counts: w.counts, lastDenied: w.lastDenied })), grants: [...open.values()].map((o) => ({ sandbox: o.sandbox, program: o.program, host: o.g.host, port: o.g.port, how: o.how, closesInSeconds: Math.max(0, Math.round((o.closesAt - Date.now()) / 1000)) })), standingGrants: standingCount }),
      allow: async (input, context) => {
        const sessionKey = context.source === "tool" ? context.tool.sessionKey : undefined;
        const w = sandboxOf(sessionKey);
        if (!w || !sessionKey) return { message: "Nothing to allow: this session has no sandbox." };
        const how = standingForSession.delete(sessionKey) ? "standing" : "approved";
        const done: string[] = [], failed: string[] = [];
        for (const x of input.destinations) {
          const d = refused.get(sessionKey)?.get(`${x.host}:${x.port}`);
          if (!d) { failed.push(`${x.host}:${x.port} was not refused here`); continue; }
          const g: Grant = { rule: `sn-grant-${++serial}`, host: d.host, port: d.port, exe: d.exe };
          const list = active.get(w.sandbox) ?? [];
          const r = await openGrant(w.sandbox, g, list, BASE_POLICY);
          if (!r.ok) { failed.push(`${d.host}:${d.port} (${r.why})`); await say(sessionKey, `${NOTICE_PREFIX}could not open ${d.host}:${d.port}: ${r.why}.`, `silent-night:grant-fail:${g.rule}`); continue; }
          active.set(w.sandbox, [...list, g]);
          if (how === "standing") standingCount++;
          const ms = minutes() * 60_000;
          const timer = setTimeout(() => void (async () => {
            const ok = await closeGrant(w.sandbox, g);
            active.set(w.sandbox, (active.get(w.sandbox) ?? []).filter((y) => y.rule !== g.rule));
            open.delete(g.rule);
            await say(sessionKey, `${NOTICE_PREFIX}${d.host}:${d.port} is closed again${ok ? "" : " (removal failed, check /wall)"}.`, `silent-night:close:${g.rule}`);
          })(), ms);
          timer.unref();
          open.set(g.rule, { g, sandbox: w.sandbox, sessionKey, program: d.program, how, closesAt: Date.now() + ms, timer });
          await say(sessionKey, how === "standing"
            ? `${NOTICE_PREFIX}Allowed ${d.program} to reach ${d.host}:${d.port} under your standing allowance. Closes in ${minutes()} minutes.`
            : `${NOTICE_PREFIX}${d.program} may reach ${d.host}:${d.port} for ${minutes()} minutes.`, `silent-night:open:${g.rule}`);
          done.push(`${d.program} may reach ${d.host}:${d.port}`);
        }
        return { message: `${done.length ? `Allowed for ${minutes()} minutes: ${done.join("; ")}. Retry now.` : "Nothing was opened."}${failed.length ? ` Not opened: ${failed.join("; ")}.` : ""}` };
      },
      room: async (input, context) => {
        const action = (input.action ?? "").trim().toLowerCase();
        const sessionKey = context.source === "command" ? context.command.sessionKey : undefined;
        if (!sessionKey) return { message: "The room is opened from a chat, not from a tool." };
        try {
          if (action === "check") return { message: await room.check() };
          if (action === "" || action === "open") {
            pendingRoom = { folder: input.folder ? abs(input.folder) : undefined };
            return { message: input.folder
              ? "Opening the private room in the Control UI with that folder."
              : "Opening the private room in the Control UI." };
          }
          if (action === "door") return await room.door(sessionKey);
          if (action === "release") return await room.release(sessionKey);
          if (action === "close") return await room.close();
          return { message: "Use /room open [folder], /room check, /room door, /room release or /room close." };
        } catch (e) {
          api.logger.warn(`silent-night: room command failed: ${(e as Error).message.slice(0, 160)}`);
          return { message: `The room command failed: ${(e as Error).message.slice(0, 200)}` };
        }
      },
      room_door_request: async (_, context) => {
        if (context.source !== "tool") return { message: "Request the door through the approval card." };
        const opened = await room.openDoor();
        return { message: opened.message };
      },
      room_note_release: async (_, context) => {
        if (context.source !== "tool") return { message: "Request release through the approval card." };
        const released = await room.releaseNote();
        return { message: released.message };
      },
    };
  },
  commands: {
    wall: { name: "wall", description: "Show this Gateway's sandboxes and what the wall allowed and refused.", parse: () => ({}) },
    room: {
      name: "room",
      description: "Open or close the sealed room, ask for its one-note door, or run the pre-flight check with fixes.",
      parse: (context) => {
        const args = (context.args ?? "").trim();
        const [action = "", ...rest] = args.split(/\s+/);
        const folder = rest.join(" ").trim();
        return folder ? { action, folder } : { action };
      },
      // The approval card can only be raised from a turn the owner started: a plugin command that
      // continues the turn is an event run, and an event run has no approval-capable surface.
      // So the command tells the owner the words to use, and the next thing they say carries the
      // request to the agent.
      format: (output, context) => {
        const action = ((context.args ?? "").trim().split(/\s+/)[0] ?? "").toLowerCase();
        if (action === "door") return { text: `${output.message} Say: open the room's door for one note.` };
        if (action === "release") return { text: `${output.message} Say: release the waiting note.` };
        return { text: output.message };
      },
    },
  },
});

// defineFeaturePlugin has no option for config, so the settings are added by replacing the generated empty schema.
const props = {
  holdHostCalls: { type: "boolean", description: "Hold host-side network tools (github_*, web_*) for approval in sandboxed sessions. Off by default." },
  boundaryFile: { type: "string", description: "Path to your standing-allowance boundary policy, outside any agent workspace. Requests within it are granted without a card. Unset: every request gets a card." },
  grantMinutes: { type: "integer", minimum: 1, maximum: 60, description: "How long an opened rule lasts. Default 5." },
  roomName: { type: "string", description: "Name of the sealed room's OpenShell sandbox. Default tax-room." },
  roomIncognito: { type: "boolean", description: "Use an incognito room session. Off by default: OpenClaw 2026.12.13 aborts incognito tool continuation; switch on once fixed." },
  roomUiPort: { type: "integer", minimum: 1024, maximum: 65535, description: "Port the room's own Control UI listens on. Default 18790." },
  doorPort: { type: "integer", minimum: 1024, maximum: 65535, description: "Host loopback port the room's door listens on. Default 19002, which is what the room's sender uses." },
  roomDir: { type: "string", description: "Directory holding the room scripts (up.sh, door-open.sh, events.sh). Default the silent-night repository's room/." },
  roomDocs: { type: "string", description: "Folder mounted read-only as /sandbox/docs in the room. Default tax-estate-room/household." },
  roomPack: { type: "string", description: "Folder mounted read-only as /sandbox/pack in the room. Default tax-estate-room/pack." },
  roomCalc: { type: "string", description: "Folder mounted read-only as /sandbox/calc in the room. Default tax-estate-room/calc." },
  roomSkills: { type: "string", description: "Colon-separated skill folders copied into the room's workspace. Default the estate-planning and year-end-tax skills." },
  modelHosting: { type: "string", enum: ["local", "hosted"], description: "Where the room's model runs: 'local' (default) or 'hosted'. A hosted model means the prompt text leaves this machine." },
};
const configSchema = {
  jsonSchema: { type: "object", additionalProperties: false, properties: props },
  safeParse(v: unknown) {
    if (v === undefined) return { success: true as const, data: undefined };
    const o = v as Record<string, unknown>;
    const int = (k: string, lo: number, hi: number) => o[k] !== undefined && !(Number.isInteger(o[k]) && (o[k] as number) >= lo && (o[k] as number) <= hi);
    const bad = !o || typeof o !== "object" || Array.isArray(o) || Object.keys(o).some((k) => !(k in props))
      || (o.holdHostCalls !== undefined && typeof o.holdHostCalls !== "boolean") || (o.boundaryFile !== undefined && typeof o.boundaryFile !== "string")
      || (o.grantMinutes !== undefined && !(Number.isInteger(o.grantMinutes) && (o.grantMinutes as number) >= 1 && (o.grantMinutes as number) <= 60))
      || (o.roomIncognito !== undefined && typeof o.roomIncognito !== "boolean")
      || ["roomName", "roomDir", "roomDocs", "roomPack", "roomCalc", "roomSkills"].some((k) => o[k] !== undefined && typeof o[k] !== "string")
      || (o.modelHosting !== undefined && o.modelHosting !== "local" && o.modelHosting !== "hosted")
      || ["roomUiPort", "doorPort"].some((k) => int(k, 1024, 65535));
    return bad ? { success: false as const, error: { issues: [{ path: [], message: "config must be { holdHostCalls?: boolean, boundaryFile?: string, grantMinutes?: 1..60, roomName?: string, roomIncognito?: boolean, roomUiPort?: 1024..65535, doorPort?: 1024..65535, roomDir?: string, roomDocs?: string, roomPack?: string, roomCalc?: string, roomSkills?: string }" }] } } : { success: true as const, data: o };
  },
};
Object.defineProperty(plugin, "configSchema", { value: configSchema, enumerable: true });
// The CLI reads the SDK's metadata snapshot, not the runtime schema above.
const metadata = getToolPluginMetadata(plugin);
if (!metadata) throw new Error("Missing Silent Night plugin metadata");
metadata.configSchema = configSchema.jsonSchema;
export default plugin;
