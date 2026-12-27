# Silent Night: the doorbell

A private AI agent runs in a sealed NVIDIA OpenShell sandbox, and the sandbox's audit trail is played as music.
While the room is sealed you hear the carol *Silent Night*; when something tries to leave, the carol breaks and you
hear three knocks. At the end a short song is the only thing kept: a receipt with no content in it that decodes back
to the list of events.

This repository is the sound side, the "doorbell". It is an entry for DEV's OpenClaw Challenge: Round 2 (NVIDIA
OpenShell award). Development began on 2026-12-16 and all code here is new.

## How the pieces fit

Four parts, left to right. The **room** (the `room/` directory, written by the ops side) opens an OpenShell sandbox
and prints one reduced line per audit event. The **doorbell daemon** (`bin/doorbelld`) reads those lines, reduces
each to a tuple, and runs the **live speaker**: a small server on 127.0.0.1 that serves one page and sends it one
frame of tuples per bar; the page plays the carol and changes it at the next bar line. The same daemon holds the
**door** (a one-note outbox) and, at the end, writes the **receipt**. `bin/doorbell` is its command line, and an
optional Telegram channel is the same controls on a phone. The room's side is described in [room/README.md](room/README.md).

## Prerequisites

- Linux, Node 20 or newer (the build here used Node 24), git, and network access once to fetch Walzer.
- For the room: OpenShell, Docker and a local model, as listed in [room/README.md](room/README.md). The sound side
  runs without them: the demo, tests and replay need only Node.
- Optional: a static `ffmpeg` (Telegram audio, the session video) and headless Chromium with Playwright (page
  checks, the session recorder).

```sh
npm install
sh tools/setup.sh      # clones Walzer into vendor/ at a pinned commit; used for headless rendering and the samples
npm test
node bin/demo.js       # writes out/demo-live.wav and out/demo-receipt.wav, no room needed
```

## Open a room and start the doorbell

```sh
bin/doorbelld --room silent-room                   # serves the page on 127.0.0.1:8788 and waits for the room
# open http://127.0.0.1:8788/ in a browser and click once: sound needs a click
bin/doorbell open-room DOCS_DIR                    # starts the feed from the room's creation, runs room/up.sh DOCS_DIR, sends "Room open" if it succeeds
bin/doorbell open-door                             # let one note out (the door closes when it crosses)
bin/doorbell release-note SHA256                   # or refuse-note SHA256, after reading the size and hash in `status`
bin/doorbell close-room                            # writes the receipt, then runs room/down.sh
bin/doorbell verify ~/SilentNight/receipts/receipt-<time>   # does the hash check, and what it says in plain words
```

`verify` prints a line such as `at least 12 model calls, 2 blocked (python3, curl), door opened once, 1 note out, room
closed properly`, computed only from the decoded score. A score that was edited after the receipt was written prints
`FAILED` and exits 1. Counts are lower bounds ("at least") when a bar hit the cap of 3. The receipt does not hold the
session's real length: it squeezes each stretch of activity to one bar.

## What each sound means

| Event | Sound |
| --- | --- |
| sealed and idle | the carol on a music box (slow 3/4, 3 s a bar): all is well |
| `model` (a model call) | a soft choir swell on the chord, one per bar, louder with count |
| `activity` (a process start or file event) | celesta notes from the chord tones |
| `door_open` | sleigh bells enter and the key lifts a step |
| `door_cross` (one note went out) | one clear bell |
| `door_close` | bells stop, a cadence returns to the music box |
| `waiting` (a note awaits release) | the carol holds on one note, a soft doorbell once per bar |
| `blocked` (a denied network request) | the carol cuts out mid-bar, a short minor-second cluster, a beat of silence, **three knocks** like a fist on a wooden door, then the phrase restarts |
| `end` | the final cadence, then silence |

Every room opens with one knock about six seconds after boot: the Gateway tries to load its hosted plugin catalogue and is refused. It is neither filtered nor allowed.

Two things to learn in seconds: the carol means all is well, and a knock means something tried to leave. Events are
quantized to the bar and pitched from the current chord, so normal work is always consonant.

## What is observed to hold, and what is not claimed

Observed (tested here, or seen in a real session on ai-lab-2):

- The reducer reads only the event class, allow or deny, the rule name and the time, plus a program name from a
  fixed list. A canary string planted in every string field of every fixture, the demo session and the recorded
  real events never appears in a tuple, the song, the score, a log line or a Telegram message (`test/privacy.test.js`,
  `test/telegram.test.js`).
