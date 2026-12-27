// The outbox listener: takes exactly one POSTed note while the door is open and holds it in
// memory. A second note, or one that arrives while the door is shut, is dropped and reported.
import { createServer } from "node:http";
import { createHash } from "node:crypto";

export const MAX_NOTE_BYTES = 25 * 1024 * 1024;

/**
 * onNote(buf, sha256) gets the one accepted note. onDrop() is called for every refused or
 * failed upload, so the daemon can count it as blocked. Nothing here logs or keeps a body.
 */
export function createOutbox({ onNote, onDrop, maxBytes = MAX_NOTE_BYTES }) {
  let server = null;
  let accepting = false; // door is open and no note has been reserved yet
  const drop = (res, code) => {
    onDrop();
    res.writeHead(code, { connection: "close" }).end();
  };
  const handler = (req, res) => {
    if (req.method !== "POST" || !accepting) return drop(res, 403);
    accepting = false; // reserve: only one note per opening
    const chunks = [];
    let size = 0;
    let over = false;
    req.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) over = true;
      else chunks.push(c);
    });
    req.on("aborted", () => {
      chunks.length = 0;
      accepting = true; // the failed upload frees the slot
    });
    req.on("end", () => {
      if (over) {
        accepting = true;
        return drop(res, 413);
      }
      const buf = Buffer.concat(chunks);
      const sha = createHash("sha256").update(buf).digest("hex");
      res.writeHead(200, { "content-type": "text/plain" }).end(`sha256=${sha} size=${buf.length}\n`);
      onNote(buf, sha);
    });
  };
  return {
    get port() { return server?.address()?.port ?? null; },
    get listening() { return server !== null; },
    async start(port) {
      if (server) return;
      server = createServer(handler);
      await new Promise((ok, fail) => server.once("error", fail).listen(port, "127.0.0.1", ok));
    },
    setAccepting(v) { accepting = v; },
    async stop() {
      const s = server;
      server = null;
      accepting = false;
      if (s) await new Promise((ok) => { s.close(ok); s.closeAllConnections?.(); });
    },
  };
}
