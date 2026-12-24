import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Room } from "../dist/room.js";
import plugin from "../dist/index.js";

test("direct session actions cannot substitute for the approval tools", async () => {
  const actions = new Map(), hooks = new Map();
  plugin.register({
    id: "silent-night",
    session: { controls: { registerSessionAction: a => actions.set(a.id, a) } },
    on: (name, fn) => hooks.set(name, fn),
    registerGatewayMethod() {}, registerService() {}, registerTool() {}, registerCommand() {},
  });
  for (const id of ["room_door_request", "room_note_release"]) {
    const reply = await actions.get(id).handler({ payload: {} });
    assert.match(reply.result.message, /approval card/);
  }
  const before = hooks.get("before_tool_call");
  const door = await before({ toolName: "room_door_request" }, {});
  assert.deepEqual(door.requireApproval.allowedDecisions, ["allow-once", "deny"]);
  assert.equal((await before({ toolName: "room_note_release" }, {})).block, true);
});

test("only the accepted draft's own approval can save it", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sn-door-"));
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  // Stand in for the two gateway calls. Use the real HTTP listener, gate and outbox.
  for (const name of ["door-open.sh", "door-close.sh"]) writeFileSync(join(dir, name), "exit 0\n");
  let ready;
  const room = new Room({ roomDir: dir, doorPort: 0, roomName: "test", packDir: join(root, "pack"),
    outboxDir: join(dir, "saved"), say: async line => { if (line.includes("one note is waiting")) ready(); } });
  t.after(async () => { await room.stopListener(); rmSync(dir, { recursive: true }); });
  room.docsDir = join(root, "household");
  const original = readFileSync(join(root, "examples/run3-note.md"), "utf8");
  const corrected = original.replace("$40,000 (federal.salt_cap.mfj, 2026-12-17)", "$40,400 (federal.salt_cap.mfj, 2026-12-24)");
  async function submit() {
    const waiting = new Promise(resolve => { ready = resolve; });
    assert.equal((await room.openDoor()).ok, true);
    const origin = `http://127.0.0.1:${room.listener.address().port}`;
    const post = (path, body) => fetch(origin + path, { method: "POST", body });
    assert.equal((await post("/other", corrected)).status, 403);
    assert.equal((await post("/note", original)).status, 422);
    assert.equal(room.waitingNote(), null);
    assert.equal((await post("/note", corrected)).status, 200);
    await waiting;
    assert.equal(room.listener, null);
    assert.equal((await room.openDoor()).ok, false);
    return room.waitingNote();
  }
  const stale = await submit();
  room.waitingNote().onResolution("deny");
  const current = await submit();
  stale.onResolution("allow-once");
  assert.equal((await room.releaseNote()).ok, false);
  stale.onResolution("deny");
  current.onResolution("allow-once");
  assert.equal((await room.releaseNote()).ok, true);
  assert.equal((await room.releaseNote()).ok, false);
  assert.deepEqual(readdirSync(join(dir, "saved")), [`${current.sha256}.bin`]);
  assert.equal(readFileSync(join(dir, "saved", `${current.sha256}.bin`), "utf8"), corrected);
});