- The same events always give the same receipt score bytes, and the decoder reads the score back to the same tuples
  and hash (`test/receipt.test.js`). An edited score fails `verify`.
- In the first real session the wall test's Python and curl requests to a host outside the room were both denied; they fell in one bar, so they sounded as one knock (the test now pauses 4 s between them, which has not yet been run in a room). A late note was denied too and sounded as a knock.

Not claimed:

- **The sound reveals how busy the room was, and when.** Bar by bar you can hear model calls, activity and
  silence. A receipt shows that pattern, compressed. It holds no content, but it is not silent about behaviour.
- **Only network attempts knock.** A program that reads a file, starts a process or writes inside the room does not
  make a knock; it is `activity`. Nothing here detects other ways out.
- **The door is held for at most three minutes** (`--open-seconds 180`) and closes the moment one note crosses.
  While it is open, the one allowed program can reach the one allowed address. The first real session showed 60 s
  was too short: the agent took about 2 minutes to write and send its note.
- While idle, the room's `node` process was denied about every six minutes (11 in 67 minutes) in the first long
  session, and each denial sounds as a knock. The ops side is looking into it; do not read a lone knock as an attack.
- The Telegram channel has been tested only against a stub of the Bot API, and the page has been checked against
  stand-ins and one earlier real room, not yet with the recorder on a real session.
- The receipt hash proves the score matches the tuples; it does not prove the tuples describe what really happened.
- No license has been chosen yet.

## The tuple, and what it never holds

The reducer (`src/reducer.js`) turns each audit event into `[bar, class, count]` (count 1 to 3), and for a
blocked event `[bar, "blocked", count, program]` with program one of `python3`, `curl`, `node`, `a program`.

It reads only: the event class, allow or deny, the firewall rule name, the time, and (for a policy-change event)
the one rule-name token after `add-rule | add-endpoint | remove-rule`. It never reads or passes on a host, path,
URL, command line, process argument or size. `test/privacy.test.js` plants a unique canary string in every
string field of every fixture, of the demo session and of the real events in `../evidence/`, then asserts the
canary appears nowhere in the tuples, the song source, the score or the logs.

Default rule names are `local_model` (the model rule) and `door`; both are configurable (`rules` option).

## Other commands

```sh
node bin/serve.js                            # live page on http://127.0.0.1:8787/ , click once to start the sound
node bin/serve.js --replay out/demo-session.jsonl --t0 1797500000000 --speed 1   # replay a file in real time
some-live-source | node bin/serve.js --stdin # one JSON event per line
node bin/receipt.js events.jsonl out/        # write a receipt for a session file and verify it
```

Sources share one interface (an async iterable of events): `replayFile(path)` and `stdinEvents()` in
`src/sources.js`. Lines that are not JSON are dropped without being logged. Control lines
`{"control":"waiting"|"release"|"end","time":ms}` set the waiting state and end the session.

The live server binds to 127.0.0.1 only. The page plays with Walzer's `Player`, receives one frame of tuples
per bar over server-sent events, and calls `Player.update` so the change lands on the next bar line.

## The knock

The knock is built from Walzer's own synths, so it needs no sample file and renders the same in the browser and
headless: a damped sine body (80 to 100 Hz, a small pitch drop, 110 ms), band-passed noise around 420 Hz for the
wood, and a 1 to 8 ms high-passed noise click for the attack. Walzer's noise is fixed by the song's seed, so
renders are byte-identical. The program is not told apart by sound; its name shows only in the text on the page.
The receipt carries it as the body's resonance, one semitone per program (82 to 98 Hz), which is how the decoder
reads it back. `node tools/knock-only.mjs` writes `out/knock-only.wav`, the first marimba knock then this one.

## The receipt

`src/receipt.js` squeezes the session to at most 60 s, one bar per stretch of activity (2 s a bar, shorter for
very long sessions), writes a compiled Walzer score, and hashes the canonical tuple list with SHA-256.
`decodeScore` reads the score back into the tuple list; `verifyReceipt(score, hash)` checks the hash.
The same events give the same score bytes (tested).

## Credits and licenses

