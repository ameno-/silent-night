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
| `plugin/tools/` | Run, record and check scripts used for the demo. |

This is a source snapshot. The issue finder (`calc/review.py`), the calculator and the sample household's documents are not in this repository yet, so a clone can't reproduce the demo. The plugin expects them under `roomCalc` and `roomDocs` (see `plugin/silent-night/openclaw.plugin.json`), and the fallback finder beside the pack.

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
