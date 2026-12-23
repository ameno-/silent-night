import { defineControlUiPlugin, type ControlUiHost, type ControlUiViewContext } from "openclaw/plugin-sdk/control-ui";
import {
  bandTitle, certificateMemoryRow, certificateParagraph, modelBadge, modelPickerLabel,
  openingLabel, pickerHint, type ModelHosting,
} from "./hosting.js";

const PLUGIN_ID = "silent-night";
const CHECK_LABELS = ["Disclaimer", "18 lines", "Tagged", "Keys", "Amounts", "Dates", "Issue ids"];

type Snapshot = {
  state: "closed" | "opening" | "open";
  roomName: string;
  sessionKey?: string | null;
  openedAt?: number;
  notesOut?: number;
  preflight?: string | null;
  events?: Array<{ time: number; kind: string; disposition?: string; rule?: string; program?: string; state?: string }>;
  issues?: Array<{ id: string; owner: string; title: string; must: string }>;
  issuesError?: string | null;
  files?: Array<{ name: string; size: number }>;
  gate?: { ok: boolean; passed: number; total: number; failures: string[]; checks?: Array<{ ok: boolean; failures: string[] }> } | null;
  note?: { size: number; sha256: string } | null;
  lastNote?: { size: number; sha256: string } | null;
  noteIds?: string[];
  modelCalls?: number;
};
type ModelInfo = { primary: string; label: string; hosting?: ModelHosting; options: Array<{ id: string; provider: string; model: string; label: string; local: boolean; hosting?: ModelHosting }> };