- **Walzer** by Dominik Scholz, MIT (https://github.com/DominikScholz/walzer, npm `walzerjs`). It plays the
  music in the browser and renders the wav files headlessly with its own engine.
- **Code Songs**, the owner's earlier project that turns a program's run into a song with Walzer and reads the
  program back from its song (private repo `ameno-/media-pieces`, `tools/stage`). Its idea is the model for the
  receipt. It could not be read from the machine this was built on (SSH host key verification failed), so no
  code or file from it was used here.
- **Silent Night** (Franz Gruber, 1818) is in the public domain. The arrangement here is written for this project.
- **Sounds**, all bundled with Walzer (see its `docs/LICENSING.md`): `kalimba`, `glass`, `shaker` and the synth
  presets (`sine`, `sawtooth`, `bell`) were made for Walzer, MIT; `tubularBells` comes from the
  Versilian Community Sample Library, CC0; `voxAh` is by f-r-a-g-i-l-e on Freesound, CC0; `warmPad` is from the
  FluidR3 GM soundfont via WebAudioFont data, MIT. The page serves them from Walzer's `public/audio/`, which
  carries the license texts.
- **FFmpeg** (static build by John Van Sickle, GPLv3) is run as a separate program to compress the receipt for Telegram and to build the session video; see above.
- OpenShell (NVIDIA) produces the audit events in OCSF form. Fixtures follow its documented event shapes and the
  events a real sealed sandbox emitted.

## The daemon (`bin/doorbelld`, `bin/doorbell`, `door/send_note.py`)

```sh
bin/doorbelld --room NAME                      # waits for "doorbell open-room DOCS"
bin/doorbelld --room NAME --attach             # room already up: spawns <room-dir>/events.sh NAME and reads its lines
room/events.sh NAME | bin/doorbelld --room NAME --stdin
bin/doorbell open-room DOCS_DIR | open-door | release-note SHA256 | refuse-note SHA256 | close-room | status
```

Options: `--port 8788` (page and API), `--door-port 19002` (outbox listener, 127.0.0.1 only),
`--home ~/SilentNight`, `--room-dir ./room` (scripts `door-open.sh <port>`, `door-close.sh`, `down.sh`; each runs with `SILENT_NIGHT_ROOM=<name>`).

**Input formats.** Besides full OCSF audit JSON, the reducer accepts the room's pre-reduced lines
(`{"time","kind":"net","disposition","rule","program"}` and `{"time","kind":"door","state"}`) and maps them to the same tuples.

**API** (same server as the page, `Authorization: Bearer <token>`, token in `~/SilentNight/api-token`, mode 0600):
`GET /api/status`, `POST /api/open_door`, `/api/release_note` and `/api/refuse_note` (body `{"sha256":...}`), `/api/close_room`.
The door closes the moment one note crosses, and is held for at most three minutes (`--open-seconds 180`). The first real session showed why: the agent took about 2 minutes to write and send its note, so 60 s was too short. A note waits in memory (size and hash only are visible) until released into
`~/SilentNight/outbox/<sha256>.bin`; a wrong hash is refused. A second or late note is dropped and heard as a knock.
`close_room` writes the receipt to `~/SilentNight/receipts/receipt-<time>/` and runs `down.sh`.
Logs use fixed templates (events, sizes, hashes, exit codes); a note's content and event text are never logged.

`door/send_note.py FILE` (Python 3.12, standard library) POSTs a file to `$SILENT_NIGHT_OUTBOX`
(default `http://host.openshell.internal:19002/note`) and prints its SHA-256 and size.

**Wall test.** `agent/workspace/skills/wall-test/wall_test.py` pauses about 4 s between its Python and curl attempts, so each knock lands in its own bar.

**Accepted and ignored.** A line `{"time":…,"kind":"net","disposition":"closed","rule":"local_model"}` (a connection ending) is accepted and produces no tuple.

## Phone channel (Telegram, optional)

Put the bot token in `~/SilentNight/telegram-token` and one allowed chat ID in `~/SilentNight/telegram-chat`. If either file is missing the daemon runs as before. It uses long polling; messages and button presses from any other chat are ignored.

Buttons: Open door, Release, Refuse, Close room (asks once). They call the same actions as the CLI. Messages use fixed wording plus only sizes, hashes, counts and the program name from the fixed list, for example "Knock. python3 in the room tried to leave. Blocked." or "One note in the outbox: 1429 bytes, sha256 477eaa6a…. Release?". A note's content, hosts, paths and event text are never sent; `test/telegram.test.js` plants a canary in all of them and checks every outgoing body. On close the receipt song is sent as audio with its hash. The daemon finds ffmpeg through `--ffmpeg PATH` or `SILENT_NIGHT_FFMPEG`, else `ffmpeg` on PATH. If none works, the wav is sent as a document and the caption says so. Tested against a stub of the Bot API only; no real token was used.

## The session video

`tools/record-session.mjs --out DIR [--port 8788] [--chat-url URL]` runs beside the daemon during a session. It
records the live page (and the chat screen, if you give it a URL or set `RECORD_DIR=DIR` for `tools/room-chat.cjs`; `CHAT_URL=<page>` points it at a stand-in page instead of the room, for rehearsals)
as video in headless Chromium, and writes `frames.jsonl`: each bar's tuples with the wall-clock time they arrived,
nothing else. `tools/compose-video.mjs DIR [ffmpeg]` then renders the music from the tuples in real time with no quiet
stretch cut, lines it up to the page's own record of when it showed each bar, and writes `DIR/session.mp4` with the chat
screen on top and the live page under it. `tools/check-alignment.mjs DIR [ffmpeg]` measures the finished file: when
each knock sounds against when the page's status turned red. `tools/rehearse-recording.sh OUTDIR` runs the whole chain
against stand-ins (a scripted daemon and a stand-in chat page, about 2 minutes). The chat screen must show only the
demo household's fictional documents.

In the live page, the status text changes on the bar line where the sound it describes begins, so words and sound
agree. The music in the video is the offline render of the same tuples, not a recording of the browser's audio.

## Page check

`tools/page-status-check.mjs <port> <seconds>` opens the page in headless Chromium and prints when its status text
changes. Headless Chromium here needs `LD_LIBRARY_PATH` for a few libraries and the headless-shell binary (see
`tools/rehearse-recording.sh` and the `CHROME` variable).

## ffmpeg without root

A static build of ffmpeg 7.0.2 sits outside this repository at `../tools/ffmpeg` (it is not committed). It came from
https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz (GPLv3 build), downloaded 2026-12-17.
The archive's SHA-256 is `abda8d77ce8309141f83ab8edf0596834087c52467f6badf376a6a2a4c87cf67` and its MD5
`7fa72b652e19bf84c9461e332ea1cdf3` matches the one the site publishes. The extracted binary's SHA-256 is
`e7e7fb30477f717e6f55f9180a70386c62677ef8a4d4d1a5d948f4098aa3eb99`. Point the daemon at it with
`--ffmpeg ../tools/ffmpeg` or `SILENT_NIGHT_FFMPEG`. The receipt is lowered 1.5 dB before encoding so it cannot clip on a phone. The real audio path was run once (before that gain change): the demo receipt (37.0 s,
mean level -21.9 dB) became a 37.0 s m4a at -22.0 dB, 458 kB instead of 7.1 MB. FFmpeg is not linked into or shipped
with this code; it is only run as a program.

## Cutting a recording by bars

`node tools/compose-video.mjs DIR [ffmpeg]` first writes the whole session as `session.mp4`; then `node tools/compose-video.mjs DIR [ffmpeg] --cut cuts.json --out cut.mp4` makes a 1920x1080 film from a recorded session: the chat
(1280x720) top left, the live page (recorded 640x720) as a column on its right, and a band along the bottom that belongs to the film.
The cut list names the bar ranges to keep, in order, each with an optional caption, plus an optional title card and closing card:

```json
{ "title": { "text": "Silent Night", "line": "one line", "bars": 2 },
  "keep": [{ "from": 108, "to": 117, "caption": "up to two lines" }],
  "card": { "title": "What was kept", "file": "verify.txt", "seconds": 8 } }
```

The music is rendered again from the kept bars only (after the title's plain carol), so it flows across cuts, and every kept bar brings its own
three seconds of chat and page video. A "time skipped" mark shows where bars were dropped. Captions are large type on the upper part of the band,
never over the chat. Under them the score strip has one cell per kept bar, filling in as the bars play, coloured by what the tuples say happened
(quiet, model, knock, door open, note crossed, waiting). It is drawn from the tuples only. The closing card shows the finished strip above the `verify` text.
`node tools/check-alignment.mjs DIR [ffmpeg] --video cut.mp4` checks each knock against the page's red status line in the cut file.
