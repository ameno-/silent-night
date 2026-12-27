// The live speaker: a small server on loopback that serves one page and streams one frame per
// bar ({bar, tuples}) over server-sent events. Frames hold only tuples, never event content.
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Reducer } from "./reducer.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".flac": "audio/flac", ".txt": "text/plain" };

// URL prefix -> folder. Walzer's library, engine and sample files are served from here so the
// page works offline.
const MOUNTS = [
  ["/walzer/audio/", join(root, "vendor/walzer/public/audio")],
  ["/walzer/engine/", join(root, "node_modules/walzerjs/public/engine")],
  ["/walzer/", join(root, "node_modules/walzerjs/dist-lib")],
  ["/src/", join(root, "src")],
  ["/", join(root, "page")],
];

function serveFile(req, res) {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const [prefix, dir] = MOUNTS.find(([p]) => path.startsWith(p)) ?? [];
  const rel = path === "/" ? "index.html" : path.slice(prefix.length);
  const file = normalize(join(dir, rel));
  if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  createReadStream(file).pipe(res);
}

/**
 * Starts the speaker. Returns { ingest(event), close(), port }.
 * The session bar clock runs here: events land in the bar that is open when they arrive.
 */
export async function startSpeaker({ port = 8787, barMs = 3000, rules, route, onFrame } = {}) {
  const reducer = new Reducer({ rules });
  const clients = new Set();
  let bar = 0;
  const server = createServer(async (req, res) => {
    if (route && (await route(req, res))) return; // the daemon's control API
    if (req.url === "/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(`event: hello\ndata: ${JSON.stringify({ barMs })}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    serveFile(req, res);
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(port, "127.0.0.1", ok));
  const closeBar = () => {
    const tuples = reducer.closeBar(bar);
    const frame = `data: ${JSON.stringify({ bar, tuples })}\n\n`;
    for (const c of clients) c.write(frame);
    onFrame?.(bar, tuples);
    bar += 1;
  };
  const tick = setInterval(closeBar, barMs);
  return {
    port: server.address().port,
    ingest: (event) => reducer.ingest(event, bar),
    control: (name) => reducer.ingest({ control: name }, bar),
    /** Close the open bar now (used at the end of a session). */
    flush: closeBar,
    bar: () => bar,
    close: () => {
      clearInterval(tick);
      for (const c of clients) c.end();
      server.close();
    },
  };
}