let startPending = false;
let startError: string | null = null;
let keepCertificate = false;
// The activation host outlives the room view. Closing deletes the session, which disposes the
// view context, so the post-delete archive purge must run through this host instead of context.host.
let activationHost: ControlUiHost | null = null;
const purgeRoomArchives = async () => {
  if (!activationHost) throw new Error("The plugin host is not active.");
  return await activationHost.request("silent-night.room.purge", {});
};

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function clear(el: ParentNode) { while (el.firstChild) el.removeChild(el.firstChild); }
function errMsg(e: unknown) { return e instanceof Error ? e.message : String(e); }
function fmtTime(ms: number) {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}
function fmtCount(secs: number) {
  const s = Math.max(0, Math.floor(secs));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
function isRoomProps(props: any) {
  return props?.agentId === "room" || (typeof props?.sessionKey === "string" && props.sessionKey.startsWith("agent:room:"));
}
function sessionKeyOf(props: any) { return typeof props?.sessionKey === "string" ? props.sessionKey : ""; }
function b64FromArrayBuffer(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

const CSS = `
.sn-room-root{position:fixed;inset:0;z-index:3000;background:#e4ddcb;color:#221f18}
.sn-scif{--fg:#221f18;--mut:#6d6553;--line:#cdc4ac;--paper:#fbf7ec;--desk:#e4ddcb;--sheet2:#fffdf6;--band:#2b2721;--bandfg:#e8dfc8;--red:#a3271a;--green:#3f5a2e;--blue:#2f4a72;--amber:#8a3b1e;--chipbg:#efe8d6;background:var(--desk);color:var(--fg);font-family:Georgia,"Iowan Old Style","Times New Roman",serif;font-size:13px;line-height:1.45;height:100%;width:100%}
.sn-scif *{box-sizing:border-box}
.sn-scif h3{font-size:14px;font-weight:500;margin:0}
.sn-roomwrap{position:relative;height:100%;width:100%;overflow:hidden}
.sn-band-wrap{height:100%;display:flex;flex-direction:column;min-height:0}
.sn-band{display:flex;align-items:center;gap:10px;padding:7px 14px;background:var(--band);color:var(--bandfg);border-bottom:2px solid #8a1f14;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;flex-wrap:wrap}
.sn-band .sp{flex:1}
.sn-band .tm{font-family:ui-monospace,Menlo,monospace;letter-spacing:.04em;color:#f0c9a0;font-size:13px;text-transform:none;font-variant-numeric:tabular-nums}
.sn-chip{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;padding:2px 7px;border-radius:99px;border:1px solid #6a6152;background:transparent;color:#e0d6bd;white-space:nowrap;text-transform:none;letter-spacing:0}
.sn-band button{font:inherit;font-size:10px;letter-spacing:.08em;text-transform:uppercase;border:1px solid #6a6152;background:transparent;color:#e8dfc8;border-radius:2px;padding:3px 8px;cursor:pointer;min-height:24px}
.sn-band button:hover{background:#3c372e}
.sn-roomgrid{display:grid;flex:1;min-height:0;grid-template-columns:minmax(0,2fr) minmax(0,3fr) 232px}
.sn-roomgrid.sn-log-closed{grid-template-columns:minmax(0,2fr) minmax(0,3fr) 30px}
.sn-chatpane{border-right:1px solid var(--line);background:#f3ecda;display:flex;flex-direction:column;min-width:0;min-height:0}
.sn-boardpane{background:var(--desk);display:flex;flex-direction:column;min-width:0;min-height:0}
.sn-lograil{border-left:1px solid var(--line);background:#e0d7bf;display:flex;flex-direction:column;min-width:0;overflow:hidden}
.sn-panehead{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);font-size:11px;color:var(--mut);background:#efe7d3;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;flex-wrap:wrap}
.sn-panehead .sp{flex:1}
.sn-chatdefault{flex:1;min-height:0;min-width:0;overflow:hidden;position:relative;background:#f3ecda;color:var(--fg)}
.sn-chatdefault>*{height:100%;max-height:100%}
.sn-chatdefault .shell{display:grid!important;grid-template-columns:minmax(0,1fr)!important;width:100%!important;height:100%!important}
.sn-chatdefault .shell-nav,.sn-chatdefault .sidebar-resizer,.sn-chatdefault .shell-skip-link{display:none!important}
.sn-chatdefault main.content{grid-column:1/-1!important;min-width:0!important;max-width:none!important;width:100%!important;height:100%!important;border-left:0!important;border-inline-start:0!important}
.sn-chatdefault openclaw-chat-page,.sn-chatdefault .chat-split-view{width:100%!important;min-width:0!important;height:100%!important}
.sn-chatdefault button[aria-label*="attach" i],.sn-chatdefault button[aria-label*="attachment" i],.sn-chatdefault [data-testid*="attach" i]{display:none!important}
.sn-chatdefault .agent-chat__composer-actions,.sn-chatdefault .chat-footer__context openclaw-plugin-contributions{display:none!important}
.sn-chatdefault .chat-pane__responsive-header,.sn-chatdefault .chat-pane__header{display:none!important}
.sn-chatdefault .chat-thread-inner{width:calc(100% - 24px)!important;max-width:none!important}
.sn-chatdefault .chat-text{min-width:0;overflow-wrap:anywhere}
.sn-chatdefault .code-block-wrapper{max-width:100%!important}
.sn-chatdefault .code-block-wrapper pre{overflow-x:hidden!important;max-width:100%!important;white-space:pre-wrap!important}
.sn-chatdefault pre,.sn-chatdefault pre code,.sn-chatdefault .code-block-wrapper :where(pre code){max-width:100%!important;width:auto!important;min-width:0!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:break-word!important}
.sn-boardbody{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:12px;min-height:0}
.sn-boardbody>*{flex:0 0 auto}
.sn-configbar{display:flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--paper);padding:6px 10px;font:11.5px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:var(--fg)}
.sn-configsummary{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sn-configbtn{font:10px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:.05em;text-transform:uppercase;border:1px solid var(--line);background:var(--sheet2);color:var(--mut);border-radius:2px;padding:3px 7px;min-height:24px;cursor:pointer}
.sn-configbtn:hover{background:#f4eeda}
.sn-sheet{background:var(--paper);border:1px solid var(--line);padding:11px 13px;position:relative;box-shadow:0 1px 0 rgba(0,0,0,.05)}
.sn-sheet .sn-sub2{font-size:11.5px;color:var(--mut);margin-top:3px}
.sn-sheet .sn-rule{height:1px;background:var(--line);margin:11px 0}
.sn-lab{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--mut)}
.sn-hint{font-size:11.5px;color:var(--mut);line-height:1.5}
.sn-mut{color:var(--mut)}
.sn-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.sn-tiny{font-size:11px}
.sn-ok{color:var(--green)}
.sn-bad{color:var(--red)}
.sn-drop{border:1.5px dashed #bfb49a;background:repeating-linear-gradient(45deg,#f7f1e2,#f7f1e2 7px,#f1e9d6 7px,#f1e9d6 14px);padding:12px 16px;text-align:center;color:var(--mut);cursor:pointer;user-select:none}
.sn-drop:hover{background:repeating-linear-gradient(45deg,#f3ecd8,#f3ecd8 7px,#ece3ca 7px,#ececa 14px)}
.sn-drop b{display:block;font-size:13px;color:var(--fg);font-weight:500;margin-bottom:3px;font-family:Georgia,"Times New Roman",serif}
.sn-drop .sn-draghint{font-size:11px;color:var(--mut);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.sn-drop.sn-over{border-color:var(--amber);box-shadow:inset 0 0 0 2px rgba(138,59,30,.25)}
.sn-files{display:grid;grid-template-columns:1fr 1fr;column-gap:16px}
.sn-file{display:flex;align-items:center;gap:9px;padding:7px 2px;border-bottom:1px dotted var(--line);font-size:12px}
.sn-file:last-child{border-bottom:0}
.sn-file .sn-fn{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sn-file .sn-fs{font-size:11px;color:var(--mut)}
.sn-ro{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--green);border:1px solid currentColor;border-radius:2px;padding:0 5px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.sn-boardtop{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;color:var(--mut);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.sn-boardtop b{color:var(--fg);font-weight:500}
.sn-counter{margin-left:auto;font-family:ui-monospace,Menlo,monospace;font-size:12px;color:var(--fg);border:1px solid var(--line);background:var(--sheet2);padding:2px 8px;border-radius:99px}
.sn-issuegrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(228px,1fr));gap:7px}
.sn-issue{background:var(--sheet2);border:1px solid var(--line);padding:8px 9px;display:flex;flex-direction:column;gap:4px;min-width:0}
.sn-issue .sn-ihead{display:flex;align-items:center;gap:6px}
.sn-issue .sn-iid{font-family:ui-monospace,Menlo,monospace;font-size:11px;color:var(--mut)}
.sn-itag{font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;padding:0 5px;border:1px solid currentColor;border-radius:2px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;white-space:nowrap}
.sn-itag.cpa{color:var(--blue)}.sn-itag.att{color:var(--amber)}
.sn-issue .sn-tick{margin-left:auto;color:var(--green);font-size:12px}
.sn-issue .sn-ititle{font-size:12.5px;line-height:1.35}
.sn-issue .sn-imust{font-size:11px;color:var(--mut);line-height:1.4;border-top:1px dotted var(--line);padding-top:4px}
.sn-issue.covered{background:#f4f1e2}
.sn-issue.hot{border-color:var(--amber);box-shadow:inset 0 0 0 1px var(--amber)}
.sn-gatestrip{background:var(--paper);border-top:1px solid var(--line);border-bottom:1px solid var(--line);box-shadow:0 1px 0 rgba(0,0,0,.04);flex:0 0 auto}
.sn-gshead{display:flex;align-items:center;gap:9px;padding:7px 10px;border-bottom:1px solid var(--line);font-size:11px;color:var(--mut);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.sn-gshead b{font-weight:500;color:var(--fg);font-size:11.5px}
.sn-gscells{display:grid;grid-template-columns:repeat(7,1fr);gap:1px;background:var(--line)}
.sn-gscell{background:#f2ecdb;padding:6px 7px;display:flex;flex-direction:column;gap:1px;min-width:0}
.sn-gscell .mk{font-size:13px;color:var(--green);line-height:1.1}
.sn-gscell .ct{font-size:11px;font-weight:500;color:var(--fg);line-height:1.2}
.sn-gscell .why{font-size:9.5px;color:var(--mut);line-height:1.35;overflow-wrap:anywhere}
.sn-gscell.fail{background:rgba(163,39,26,.1)}
.sn-gscell.fail .mk,.sn-gscell.fail .why,.sn-gscell.fail .ct{color:var(--red)}
.sn-gscell.pending{opacity:.7}
.sn-flag{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;font-size:11.5px;background:rgba(163,39,26,.07);color:var(--red);border:1px solid rgba(163,39,26,.3);line-height:1.45;margin-top:8px}
.sn-flag .mk{font-weight:500;flex:0 0 auto}
.sn-btm{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.sn-btn{font:inherit;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px;padding:6px 11px;border-radius:2px;border:1px solid var(--line);background:var(--sheet2);color:var(--fg);cursor:pointer;min-height:30px}
.sn-btn:hover{background:#f4eeda}
.sn-btn.go{background:var(--band);border-color:var(--band);color:var(--bandfg)}
.sn-btn.warn{border-color:var(--red);color:var(--red)}
.sn-btn:disabled{opacity:.45;cursor:default}
.sn-btn.on{border-color:var(--fg);background:#f3ecd8}
.sn-pick{display:flex;flex-direction:column;gap:6px}
.sn-opt{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid var(--line);background:var(--sheet2);cursor:pointer;font-size:12px}
.sn-opt.on{border-color:var(--fg);background:#f3ecd8}
.sn-rd{width:11px;height:11px;border-radius:99px;border:1px solid #b9b09a;flex:0 0 auto}
.sn-opt.on .sn-rd{border:3px solid var(--fg)}
.sn-timerrow{display:flex;gap:6px;flex-wrap:wrap}
.sn-setupgrid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.sn-loghead{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--line);font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--mut);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.sn-loghead .sp{flex:1}
.sn-loghead button{font:inherit;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:10px;letter-spacing:.06em;text-transform:uppercase;border:1px solid var(--line);background:var(--sheet2);color:var(--mut);border-radius:2px;padding:2px 6px;cursor:pointer;min-height:22px}
.sn-logbody{flex:1;overflow:auto;padding:8px 10px;display:flex;flex-direction:column;gap:2px}
.sn-lognote{padding:8px 10px;border-top:1px solid var(--line);font-size:10.5px;color:var(--mut);line-height:1.45;background:#ded5bd}
.sn-logrow{display:grid;grid-template-columns:54px 1fr;gap:0 7px;padding:5px 0;border-bottom:1px dotted #c6bca2;font-size:11px}
.sn-logrow:last-child{border-bottom:0}
.sn-logrow .lt{color:var(--mut);font-family:ui-monospace,Menlo,monospace;font-size:10px;padding-top:1px}
.sn-logrow .lm{min-width:0;word-break:break-word}
.sn-slam{position:absolute;inset:0;z-index:20;background:var(--band);color:var(--bandfg);display:grid;place-items:center;text-align:center;letter-spacing:.26em;text-transform:uppercase;font-size:11.5px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;padding:20px;animation:sn-slam .95s ease-in-out both}
.sn-slam span{display:block;margin-top:8px;letter-spacing:.1em;text-transform:none;color:#f0c9a0;font-family:ui-monospace,Menlo,monospace}
.sn-slam.sn-gone{display:none}
.sn-slam .sn-slamerr{margin-top:14px;color:#f3b0a6;font-family:Georgia,serif;letter-spacing:0;text-transform:none;max-width:70ch}
@keyframes sn-slam{0%{transform:translateY(-101%)}46%{transform:translateY(0)}100%{transform:translateY(101%)}}
.sn-reveal{animation:sn-reveal .5s ease-out .42s both}
@keyframes sn-reveal{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.sn-cert-overlay{position:fixed;inset:0;z-index:4000;overflow:auto;padding:18px;display:flex;justify-content:flex-start;align-items:flex-start;background:rgba(228,221,203,.985)}
.sn-cert-overlay .sn-certwrap{width:100%;max-width:760px;margin:0 auto;background:var(--paper,#fbf7ec);border:3px double #6d6553;padding:15px 18px;position:relative;color:#221f18;font-family:Georgia,"Times New Roman",serif;animation:sn-certin .45s ease-out 1.45s both}
@keyframes sn-certin{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.sn-wipe{position:fixed;inset:0;z-index:3900;pointer-events:none;overflow:hidden}
.sn-wipe i{display:block;height:16px;background:#2b2721;border-bottom:1px solid #4a4436;transform:scaleX(0);transform-origin:left;animation:sn-redact .25s ease-out forwards;animation-delay:calc(var(--i)*22ms)}
@keyframes sn-redact{to{transform:scaleX(1)}}
.sn-wipe .veil{position:absolute;inset:0;background:#1c1a16;opacity:0;animation:sn-veil .4s ease-out 1s forwards}
@keyframes sn-veil{to{opacity:.92}}
.sn-certwrap .ct{text-align:center;font-size:15px;letter-spacing:.2em;text-transform:uppercase;margin-bottom:3px}
.sn-certwrap .cs{text-align:center;font-size:10.5px;letter-spacing:.08em;color:#6d6553;margin-bottom:10px;text-transform:uppercase}
.sn-certhead{position:relative;padding-right:120px}
.sn-certstamp{position:absolute;right:0;top:0;border:2.5px solid #a3271a;color:#a3271a;padding:6px 11px;font-size:11.5px;letter-spacing:.12em;text-transform:uppercase;transform:rotate(-11deg);opacity:.85;font-weight:500;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.sn-rcpt .rrow{display:flex;gap:12px;padding:3px 0;border-bottom:1px solid #cdc4ac;font-size:11px;line-height:1.4}
.sn-rcpt .rrow:last-child{border-bottom:0}
.sn-rcpt .rk{min-width:140px;flex:0 0 auto;color:#6d6553}
.sn-rcpt .rv{flex:1;min-width:0;word-break:break-word}
.sn-wiperows{display:grid;grid-template-columns:1fr 1fr;gap:2px 14px;font-size:11px}
.sn-wiperows .w{display:flex;gap:8px}
.sn-wiperows .w b{font-weight:500;color:#3f5a2e;flex:0 0 46px}
.sn-wiperows .w b.left{color:#6d6553}
.sn-certfoot{padding:12px 18px;background:#fbf7ec;border:1px solid #cdc4ac;display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:8px}
@media (max-width:900px){
 .sn-roomgrid{grid-template-columns:1fr}
 .sn-setupgrid{grid-template-columns:1fr}
 .sn-gscells{grid-template-columns:repeat(2,1fr)}
 .sn-lograil{display:none}
}
@media (prefers-reduced-motion:reduce){
 .sn-slam,.sn-reveal,.sn-wipe i,.sn-wipe .veil,.sn-cert-overlay .sn-certwrap{animation:none!important}
 .sn-wipe i{transform:scaleX(1)}
}
`;

function injectStyle() {
  if (document.getElementById("sn-room-style")) return;
  const s = document.createElement("style");
  s.id = "sn-room-style";
  s.textContent = CSS;
  document.head.append(s);
}

async function enterRoom(host: ControlUiHost, folder?: string) {
  if (!host.connection.canAdmin) {
    host.ui.showToast({ message: "Private room needs an admin viewer.", severity: "error", placement: "action" });
    return;
  }
  if (startPending) return;
  startPending = true;
  startError = null;
  try {
    const entry: any = await host.request("silent-night.room.entry", {});
    if (entry && entry.ready === false) throw new Error(entry.why || "The private room is not ready.");
    const stamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const createParams: any = { agentId: "room", displayName: `Private room ${stamp}` };
    if (entry?.incognito === true) createParams.incognito = true;
    const res: any = await host.request("sessions.create", createParams);
    const key = typeof res === "string" ? res : res?.key ?? res?.sessionKey;
    if (!key || typeof key !== "string") throw new Error("The Gateway did not return the new session key.");
    host.ui.selectReplacement("workspace", "room-workspace");
    await host.sessions.open({ sessionKey: key, agentId: "room" });
    try {
      await host.request("silent-night.room.start", folder ? { sessionKey: key, folder } : { sessionKey: key });
    } catch (e) {
      startError = errMsg(e).slice(0, 400);
      host.ui.showToast({ message: `Private room did not open: ${errMsg(e).slice(0, 200)}`, severity: "error", placement: "action" });
    }
  } catch (e) {
    startError = errMsg(e).slice(0, 400);
    host.ui.showToast({ message: `Private room did not open: ${errMsg(e).slice(0, 200)}`, severity: "error", placement: "action" });
  } finally {
    startPending = false;
  }
}

function mountWorkspace(container: HTMLElement, context: ControlUiViewContext<any>) {
  injectStyle();
  const root = h("div", "sn-mount-root");
  container.append(root);
  let mode: "none" | "default" | "room" = "none";
  let currentKey = "";
  let disposeInner: (() => void) | null = null;
  let roomUpdate: ((ctx: ControlUiViewContext<any>) => void) | null = null;
  let disposed = false;

  const apply = (ctx: ControlUiViewContext<any>) => {
    if (disposed) return;
    const props = ctx.props as any;
    const room = isRoomProps(props);
    const key = sessionKeyOf(props);
    if (mode !== "none" && mode === (room ? "room" : "default") && key === currentKey) {
      if (room && roomUpdate) roomUpdate(ctx);
      return;
    }
    if (mode === "room" && keepCertificate && !room) {
      // Keep the closing room overlay up while the certificate is visible; it lives on body anyway.
      return;
    }
    disposeInner?.();
    disposeInner = null;
    roomUpdate = null;
    clear(root);
    root.className = room ? "sn-mount-root sn-room-root" : "sn-mount-root";
    if (!room) {
      document.body.classList.remove("sn-room-active");
      const d = ctx.mountDefault(root);
      disposeInner = typeof d === "function" ? d : () => {};
      mode = "default";
      currentKey = key;
      return;
    }
    document.body.classList.add("sn-room-active");
    const inner = mountRoomView(root, ctx);
    disposeInner = inner.dispose;
    roomUpdate = inner.update;
    mode = "room";
    currentKey = key;
  };

  apply(context);
  return {
    update(next: ControlUiViewContext<any>) { apply(next); },
    dispose() {
      disposed = true;
      disposeInner?.();
      document.body.classList.remove("sn-room-active");
      root.remove();
    },
  };
}

function mountRoomView(root: HTMLElement, context: ControlUiViewContext<any>) {
  const host = context.host;
  const sessionKey = sessionKeyOf(context.props);
  const signal = context.signal;
  let disposed = false;
  let snapshot: Snapshot = { state: "opening", roomName: "" };
  let model: ModelInfo = { primary: "", label: "", options: [] };
  // The Gateway tells the view where the model runs; until it answers, show neutral wording
  // so a hosted room never flashes a wrong hosting label while loading.
  let hosting: ModelHosting = "local";
  let hostingKnown = false;
  let chosenModel = "";
  let timerChoice: "30" | "120" | "until" = "120";
  let timerTouched = false;
  let expiresAt: number | null = Date.now() + 120 * 60_000;
  let openedOnce = false;
  let openedAt = 0;
  let closing = false;
  let closedResult: { ok?: boolean; receipt?: string; message?: string } | null = null;
  let pollBusy = false;
  let configExpanded = true;
  let configTouched = false;
  let chatCovered = new Set<string>();
  let uploading = false;

  const scif = h("div", "sn-scif");
  const roomwrap = h("div", "sn-roomwrap");
  scif.append(roomwrap);

  const slam = h("div", "sn-slam");
  const slamTitle = h("div", "", "Classified \u00b7 sealed room");
  const slamSub = h("span", "", "opening sandbox \u00b7 sealed tools");
  slam.append(slamTitle, slamSub);
  roomwrap.append(slam);

  const bandwrap = h("div", "sn-band-wrap");
  roomwrap.append(bandwrap);
  const band = h("div", "sn-band");
  const bandTitleEl = h("span", "", "Classified \u00b7 OpenShell sealed room");
  const modelChip = h("span", "sn-chip", "model");
  const roomChip = h("span", "sn-chip", "room");
  const bandSp = h("span", "sp");
  const timerEl = h("span", "tm", "02:00:00");
  const topCloseBtn = h("button", "", "Close the room");
  band.append(bandTitleEl, modelChip, roomChip, bandSp, timerEl, topCloseBtn);

  const grid = h("div", "sn-roomgrid");
  bandwrap.append(band, grid);

  // Chat pane: the host's own workspace (transcript, approval cards, composer) is mounted here.
  const chatPane = h("div", "sn-chatpane");
  const chatHead = h("div", "sn-panehead");
  const chatHeadTitle = h("span", "", "Room chat");
  const chatHeadSp = h("span", "sp");
  const chatHeadNote = h("span", "sn-tiny", "memory only \u00b7 no attachments \u00b7 drop documents on the board");
  chatHead.append(chatHeadTitle, chatHeadSp, chatHeadNote);
  const chatDefault = h("div", "sn-chatdefault");
  chatPane.append(chatHead, chatDefault);
  grid.append(chatPane);

  // Board pane
  const boardPane = h("div", "sn-boardpane");
  const boardHead = h("div", "sn-panehead");
  const boardHeadTitle = h("span", "", "Case board");
  const boardHeadSp = h("span", "sp");
  const counter = h("span", "sn-counter", "waiting for the room");
  boardHead.append(boardHeadTitle, boardHeadSp, counter);

  const gateStrip = h("div", "sn-gatestrip");
  const gsHead = h("div", "sn-gshead");
  const gsTitle = h("span", "", "Note gate");
  const gsStatus = h("b", "", "waiting for a note");
  const gsSp = h("span", "sp");
  gsHead.append(gsTitle, gsStatus, gsSp);
  const gsCells = h("div", "sn-gscells");
  gateStrip.append(gsHead, gsCells);

  const boardBody = h("div", "sn-boardbody");
  boardPane.append(boardHead, gateStrip, boardBody);
  grid.append(boardPane);

  // One-line summary shown after the room and its documents are ready.
  const configBar = h("div", "sn-configbar");
  const configSummary = h("span", "sn-configsummary", "");
  const configBtn = h("button", "sn-configbtn", "change");
  configBtn.type = "button";
  configBar.append(configSummary, configBtn);
  boardBody.append(configBar);

  // Setup sheet: model picker + timer
  const setupSheet = h("div", "sn-sheet");
  setupSheet.append(h("h3", "", "Room setup"));
  setupSheet.append(h("div", "sn-sub2", "Model and self-destruct timer for this room."));
  setupSheet.append(h("div", "sn-rule"));
  const setupGrid = h("div", "sn-setupgrid");
  const modelPick = h("div", "sn-pick");
  const modelPickLabel = h("div", "sn-lab", "Model");
  modelPick.append(modelPickLabel);
  const modelOptions = h("div", "sn-pick");
  modelPick.append(modelOptions);
  const modelHint = h("div", "sn-hint", "The picker lists the models the Gateway allows for the room agent.");
  modelPick.append(modelHint);
  const timerPick = h("div", "sn-pick");
  timerPick.append(h("div", "sn-lab", "Self-destruct timer"));
  const timerRow = h("div", "sn-timerrow");
  timerPick.append(timerRow);
  timerPick.append(h("div", "sn-hint", "Expires in 24 h even if this page closes. At the timer end the room and everything in it are destroyed."));
  setupGrid.append(modelPick, timerPick);
  setupSheet.append(setupGrid);
  boardBody.append(setupSheet);

  // Drop zone
  const drop = h("div", "sn-drop");
  drop.append(h("b", "", "Drop documents into sealed memory"));
  drop.append(h("span", "sn-draghint", "Files land in the room and stay readable inside it. There is no attachment button on the chat composer."));
  const fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.multiple = true; fileInput.style.display = "none";
  drop.append(fileInput);
  boardBody.append(drop);

  // Sealed files sheet
  const filesSheet = h("div", "sn-sheet");
  const filesHead = h("div", "sn-boardtop");
  const filesTitle = h("b", "", "Sealed files");
  const filesSp = h("span", "sp");
  const filesHint = h("span", "sn-tiny", "read-only \u00b7 writable nowhere");
  filesHead.append(filesTitle, filesSp, filesHint);
  filesSheet.append(filesHead);
  const filesList = h("div", "sn-files");
  filesList.style.marginTop = "6px";
  filesSheet.append(filesList);
  boardBody.append(filesSheet);

  // Issues sheet
  const issuesSheet = h("div", "sn-sheet");
  issuesSheet.style.padding = "11px 13px";
  const issuesHead = h("div", "sn-boardtop");
  const issuesTitle = h("span", "", "issue-finder v3");
  const issuesSub = h("span", "", "rules only, no model ran");
  const issuesSp = h("span", "sp");
  const issuesCounts = h("span", "", "");
  issuesHead.append(issuesTitle, issuesSub, issuesSp, issuesCounts);
  issuesSheet.append(issuesHead);
  const issuesGrid = h("div", "sn-issuegrid");
  issuesGrid.style.marginTop = "9px";
  issuesSheet.append(issuesGrid);
  boardBody.append(issuesSheet);

  // Sign-in log rail
  const logRail = h("div", "sn-lograil");
  const logHead = h("div", "sn-loghead");
  const logTitle = h("span", "", "Sign-in log");
  const logSp = h("span", "sp");
  const logToggle = h("button", "", "collapse");
  logHead.append(logTitle, logSp, logToggle);
  const logBody = h("div", "sn-logbody");
  const logNote = h("div", "sn-lognote", "Events only. No question, no answer, no note text and no file contents are recorded here.");
  logRail.append(logHead, logBody, logNote);
  grid.append(logRail);

  root.append(scif);

  // Mount the built-in chat/workspace into our chat pane; approval cards stay real host UI.
  let defaultDispose: (() => void) | null = null;
  try {
    const d = context.mountDefault(chatDefault);
    defaultDispose = typeof d === "function" ? d : null;
  } catch { /* default stays empty; room view still shows board */ }

  // ---------- helpers ----------
  const setTimer = (choice: "30" | "120" | "until") => {
    timerChoice = choice; timerTouched = true;
    expiresAt = choice === "until" ? null : Date.now() + Number(choice) * 60_000;
    renderTimer();
    renderConfig();
  };
  const renderTimerChoices = () => {
    clear(timerRow);
    const opts: Array<["30" | "120" | "until", string]> = [["30", "30 min"], ["120", "2 h"], ["until", "until I close"]];
    for (const [val, label] of opts) {
      const b = h("button", `sn-btn${timerChoice === val ? " on" : ""}`, label);
      b.type = "button";
      b.onclick = () => { setTimer(val); };
      timerRow.append(b);
    }
  };
  const renderTimer = () => {
    if (timerChoice === "until" || expiresAt === null) timerEl.textContent = "until you close";
    else timerEl.textContent = fmtCount((expiresAt - Date.now()) / 1000);
  };
  const renderModels = () => {
    clear(modelOptions);
    const options = model.options.length ? model.options : (model.primary ? [{ id: model.primary, label: model.label || model.primary, local: true } as any] : []);
    if (!options.length) {
      modelOptions.append(h("div", "sn-hint", "No room model is configured yet."));
      return;
    }
    for (const o of options) {
      const row = h("div", `sn-opt${o.id === (chosenModel || model.primary) ? " on" : ""}`);
      row.append(h("span", "sn-rd"), h("span", "sn-mono", o.label || o.model || o.id), h("span", "sn-sp"));
      const badge = h("span", "sn-ro", modelBadge(o.hosting ?? hosting, o.local));
      row.append(badge);
      row.title = o.id;
      row.onclick = async () => {
        if (o.id === chosenModel) return;
        chosenModel = o.id;
        renderModels();
        try { await host.sessions.patch({ sessionKey, agentId: "room" }, { model: o.id }); }
        catch (e) { host.ui.showToast({ message: `Model not changed: ${errMsg(e).slice(0, 120)}`, severity: "error", placement: "action" }); }
      };
      modelOptions.append(row);
    }
    modelHint.textContent = options.length === 1
      ? pickerHint(options[0].hosting ?? hosting, options[0].provider, options[0].model)
      : "The picker lists the models the Gateway allows for the room agent.";
  };
  const renderFiles = () => {
    clear(filesList);
    const files = snapshot.files ?? [];
    filesTitle.textContent = `Sealed files \u00b7 ${files.length}`;
    if (!files.length) {
      filesList.append(h("div", "sn-hint", "No documents are sealed yet."));
      return;
    }
    for (const f of files) {
      const row = h("div", "sn-file");
      row.append(h("span", "sn-fn sn-mono", f.name), h("span", "sn-fs", `${f.size} bytes`), h("span", "sn-ro", "read-only"));
      filesList.append(row);
    }
  };
  const renderConfig = () => {
    const files = snapshot.files ?? [];
    const ready = openedOnce && files.length > 0 && !!(model.label || model.primary);
    if (ready && !configTouched) configExpanded = false;
    const collapsed = ready && !configExpanded;
    configBar.style.display = ready ? "" : "none";
    setupSheet.style.display = collapsed ? "none" : "";
    drop.style.display = collapsed ? "none" : "";
    filesSheet.style.display = collapsed ? "none" : "";
    if (!ready) return;
    const timerLabel = timerChoice === "until" || expiresAt === null ? "until close" : timerChoice === "30" ? "30 min" : "2 h";
    const modelText = model.label || model.primary || (hostingKnown ? (hosting === "hosted" ? "hosted model" : "local model") : "model");
    configSummary.textContent = `${modelText} \u00b7 ${timerLabel} \u00b7 ${files.length} sealed file${files.length === 1 ? "" : "s"}`;
    configBtn.textContent = collapsed ? "change" : "collapse";
    configBtn.title = collapsed ? "Show model, timer and documents" : "Collapse setup and documents";
  };
  configBtn.onclick = () => {
    configTouched = true;
    configExpanded = !configExpanded;
    renderConfig();
  };
  const renderIssues = () => {
    const issues = snapshot.issues ?? [];
    const cov = new Set<string>();
    for (const id of snapshot.noteIds ?? []) cov.add(String(id));
    for (const id of chatCovered) cov.add(id);
    for (const i of issues) if (cov.has(i.id)) cov.add(i.id);
    const coveredCount = issues.filter((i) => cov.has(i.id)).length;
    counter.textContent = issues.length ? `${issues.length} issues \u00b7 ${coveredCount} covered` : "no issues yet";
    const cpa = issues.filter((i) => i.owner === "CPA").length;
    issuesTitle.textContent = "issue-finder v3";
    issuesSub.textContent = `rules only, no model ran \u00b7 ${issues.length} findings in ${issues.length ? "a few seconds" : "..."}`;
    issuesCounts.textContent = issues.length ? `${cpa} CPA \u00b7 ${issues.length - cpa} Attorney` : "";
    clear(issuesGrid);
    if (snapshot.issuesError) {
      issuesGrid.append(h("div", "sn-flag", `Issue finder: ${snapshot.issuesError}`));
      return;
    }
    if (!issues.length) {
      issuesGrid.append(h("div", "sn-hint", "The finder has not run yet."));
      return;
    }
    for (const i of issues) {
      const card = h("div", `sn-issue${cov.has(i.id) ? " covered" : ""}`);
      const head = h("div", "sn-ihead");
      head.append(h("span", "sn-iid", i.id), h("span", `sn-itag ${i.owner === "CPA" ? "cpa" : "att"}`, i.owner || "Review"));
      if (cov.has(i.id)) head.append(h("span", "sn-tick", "\u2713"));
      card.append(head, h("div", "sn-ititle", i.title));
      if (i.must) card.append(h("div", "sn-imust", i.must));
      issuesGrid.append(card);
    }
  };
  const renderGate = () => {
    const gate = snapshot.gate;
    clear(gsCells);
    if (!gate) {
      gsStatus.textContent = "waiting for a note";
      CHECK_LABELS.forEach((label) => {
        const cell = h("div", "sn-gscell pending");
        cell.append(h("span", "mk", "\u2014"), h("span", "ct", label), h("span", "why", "waiting"));
        gsCells.append(cell);
      });
      return;
    }
    const passed = gate.passed ?? (gate.checks ?? []).filter((c) => c.ok).length;
    const total = gate.total ?? 7;
    gsStatus.textContent = gate.ok ? `${passed} of ${total} checks passed` : `${passed} of ${total} checks passed \u00b7 blocked`;
    CHECK_LABELS.forEach((label, idx) => {
      const c = gate.checks?.[idx];
      const ok = c ? c.ok : !(gate.failures ?? []).some((f) => f.toLowerCase().includes(label.toLowerCase()));
      const why = ok ? "passed" : (c?.failures?.[0] || gate.failures?.[0] || "failed");
      const cell = h("div", `sn-gscell ${ok ? "" : "fail"}`);
      cell.append(h("span", "mk", ok ? "\u2713" : "\u2715"), h("span", "ct", label), h("span", "why", why));
      cell.title = ok ? "passed" : (c?.failures ?? gate.failures ?? []).join("\n");
      gsCells.append(cell);
    });
  };
  const renderLog = () => {
    clear(logBody);
    const entries: Array<{ time: number; msg: string }> = [];
    if (snapshot.state !== "closed" && (snapshot.state === "open" || openedOnce)) {
      const t0 = snapshot.openedAt || openedAt || Date.now();
      entries.push({ time: t0 - 4, msg: "room opened" });
      entries.push({ time: t0 - 3, msg: `model loaded \u00b7 ${model.label || model.primary || (hostingKnown ? (hosting === "hosted" ? "hosted model" : "local model") : "model")}` });
      const files = snapshot.files ?? [];
      if (files.length) entries.push({ time: t0 - 2, msg: `documents sealed \u00b7 ${files.length} file${files.length === 1 ? "" : "s"}` });
      const issues = snapshot.issues ?? [];
      if (issues.length) entries.push({ time: t0 - 1, msg: `issue finder run \u00b7 ${issues.length} findings \u00b7 no model` });
    }
    for (const e of snapshot.events ?? []) {
      let msg = "";
      if (e.kind === "door") msg = e.state === "open" ? "door opened" : "door closed";
      else if (e.disposition === "denied") msg = `refused by policy \u00b7 ${e.program || "other"}`;
      else if (e.disposition === "allowed") msg = `allowed ${e.rule || "other"} \u00b7 ${e.program || "other"}`;
      else msg = `${e.kind} ${e.disposition || ""}`;
      entries.push({ time: e.time, msg });
    }
    entries.sort((a, b) => a.time - b.time);
    if (!entries.length) {
      logBody.append(h("div", "sn-hint", "No events yet."));
      return;
    }
    for (const e of entries) {
      const row = h("div", "sn-logrow");
      row.append(h("span", "lt", fmtTime(e.time)), h("span", "lm", e.msg));
      logBody.append(row);
    }
  };
  const updateOpening = () => {
    if (closedResult) { slam.classList.add("sn-gone"); return; }
    if (!openedOnce) {
      slam.classList.remove("sn-gone");
      slamTitle.textContent = startError ? "The room did not open" : "Classified \u00b7 sealed room";
      slamSub.textContent = startError ? "" : (hostingKnown ? openingLabel(hosting) : "opening sandbox \u00b7 sealed tools");
      if (startError) {
        clear(slam);
        slam.append(slamTitle, h("div", "sn-slamerr", startError));
      }
      return;
    }
    if (!slam.classList.contains("sn-gone")) {
      setTimeout(() => { if (!disposed) slam.classList.add("sn-gone"); }, 980);
    }
  };

  // ---------- actions ----------
  const showCertificate = (result: { ok?: boolean; receipt?: string; message?: string }, snap = snapshot) => {
    const receipt = result.receipt || result.message || "Room closed.";
    const lines = receipt.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
    const rows: Array<[string, string, boolean?]> = [];
    let minutes = "0.0";
    let verdict = "Sealed";
    let modelCalls = "0";
    let refusals = "none";
    let notesOut = "0";
    let eventSha = "";
    const rest: string[] = [];
    for (const line of lines) {
      let m: RegExpMatchArray | null;
      if ((m = /^Room closed\.\s*Model calls:\s*(.+?)\.?$/i.exec(line))) { modelCalls = m[1]!.replace(/\.$/, ""); rows.push(["Model calls", modelCalls]); }
      else if ((m = /^Refusals by program:\s*(.+?)\.?$/i.exec(line))) { refusals = m[1]!.replace(/\.$/, ""); rows.push(["Refusals by program", refusals]); }
      else if ((m = /^Notes out:\s*(\d+?)\.?$/i.exec(line))) { notesOut = m[1]!; rows.push(["Notes out", notesOut]); }
      else if ((m = /^Minutes open:\s*([\d.]+?)\.?$/i.exec(line))) { minutes = m[1]!; rows.push(["Minutes open", minutes]); }
      else if ((m = /^Event list SHA-256:\s*(.+)$/i.exec(line))) { eventSha = m[1]!.replace(/\.$/, ""); rows.push(["Event list SHA-256", eventSha, true]); }
      else if ((m = /^Pre-flight check:\s*(.+?)\.?$/i.exec(line))) { verdict = m[1]!; rows.push(["Pre-flight check", verdict]); }
      else if ((m = /^Warning:\s*(.+)$/i.exec(line))) rows.push(["Warning", m[1]!]);
      else if ((m = /^Checks:\s*(.+)$/i.exec(line))) rows.push(["Checks", m[1]!]);
      else if ((m = /^Limit:\s*(.+)$/i.exec(line))) rows.push(["Limit", m[1]!]);
      else if ((m = /^Transport:\s*(.+)$/i.exec(line))) rows.push(["Transport", m[1]!]);
      else if (/^Swap not encrypted/i.test(line)) rows.push(["", line]);
      else if (/^Event feed:/i.test(line)) rest.push(line);
      else if (!/^Room closed\./i.test(line)) rows.push(["", line]);
    }
    if (!rows.length) rows.push(["Receipt", receipt]);
    if (rest.length) rows.push(["", rest.join(" ")]);

    const overlay = h("div", "sn-cert-overlay");
    let bodyWipe: HTMLElement | null = null;
    const wrap = h("div", "sn-certwrap");
    const stamp = h("div", "sn-certstamp", "Destroyed");
    const head = h("div", "sn-certhead");
    head.append(h("div", "ct", "Certificate of destruction"));
    head.append(h("div", "cs", `${snap.roomName ? `Room ${snap.roomName}` : "Sealed room"} \u00b7 ${verdict.toLowerCase()} \u00b7 ${minutes} minutes open`));
    const rcpt = h("div", "sn-rcpt");
    for (const [k, v, mono] of rows) {
      const row = h("div", "rrow");
      row.append(h("div", "rk", k), h("div", `rv${mono ? " sn-mono sn-tiny" : ""}`, v));
      rcpt.append(row);
    }
    wrap.append(stamp, head, rcpt, h("div", "sn-rule"));
    wrap.append(h("div", "sn-lab", "Wipe"));
    const wipeRows = h("div", "sn-wiperows");
    const fileCount = (snap.files ?? []).length;
    const pairs: Array<[string, string]> = [
      ["wiped", "room memory released with the sandbox"],
      ["wiped", `${fileCount} sealed file${fileCount === 1 ? "" : "s"} released with the sandbox`],
      ["wiped", "note buffer cleared"],
      ["wiped", "chat transcript dropped"],
      ["left", Number(notesOut) === 1 ? "1 released note, already outside" : `${notesOut} notes left the room`],
      ["left", "OpenClaw's own audit and approval log keeps this room's session id, times and the two approvals, plus one stale sandbox registry row (no prune command exists). No messages, documents or note text."],
      ["left", certificateMemoryRow(hosting)],
    ];
    for (const [k, v] of pairs) {
      const w = h("div", "w");
      w.append(h("b", k === "left" ? "left" : "", k), h("span", "", v));
      wipeRows.append(w);
    }
    wrap.append(wipeRows);
    wrap.append(h("p", "", certificateParagraph(hosting)));
    wrap.querySelector("p")!.style.cssText = "font-size:11px;color:#6d6553;margin:8px 0 0;max-width:72ch";
    const foot = h("div", "sn-certfoot");
    const returnBtn = h("button", "sn-btn go", "Return to everyday chat");
    returnBtn.type = "button";
    returnBtn.onclick = () => {
      overlay.remove();
      bodyWipe?.remove();
      keepCertificate = false;
      document.body.classList.remove("sn-room-active");
      try { host.ui.selectReplacement("workspace", null); } catch { /* ignore */ }
    };
    foot.append(returnBtn);
    wrap.append(foot);
    overlay.append(wrap);

    // Redaction wipe then certificate
    bodyWipe = h("div", "sn-wipe");
    for (let k = 0; k < 40; k++) {
      const bar = document.createElement("i");
      bar.style.setProperty("--i", String(k));
      bodyWipe.append(bar);
    }
    const veil = h("div", "veil");
    bodyWipe.append(veil);
    document.body.append(bodyWipe);
    keepCertificate = true;
    setTimeout(() => { bodyWipe?.remove(); }, 1450);
    setTimeout(() => {
      document.body.append(overlay);
      overlay.querySelector(".sn-certwrap")?.scrollIntoView({ block: "start" });
    }, 1250);
  };

  const closeRoom = async (why: "user" | "timer") => {
    if (closing || closedResult) return;
    closing = true;
    timerEl.textContent = why === "timer" ? "closing" : "closing";
    const finalSnapshot = snapshot;
    try {
      // Close the sandbox first so the RPC response arrives while this view is still mounted.
      // Deleting the session disposes the view; doing it first rejected the in-flight close RPC.
      let result: { ok?: boolean; receipt?: string; message?: string };
      try { result = await host.request("silent-night.room.close", {}); }
      catch (e) { result = { ok: false, receipt: `Room closed. The sandbox close failed: ${errMsg(e).slice(0, 160)}.`, message: "" }; }
      try {
        await host.request("sessions.delete", { key: sessionKey });
      } catch (e) {
        closing = false;
        renderTimer();
        host.ui.showToast({ message: `Could not delete the room session: ${errMsg(e).slice(0, 160)}`, severity: "error", placement: "action" });
        return;
      }
      try {
        await purgeRoomArchives();
      } catch (e) {
        result = { ...result, receipt: `${result.receipt ?? ""}\nWarning: room archive cleanup failed: ${errMsg(e).slice(0, 160)}` };
      }
      closedResult = result;
      clearInterval(tickTimer);
      showCertificate(result, finalSnapshot);
    } finally { closing = false; }
  };

  // ---------- events / interactions ----------
  topCloseBtn.onclick = () => { void closeRoom("user"); };
  logToggle.onclick = () => {
    const closed = grid.classList.toggle("sn-log-closed");
    logToggle.textContent = closed ? "show" : "collapse";
  };
  drop.onclick = () => { fileInput.click(); };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("sn-over"); };
  drop.ondragleave = () => drop.classList.remove("sn-over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("sn-over"); void uploadFiles(e.dataTransfer?.files); };
  fileInput.onchange = () => { void uploadFiles(fileInput.files); fileInput.value = ""; };

  const uploadFiles = async (list: FileList | null | undefined) => {
    const files = list ? Array.from(list) : [];
    if (!files.length || uploading) return;
    if (!openedOnce) { host.ui.showToast({ message: "Wait for the room to finish opening.", severity: "error", placement: "action" }); return; }
    uploading = true;
    try {
      for (const f of files) {
        if (f.size > 8 * 1024 * 1024) { host.ui.showToast({ message: `${f.name} is larger than 8 MB.`, severity: "error", placement: "action" }); continue; }
        const b64 = b64FromArrayBuffer(await f.arrayBuffer());
        const res: any = await host.request("silent-night.room.upload", { sessionKey, name: f.name, dataBase64: b64 });
        if (res?.snapshot) applySnapshot(res.snapshot);
      }
    } catch (e) {
      host.ui.showToast({ message: `Upload failed: ${errMsg(e).slice(0, 160)}`, severity: "error", placement: "action" });
    } finally { uploading = false; }
  };

  // ---------- state application ----------
  const applySnapshot = (snap: Snapshot) => {
    if (disposed) return;
    const prevState = snapshot.state;
    snapshot = snap;
    if (snap.state === "open") {
      if (!openedOnce) {
        openedOnce = true;
        openedAt = snap.openedAt || Date.now();
        if (!timerTouched) {
          timerChoice = "120";
          expiresAt = openedAt + 120 * 60_000;
        }
      }
    }
    if (snap.state !== prevState) updateOpening();
    if (!openedOnce) updateOpening();
    roomChip.textContent = snap.roomName ? `room ${snap.roomName}` : "room";
    bandTitleEl.textContent = hostingKnown ? bandTitle(hosting) : "Classified \u00b7 OpenShell sealed room";
    modelPickLabel.textContent = hostingKnown ? modelPickerLabel(hosting) : "Model";
    modelChip.textContent = model.label || model.primary || (hostingKnown ? (hosting === "hosted" ? "hosted model" : "local model") : "model");
    renderTimerChoices();
    renderModels();
    renderTimer();
    renderFiles();
    renderConfig();
    scanChatCoverage();
    renderIssues();
    renderGate();
    renderLog();
    if (model.options.length && !chosenModel) chosenModel = model.primary;
  };
  const scanChatCoverage = () => {
    try {
      const known = new Set((snapshot.issues ?? []).map((i) => String(i.id)));
      const before = chatCovered.size;
      for (const el of chatDefault.querySelectorAll(".chat-group.assistant .chat-text")) {
        for (const m of (el.textContent || "").matchAll(/\bI\d+\b/g)) {
          if (known.has(m[0])) chatCovered.add(m[0]);
        }
      }
      if (chatCovered.size > before) renderIssues();
    } catch { /* ignore */ }
  };

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const poll = async () => {
    if (disposed || pollBusy || signal.aborted) return;
    pollBusy = true;
    try {
      const res: any = await host.request("silent-night.room.state", {});
      if (disposed || signal.aborted) return;
      if (res?.model) {
        model = res.model;
        hosting = model.hosting ?? "local";
        hostingKnown = true;
        if (!chosenModel) chosenModel = model.primary || "";
      }
      if (res?.snapshot) applySnapshot(res.snapshot as Snapshot);
    } catch { /* keep last state */ }
    finally { pollBusy = false; }
  };

  let tickTimer: ReturnType<typeof setInterval>;
  const tick = () => {
    if (disposed) return;
    renderTimer();
    if (openedOnce && !closing && !closedResult && timerChoice !== "until" && expiresAt !== null && Date.now() >= expiresAt) {
      void closeRoom("timer");
    }
  };

  renderTimerChoices();
  renderGate();
  renderFiles();
  renderConfig();
  renderIssues();
  renderLog();
  applySnapshot(snapshot);
  updateOpening();
  void poll();
  pollTimer = setInterval(() => void poll(), 1500);
  tickTimer = setInterval(tick, 500);
  const dispose = () => {
    disposed = true;
    if (pollTimer) clearInterval(pollTimer);
    clearInterval(tickTimer);
    defaultDispose?.();
    document.body.classList.remove("sn-room-active");
    root.replaceChildren();
  };
  return {
    update(_next: ControlUiViewContext<any>) { /* state stays live through polling */ },
    dispose,
  };
}

export default defineControlUiPlugin({
  id: PLUGIN_ID,
  activate(host) {
    activationHost = host;
    injectStyle();
    host.ui.registerReplacement({
      id: "room-workspace",
      label: "Private room",
      surface: "workspace",
      mount: (container, context) => mountWorkspace(container, context),
    });
    // Select our conditional workspace replacement in this browser runtime; non-room sessions inside
    // it just mount the built-in workspace unchanged.
    host.ui.selectReplacement("workspace", "room-workspace");
    host.ui.registerAction({
      id: "private-room",
      label: "Private room",
      placement: "composer",
      resolve: () => ({
        label: "Private room",
        disabled: !host.connection.canAdmin,
      }),
      run: async () => { await enterRoom(host); },
    });
    // Fallback trigger for /room typed in the built-in chat. Admin-only, same as incognito creation.
    const triggerPoll = async () => {
      if (!host.connection.connected || !host.connection.canAdmin || startPending) return;
      try {
        const res: any = await host.request("silent-night.room.trigger.take", {});
        if (res?.pending) await enterRoom(host, res.folder || undefined);
      } catch { /* ignore when disconnected or non-admin */ }
    };
    const triggerTimer = setInterval(() => void triggerPoll(), 1500);
    return () => {
      clearInterval(triggerTimer);
      try { host.ui.selectReplacement("workspace", null); } catch { /* ignore */ }
    };
  },
});
