# Silent Night

A private room inside OpenClaw for the tax and estate questions you'd never type into a normal chat, sealed by NVIDIA OpenShell.

A **Private room** button opens a dedicated room chat with its own look. The household's documents go into an OpenShell sandbox that has no network. Every writable path is tmpfs, and the sandbox's swap is set to zero. You ask questions and get back one short note for your CPA and estate attorney. Before the note can leave, it has to pass seven deterministic checks. It then goes out through a door you open from an approval card: one program, one host port, at most three minutes. Closing the room deletes the sandbox and the room's chat state, then prints a certificate of destruction.

Built for the [OpenClaw Challenge: Round 2](https://dev.to/challenges/openclaw-2026-12-16). The demo household is fictional.

## Layout

| Path | What it is |
| --- | --- |
| `plugin/silent-night/` | The OpenClaw plugin: room view, door and release cards, note gate, certificate. See its README for configuration and commands. |
| `room/` | OpenShell sandbox setup, the tool-only policy, the door scripts, pre-flight checks and event reduction. |
| `door/send_note.py` | The only program the door lets out. |
| `agent/workspace/` | The room agent's instructions and skills. |
| `skills/` | `year-end-tax-md` and `estate-planning-md`, written clean-room (see `CLEANROOM.md`). |
| `pack/figures.json` | Sourced 2026 federal and Maryland figures the skills and gate cite. |
| `plugin/tools/` | Run, record and check scripts used for the demo. |

The issue finder (`calc/review.py`), the calculator and the sample household's documents are not in this repository yet. The plugin expects them under `roomCalc` and `roomDocs` (see `plugin/silent-night/openclaw.plugin.json`).

## Requirements

OpenClaw 2026.12.13 or later, OpenShell, Linux, and an OpenAI-compatible model server. The room is built for a local model. By default its model policy only offers providers on loopback or a private address.

## What it can't promise

The model runs outside the sandbox. OpenClaw sends it the whole conversation on every turn, including what the agent read from your documents. With a local model that text stays on your machine, but closing the room doesn't wipe the model server's memory or cache. With a hosted model, the text goes to the provider. The browser, the gateway and any model proxy run outside the room and can swap to disk.

## License

MIT. See `LICENSE`.
