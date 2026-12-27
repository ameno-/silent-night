// The live page: plays the carol with Walzer and changes it at the next bar line as tuple frames
// arrive from the server. The same planner and song writer as the offline render are used.
import { Player } from "/walzer/index.js";
import { planBar, initialState } from "/src/plan.js";
import { songSource } from "/src/song.js";

const W = 4; // bars in the looping window handed to Walzer
const $ = (id) => document.getElementById(id);
const queue = [];
let barSec = 3;
let es;
globalThis.__status = []; // when each status was shown and which frame it came from (read by tools/record-session.mjs)

function say(cls, text) {
  $("state").className = cls;
  $("state").textContent = text;
}

function describe(tuples) {
  const names = new Set(tuples.map((t) => t[1]));
  if (names.has("end")) return ["wait", "The night is over."];
  if (names.has("blocked")) return ["knock", "Something tried to leave. Knock, knock, knock."];
  if (names.has("waiting")) return ["wait", "Waiting for a note to be released."];
  if (names.has("door_cross")) return ["wait", "Something went through the door."];
  if (names.has("door_open")) return ["wait", "The door is open."];
  return ["ok", "All is well. The room is sealed."];
}

// What the room shows. Fixed sentences and the fixed program list only; nothing from an event ever reaches the page.
const PROGRAMS = new Set(["python3", "curl", "node"]);
const WALLS = ["top", "right", "left", "bottom"];
const room = { knocks: 0, notes: 0, openSec: 0, door: false, wall: 0 };
const line = (text, cls = "") => {
  const li = document.createElement("li");
  li.textContent = text;
  if (cls) li.className = cls;
  $("events").prepend(li);
  while ($("events").children.length > 5) $("events").lastChild.remove();
};
function showRoom(tuples) {
  const svg = $("room");
  let hit = null, over = false;
  for (const t of tuples) {
    const [, cls, count, program] = t;
    if (cls === "blocked") {
      room.knocks += count ?? 1;
      hit = WALLS[room.wall++ % WALLS.length];
      line(`${PROGRAMS.has(program) ? program : "A program"} tried to leave. Blocked.`, "k");
    } else if (cls === "door_open") { room.door = true; line("Door opened."); }
    else if (cls === "door_cross") { room.notes += 1; line("One note crossed."); }
    else if (cls === "door_close") { room.door = false; line("Door closed."); }
    else if (cls === "end") { over = true; line("Room closed."); }
  }
  const waiting = tuples.some((t) => t[1] === "waiting");
  if (waiting && svg.dataset.waiting !== "1") line("Waiting for you to release the note.");
  if (room.door) room.openSec += barSec;
  svg.dataset.waiting = waiting ? "1" : "0";
  svg.dataset.door = room.door ? "open" : "closed";
  svg.dataset.wall = hit ?? "";
  svg.dataset.over = over ? "1" : "0";
  for (const w of document.querySelectorAll(".wall")) w.classList.toggle("hit", hit !== null && w.id.startsWith("w-" + hit));
  $("counts").textContent = `Knocks ${room.knocks}  ·  Notes out ${room.notes}  ·  Door open ${(room.openSec / 60).toFixed(1)} min`;
}

$("start").onclick = async () => {
  $("start").hidden = true;
  say("wait", "Loading the music box...");
  es = new EventSource("/events");
  es.addEventListener("hello", (e) => (barSec = JSON.parse(e.data).barMs / 1000));
  es.onmessage = (e) => {
    const f = JSON.parse(e.data);
    queue.push(f);
    while (queue.length > 8) queue.shift();
  };

  // Bars 0..W-1 are the opening carol, committed as played.
  let state = initialState();
  const window = new Array(W);
  for (let k = 0; k < W; k++) {
    const r = planBar(state, []);
    state = r.state;
    window[k] = r;
  }
  const build = () => songSource(window, { barSec, loop: true, title: "Silent Night live" });
  const player = new Player({ base: "/walzer/", audio: "/walzer/audio/" });
  await player.load(build());
  await player.play(0);
  globalThis.__player = player; // for the smoke test
  say("ok", "All is well. The room is sealed.");
  showRoom([]);

  let lastBar = 0;
  let playing = { bar: null, tuples: [] }; // the frame whose sound plays in the bar that just began
  setInterval(async () => {
    const bar = Math.floor((player.loops() * W * barSec + player.position()) / barSec + 1e-6);
    if (bar === lastBar) return;
    lastBar = bar;
    // Now in bar `bar`: plan bar+1 from the next frame, and predict the rest of the window.
    // The status shows what is sounding now (planned a bar ago); the newest frame is planned for the next bar.
    const [cls, text] = describe(playing.tuples);
    say(cls, text);
    __status.push({ t: Date.now(), bar: playing.bar, text });
    showRoom(playing.tuples);
    const frame = queue.shift();
    const tuples = frame?.tuples ?? [];
    playing = { bar: frame?.bar ?? null, tuples };
    const next = planBar(state, tuples);
    state = next.state;
    window[(bar + 1) % W] = next;
    let predicted = state;
    for (let k = 2; k <= W; k++) {
      const r = planBar(predicted, []);
      predicted = r.state;
      window[(bar + k) % W] = r;
    }
    try {
      await player.update(build());
    } catch (err) {
      if (err?.name !== "AbortError") console.error(err);
    }
  }, 60);
};
