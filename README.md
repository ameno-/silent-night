# Silent Night

A private room inside OpenClaw for the tax and estate questions you'd never type into a normal chat, sealed by NVIDIA OpenShell.

A **Private room** button opens a dedicated room chat with its own look. The household's documents go into an OpenShell tool sandbox that starts with no outbound network permissions. Its working paths are tmpfs, and its container is configured not to swap. You ask questions and get back one short note for your CPA and estate attorney. You approve the door to send a draft to the host: an OpenShell rule lets Python 3.12 POST to one host endpoint, and the plugin removes it after one note is accepted or after three minutes. The host runs seven deterministic checks on format, cited figures and issue IDs, then you approve saving the note to the outbox. The Close button requests sandbox and chat cleanup and shows a closing receipt.

Built for the [OpenClaw Challenge: Round 2](https://dev.to/challenges/openclaw-2026-12-16). The demo household is fictional. This is a demo: use fictional data until the limits below are fixed.

## Layout

| Path | What it is |
| --- | --- |
| `plugin/silent-night/` | The OpenClaw plugin: room view, door and release cards, note gate, certificate. See its README for configuration and commands. |
| `room/` | OpenShell sandbox setup, the tool-only policy, the door scripts, pre-flight checks and event reduction. |
| `door/send_note.py` | The supplied sender. The door rule allows Python 3.12 to POST to one host endpoint. |
| `agent/workspace/` | The room agent's instructions and skills. |
| `skills/` | `year-end-tax-md` and `estate-planning-md`, written clean-room (see `CLEANROOM.md`). |
| `pack/figures.json` | Sourced 2026 federal and Maryland figures the skills and gate cite. |
| `calc/` | The rule-based issue finder (`review.py`) and the tax calculator (`python3 -m calc`). |
| `household/` | The fictional Bexley household's documents. |
| `examples/run3-note.md` | The note released in the recorded run. |
| `examples/run3-figures.json` | The figures pack as the recorded run used it. |
| `tools/check.mjs` | The offline check. |
| `room/self-destruct-verify.sh` | The live check of the room's walls, local-model route and timer self-destruct. |
| `plugin/tools/` | Run, record and check scripts used for the demo. |

## Check it in a minute, offline

You need Node.js 23.6 or later and Python 3. No Docker, OpenShell, model, account or `npm install`.

```sh
git clone https://github.com/ameno-/silent-night && cd silent-night
node tools/check.mjs
```

It runs the issue finder on the fictional household (18 issues, no model), replays the note released in the recorded run through the plugin's real gate (7 of 7), then removes the note's lines about one issue and shows the gate blocking it (6 of 7). Finally it replays the note against the corrected pack and the gate blocks it (6 of 7): the recorded run's pack had the 2025 SALT cap ($40,000) instead of the 2026 figure ($40,400, 26 U.S.C. 164(b)(7)). The gate checks the note against the pack, not against the law. `examples/run3-figures.json` is the pack as the run used it.

The live room also needs OpenShell, Docker and a model server. The plugin reads the calculator, finder and documents from `roomCalc` and `roomDocs` (see `plugin/silent-night/openclaw.plugin.json`).

## The self-destructing room, verified

`room/self-destruct-verify.sh` checks the room's core on a host with OpenShell, Docker and a local model server. The room's only network rule lets `/opt/node/bin/node` POST to the local model's chat endpoint. A host systemd timer, not a script or a UI, destroys the sandbox. The run on 24 Dec 2026 passed 11 of 11 ([`examples/self-destruct-verify-20261224T041105Z.txt`](examples/self-destruct-verify-20261224T041105Z.txt)):

- node reached the local model (Muse Glimmer 1.5, HTTP 200);
- curl to the same endpoint, node to the model server's `/slots`, and node and curl to example.com and api.openai.com were all refused;
- the timer destroyed the sandbox 151 s after creation, with no containers left;
- a planted phrase sent in the prompt had no match afterwards in OpenShell's state, the gateway journal, Docker's container logs, the model server's log, `/dev/shm` or `/tmp`. Swap wasn't searched.

This verifies the room's walls, model route and self-destruct. It doesn't run the full OpenClaw room agent inside the sandbox.

## Requirements

Tested on OpenClaw 2026.12.13 with OpenShell and its prover, Docker, SSH, Python 3 with PyYAML, Linux, and an OpenAI-compatible model server. The room is built for a local model: configure the room agent with one. The plugin labels each model local or hosted by its address; it doesn't filter them.

## What it can't promise

- The model runs outside the sandbox. OpenClaw sends it the current context on every turn, which can include document excerpts from tool output. Where that goes depends on the endpoint you configure; closing the room doesn't clear the model server's memory, cache or logs.
- Tool results and the full draft reach OpenClaw on the host before either approval.
- The plugin copies documents into the agent's host workspace, which can be on disk; cleanup is best effort.
- The host door listener keeps running after the rule is removed, and release isn't bound to the approved hash.
- The self-destruct timer runs while the room view is open. `/room close` does less cleanup than the Close button.
- The closing receipt reports events and requested cleanup. It is not proof of erasure.
- The browser, the gateway and any model proxy run outside the room and can swap to disk.

## License

MIT. See `LICENSE`.
