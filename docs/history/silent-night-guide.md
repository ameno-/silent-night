> Historical snapshot. For current behavior, limits and verification see [the handoff](../handoff.md).

# Silent Night: how it is built

Silent Night is one sealed sandbox with three small pieces around it: a room that holds the agent, a doorbell that turns the wall's events into music, and a door you open for one note. It ran end to end three times on ai-lab-2 on 2026-12-17. Nothing is pushed or published. The rough cut is the first thing below.

## The cut

![Rough cut 2: the third real session in 2 minutes 23 seconds](../../archive/doorbell/rough-cut-2.mp4)

| | |
| --- | --- |
| What it is | The third recorded session, cut on bar lines to 2:23, widescreen |
| On screen | The real chat on the left, the live page on the right, captions and a score strip below |
| Sound | Rendered from that session's recorded events, with the fist-on-door knock |
| Original file | `~/dev/openclaw-challenge/evidence/e2e-3/rough-cut.mp4` on ai-lab-2 |
| Still missing | Your phone, any narration, and your wording for the captions |

Nobody has heard it yet. The pacing, the knock and how the carol joins across cuts are yours to judge.

## At a glance

| | |
| --- | --- |
| What it does | A private agent reads your papers in a room that can reach only a local model. You hear what it does |
| Where it lives | ai-lab-2, under `~/dev/openclaw-challenge/` |
| State | Three full sessions recorded, a post drafted, 34 tests passing by the builder's last report |
| Built by | Two builder threads on ai-lab-2. Both are archived now |
| What this guide rests on | The builders' reports and the files I pulled into this thread. It is not a fresh read of the repository |

## How it fits

[Content never leaves the room; the doorbell and your phone get only event types](silent-night-layout.html)

| Part | Its job | Where it runs | Main code |
| --- | --- | --- | --- |
| Room | Holds all of OpenClaw, the agent and your documents | An OpenShell sandbox, in memory, capped at 6 GB with no swap | `room/up.sh`, `room/down.sh` |
| Wall | Refuses every connection except the model and, while open, the door | OpenShell 0.1.12 | `room/policy/room.yaml` |
| Model bridge | Passes prompts to your `inkling` model | The host, on the Docker bridge address | Started by `room/up.sh` |
| Doorbell | Turns events into music, holds the note, writes the receipt | A host program on 127.0.0.1 | `bin/doorbelld`, `src/` |
| Door | Lets one note out | A rule added for three minutes at most | `room/door-open.sh`, `door/send_note.py` |
| Receipt | A short song and a hash, kept after the room is gone | `~/SilentNight/receipts/` | `src/receipt.js` |

The black lines carry content and stay inside the room, apart from the one dashed line. The blue lines carry only event types. The phone is drawn but not connected: the Telegram code exists and has never run with a real bot.

## One session, step by step

[Content leaves the room once, as a note you release; everything else the doorbell gets is an event type](session-steps.html)

Read it top to bottom. Each step shows the command or rule behind it when you select it. The table beside it shows what the doorbell holds after that step, and it holds content only between steps 11 and 14.

## How an event becomes sound

[Only 4 of 9 facts about a request leave the audit reader; hosts, paths and command lines stop there](event-to-sound.html)

| What happens in the room | Tuple class | What you hear |
| --- | --- | --- |
| Nothing | none | *Silent Night* on a music box, 3 seconds a bar |
| The model is called | `model` | A soft choir swell |
| Something tries to leave and is refused | `blocked` | The carol cuts out, a clash, three knocks |
| You open the door | `door_open` | A shaker enters and the key lifts a step |
| The note crosses | `door_cross` | One clear bell |
| The door closes | `door_close` | A cadence back to the music box |
| A note waits for your release | `waiting` | The carol holds one note, a soft doorbell each bar |
| The room closes | `end` | The final cadence, then silence |

The outlined box is the one to trust or distrust: `room/events.sh` is the only code that reads raw audit text. One more class, `activity`, exists for program and file events. The real room produces none, so it has never sounded in a real session.

## Where the code lives

```text
~/dev/openclaw-challenge/
├─ silent-night/                 the repository, local commits only
│  ├─ room/                      the sealed room
│  │  ├─ up.sh  down.sh  status.sh      open, close, inspect a room
│  │  ├─ events.sh                      the only reader of raw audit text
│  │  ├─ door-open.sh  door-close.sh    prover check, then add or remove the door rule
│  │  ├─ policy/room.yaml               the one starting rule: local_model
│  │  ├─ sweep.sh                       the no-trace test
│  │  ├─ forwarder-stop.sh              stops the bridge to your model
│  │  └─ README.md
│  ├─ src/                       the doorbell's core
│  │  ├─ reducer.js                     event to tuple
│  │  ├─ carol.js                       the Silent Night note table
│  │  ├─ song.js                        tuples to music
│  │  ├─ receipt.js                     score, hash, decoder
│  │  └─ sources.js                     replay a file or follow a live stream
│  ├─ bin/
│  │  ├─ doorbelld                      the daemon: live page, outbox, commands, Telegram
│  │  ├─ doorbell                       the commands you type
│  │  └─ demo.js                        two demo songs, no room needed
│  ├─ door/send_note.py          runs inside the room and posts one note
│  ├─ agent/workspace/           the agent's instructions and its two skills
│  ├─ demo/hollis/               the fictional household's documents
│  ├─ tools/                     session recorder, video cutter, alignment check
│  ├─ test/                      the tests, including the canary test
│  └─ post/                      post draft, claims list, OpenShell feedback
└─ evidence/                     session recordings, sweeps, prover and door runs
```

The room builder owned `room/`. The sound builder owned everything else. Each file above was named in a builder's report; a few helper scripts are left out because I never saw their paths.

## How to run it

```sh
cd ~/dev/openclaw-challenge/silent-night
export PATH=$HOME/.local/node/bin:$PATH

node bin/demo.js                      # two demo songs, no room needed
npm test                              # the tests

bin/doorbelld --room silent-room      # then open http://127.0.0.1:8788/ and turn on the sound
bin/doorbell open-room demo/hollis    # creates the sealed room
bin/doorbell open-door                # one note may cross, three minutes at most
bin/doorbell release-note <sha256>    # or refuse-note <sha256>
bin/doorbell close-room               # writes the receipt, deletes the room
bin/doorbell verify <receipt folder>
```

These are the commands from the builders' reports and the post draft. I have not typed them myself. Opening a room needs passwordless sudo and the model bridge, which is running now.

## What is shown, and who checked

| Claim | Evidence on ai-lab-2 | Who checked |
| --- | --- | --- |
| The agent runs inside the wall and answers from the local model | `evidence/e2e-1`, `e2e-2`, `e2e-3` | Builders ran it. I read the session notes and saw video frames |
| An idle room is quiet after one knock at boot | `evidence/e2e-2`, `evidence/idle-knock` | Builders. I read the event lists |
| One note crosses with matching hashes | `evidence/e2e-2`, `e2e-3` | Builders. I saw the hash on screen in the video |
| The prover says within, within, exceeds for three policies | Prover runs in `evidence/` | Room builder only |
| No content reaches the sound | The canary test in `test/` | Sound builder only |
| The receipt decodes and matches its hash | `verify.txt` in each session folder | Sound builder. I saw the output on the closing card |
| No trace in the listed files or freed disk blocks; swap not covered | `evidence/sweep-*-full-*` | Room builder only |
| The carol's notes are right | `src/carol.js` | I read the note table against the tune |
| It sounds right | none | Nobody. It needs your ear |

Four of these nine rest on one builder's report alone. Any of them can be rerun once a builder thread is back.

## Decisions

Open decisions. Answer each one in its chip. The selected value is the recommendation.

- **Builder threads**: {{dropdown:*Restore the two archived builders:blue|Start new builders}}. Why: they hold the context of everything above. Blocks: every further change on ai-lab-2, and a fresh read of the repository for this guide.
- **The knock**: {{dropdown:*Keep the fist-on-door knock:blue|More wood, less click}}. Why: it measures 7 dB louder than the old one; only your ear can say if it reads as a fist. Blocks: the final cut.
- **Model for filming**: {{dropdown:*Your running inkling model:blue|An NVIDIA Nemotron model}}. Why: inkling works today. Blocks: filming only.
- **Phone**: {{dropdown:*Telegram bot you create:blue|No phone scene}}. Why: the code is built and untested with a real bot. Blocks: the phone scene.
- **Model bridge**: {{dropdown:*Leave it up until filming:blue|Stop it now}}. Why: any container on ai-lab-2's default Docker network can reach `inkling` through it with no key. Blocks: nothing.
- **License**: {{dropdown:*MIT:blue|Apache 2.0|Keep it unlicensed}}. Why: the music engine is MIT, and a public repo helps the entry. Blocks: making the repository public.

## Appendix: words used here

| Word | Meaning here |
| --- | --- |
| OpenClaw | The open-source assistant the challenge is about. Here all of it runs inside the room |
| OpenShell | NVIDIA's sandbox. It decides which connections a program inside may make, and logs each decision |
| Sandbox, room | One OpenShell container group holding OpenClaw, kept in memory |
| Policy rule | One allowed route: a destination, a request type, and the programs that may use it |
| Prover | OpenShell's checker. It says whether a policy stays inside a limit you wrote, with an example when it does not |
| Audit event | One logged decision by the wall: a request allowed or denied |
| Tuple | What the doorbell keeps of an event: bar number, class, count, and for a refusal the program |
| Bar | Three seconds of the carol. Events are placed in the bar they arrive in |
| Receipt | The session's tuples as a short song, with a SHA-256 of the tuple list |
| Canary | A unique made-up string planted to see where content ends up |

## Appendix: limits to keep in mind

| Limit | Detail |
| --- | --- |
| The sound is not silent about everything | It carries no words, but it shows how busy the room was and when |
| Only network attempts knock | Denied file reads and writes left no audit event in a deliberate test |
| The door is not instant | It can stay open for up to three minutes, for one program and one port |
| No real attack was blocked | The model reported the planted line and did not act. The blocked actions are the fire drill and a late note |
| No trace has a scope | Listed files and freed blocks on the main disk. Swap is not covered, and ai-lab-2's swap is not encrypted |
| The hash is not a witness | It shows the score matches the tuples, not that the tuples describe what happened |
