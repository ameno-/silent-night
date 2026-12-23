# Silent Night (OpenClaw plugin)

When an OpenClaw session runs inside an OpenShell sandbox and the sandbox refuses a network call, this plugin says so in that session's chat, tells the agent, and lets the user open a narrow, time-limited door from an approval card. It also adds the **Private room** native Control UI view: one dedicated `room` agent runs in OpenClaw's Gateway, and its tools run inside a sealed OpenShell sandbox through OpenClaw's SSH sandbox backend.

Tested on OpenClaw 2026.12.13 with `agents.defaults.sandbox` set to `backend: "openshell"`, `mode: "all"`, `scope: "session"` and a policy that allows nothing public.

## What it does

- **Chat notice.** A refusal becomes one line in the session: "Sandbox: curl tried to reach example.org:443. The sandbox refused it." (`api.runtime.system.postSessionNotice`.) The agent also gets the denial as a tool-result hint.
- **`sandbox_allow_request` tool.** The agent calls it with a host and port after a refusal. A `before_tool_call` hook turns it into OpenClaw's approval card. Allow once adds a rule bound to the refused program, for `grantMinutes` (default 5). The rule is removed on a timer and when the sandbox goes away. Only a destination that was refused in this session can be requested.
- **Standing allowance (optional).** `boundaryFile` names a prover boundary policy (see `examples/standing-allowance.example.yaml`). Each request is checked with `openshell-prover check`: `within_boundary` is granted automatically with a notice, `exceeds_boundary` gets a card that shows the counterexample in one plain line, anything else gets a card. Auto grants are counted and listed.
- **Host bypass notice.** Tools that run on the Gateway host (GitHub read and search, web, MCP) never meet the wall. The plugin posts "Sandbox: github_search ran on the host, outside the sandbox." With `holdHostCalls: true` it holds those calls for a card instead.
- **`/wall`.** Shows the Gateway's sandboxes, what the wall allowed and refused, and the rules currently open.

## The private room (native Control UI view) and `/room`

The **Private room** composer action (admin viewer required; `/room` in the everyday chat is the fallback trigger) creates a dedicated `room` agent session and opens a workspace replacement that leaves every other session's view untouched. It shows the room chat on the left (the host's own transcript, composer and approval cards), the case board with live issues and the 7-check note gate, the sign-in log rail, and plain Web Audio knocks/tones (Walzer's WebAssembly does not run in a native Control UI view under its CSP). The drop zone writes documents straight into the sandbox's tmpfs `/sandbox/docs` as root-owned read-only files, never through chat attachments. Clicking **Close the room**, or the timer expiring, calls `sessions.delete`, destroys the sandbox, purges the room agent's archive files, and shows the certificate of destruction built from the real receipt.

The room agent uses OpenClaw's SSH sandbox backend (`sandbox.backend: "ssh"`, `room/ssh.sh`) against the existing sealed `tax-room` sandbox opened tool-only (`room/up.sh --tool-only`); there is no second OpenClaw and no model forwarder. The Gateway calls the local model configured for the `room` agent directly on loopback. The model picker is read from the Gateway config/modelPolicy and only marks a provider `local` when its base URL is loopback or a private address.

**No-trace fallback:** OpenClaw 2026.12.13 aborts incognito sessions after their first tool result (`Agent event dispatch failed ... Incognito session descriptions require awaited row preparation`; see `post/openclaw-incognito-bug.md`). The plugin therefore runs the room on an ordinary `room` agent session by default, with that agent's state kept in memory: set `agents.entries.room.agentDir` to a tmpfs path such as `/dev/shm/silent-night-video/agents/room/agent`, make `<stateDir>/agents/room` a symlink to the same tmpfs room directory (OpenClaw has background paths that still resolve `<stateDir>/agents/<id>` directly), and set `agents.entries.room.memory.search.enabled: false`. The plugin refuses to open the room if either the agent directory or its sessions archive path is not tmpfs, or if memory search is on. The plugin's `roomIncognito` setting (default `false`) keeps the incognito session code path ready to switch on once OpenClaw fixes the bug. The certificate still records the swap warning for the host memory and the limit that the model server and Gateway hold prompt text outside the room.

| Command | What it does |
|---|---|
| `/room open [folder]` / `/room` | Triggers the native Private room view, with `folder` staged read-only as `/sandbox/docs` in the sandbox. The room's working paths (`/sandbox/docs`, `/sandbox/outbox`, `/sandbox/pack`, `/sandbox/calc`, `/room`, `/tmp`) are tmpfs inside the sandbox; the container's cgroup gets `memory.max` 6g and `memory.swap.max` 0, and the start command sets `ulimit -c 0`. |
| `/room door` | Puts the door card in the same chat. The card comes from the agent calling `room_door_request`, so the owner says "open the room's door for one note" and the agent makes the call. Allow runs `room/door-open.sh`, which asks the prover first and adds a rule that lets `python3.12` post one note to the host and nothing else. The door closes when one accepted note crosses, or after three minutes. |
| `/room release` | Puts the release card in the same chat, the same way, only after the deterministic review gate passes. Before the card can appear, the plugin checks the note against `pack/figures.json` and recomputes the issue list from the original documents with `calc/review.py`: line 1 is the fixed disclaimer, at most 18 lines, every finding starts with one or more `[CPA]`/`[Attorney]` tags (`[CPA][Attorney]` or `[CPA] [Attorney]`; unknown tags fail), every cited pack key exists, every cited USD/rate/date value matches the pack, and every recomputed issue id appears in the note with no unknown `I#` id. The card shows `Checks: 7/7 passed`. If a check fails, the sender gets an HTTP 422 with the failing lines and the door stays open; the room agent can fix the note and resend while the timer runs. A failure blocks the card and lists each failing line in the chat. The gate reads the note, `figures.json` and the original documents; `answer-key.md` never enters the room. |
| `/room close` | Deletes the sandbox (its tmpfs RAM disappears with it) and posts a receipt in the everyday chat: model calls, refusals by program, notes out, minutes open, the SHA-256 of the reduced event list, the pre-flight verdict and warnings captured at `/room open` (swap state, hibernation, core dumps for the room's processes), the limit that the local model server and the OpenClaw gateway hold prompt text in their own memory, and the transport line (`OpenSSH_...; server offers (in order): ...`, marked post-quantum when `mlkem768x25519-sha256` or `sntrup761x25519-sha512` is first). No song. |
| `/room check` | Runs the same pre-flight check (no root, changes nothing) and prints a copy-paste fix for each warning: plain disk swap offers a switch to zram or random-key encrypted swap; hibernation offers masking hibernate; a room process with core dumps enabled offers closing/reopening the room (its start command sets `ulimit -c 0`). On ai-lab-2 it reports `Sealed with warnings` because `/swap.img` is plain disk swap. |

A plugin cannot raise an approval card on its own: `api.runtime.gateway.request` is refused for
user-installed plugins ("Gateway requests are only available to bundled or trusted official plugins"),
and a turn the plugin started has no approval-capable surface ("event runs have no approval-capable
initiating surface"). The card therefore comes from a tool call in a turn the owner started. The
plugin never injects context into the next turn either: a queued injection makes the next turn an
event run and the card fails with "no approval route".

Every refusal in the room appears in the everyday chat as a notice naming the program, host and port. When a note crosses, it is checked by the deterministic review gate before any release card is raised; a passing card asks "Release one note, N bytes, sha256 abcd1234...?" with `Checks: 7/7 passed` and names the file it would be written to, never the text. Allow writes it to `~/SilentNight/outbox/<sha256>.bin`; Deny drops it. A failed gate posts each failing line in the chat and no card appears. The gate recomputes the issues from the documents, so editing the room's `issues.json` cannot hide a missing issue. The door and release tool descriptions ask the agent to call them directly with no preamble and finish with `NO_REPLY` after success, so the plugin's own `Sandbox:` notice is the chat line next to the card.

The transport line is what the local sshd offers, in order, read with `sshd -T`; it is labelled "server offers", not "negotiated", because sshd at `LogLevel INFO` does not log the negotiated method and its config is not changed. The owner can check their side once with `ssh -vv ... 2>&1 | grep 'kex: algorithm'`.

The pre-flight check reads only `/proc/swaps`, `/sys/power/state`, `/proc/<pid>/limits` and `docker ps/top/inspect`; it uses no root and changes nothing. Safe swap is none, zram, or dm-crypt (`lsblk TYPE crypt`); plain disk swap is a warning. Core dumps are checked for every process in the room's workload container (the OpenClaw Gateway and its workers); OpenShell's separate supervisor helper container is outside that check and on OpenShell 0.1.12 its helper process reports `RLIMIT_CORE` unlimited. Its verdict is `Sealed` or `Sealed with warnings`, with each warning listed. The limit stated on the receipt and in `room/README.md`: the room's memory is covered (tmpfs is charged to the room container's cgroup with `memory.swap.max=0` and disappears with the sandbox), but the local model server and the OpenClaw gateway run outside the room and hold prompt text in their own memory; host swap can hold that outside memory when swap is unencrypted.

Each of the three commands answers at once and finishes in the background: the room takes about a minute to open, and a card is answered by a click, so a command must not wait on either.

## Two reductions, kept separate

Nothing the agent saw or did may leave the machine. The code has two separate reductions on purpose.

- **In the owner's own session** (`src/local.ts`, and the room notices in `src/room.ts`): a notice or card may name program, host and port. It never includes a path, a query or a request body.
- **Anything that leaves the session** (`src/watch.ts`, which runs the existing `room/events.py`, and the room's receipt): only type, verdict, rule and program from a fixed list. No host. This is what a sound, a receipt or a phone message may use.

## Install

```sh
npm install && ../build.sh
openclaw plugins install "$PWD" --link --force --accept-capabilities
openclaw config set tools.sandbox.tools.alsoAllow '["silent-night"]'
systemctl --user restart openclaw-gateway
```

`--force` replaces a linked install and `--accept-capabilities` skips the prompt. `alsoAllow` is needed or the sandboxed agent cannot see `sandbox_allow_request`. A rebuild needs a Gateway restart (a hot apply does not start the service).

Settings under `plugins.entries.silent-night.config`: `holdHostCalls` (boolean, off), `boundaryFile` (path outside any agent workspace), `grantMinutes` (1 to 60, default 5), and for the room: `roomName` (default `tax-room`), `roomIncognito` (boolean, off by default; switch on once OpenClaw fixes incognito tool continuation), `roomUiPort` (default 18790), `doorPort` (default 19002, which is what the room's sender uses), `roomDir`, `roomDocs`, `roomPack`, `roomCalc`, `roomSkills`, and `modelHosting` (`local` by default; `hosted` says the model provider receives prompt text and the sandbox has no model route). A setting change waits while a session run is open.

## Limits

- **Left after close (disclosed, not deleted):** OpenClaw's own audit and approval log keeps this room's session id, times and the two approvals, plus one stale sandbox registry row (OpenClaw 2026.12.13 has no prune/cleanup command for it). No messages, documents or note text. The room's tmpfs directory (including its SQLite database and archives) is removed and recreated empty after `sessions.delete`.
- **Read tool paths:** OpenClaw's SSH sandbox backend has no configurable extra absolute read mounts; `/sandbox/docs` is reachable by `exec`, not `read`. On opening, the plugin stages the documents under the room workspace as `docs/...` and mirrors the skills under `.openclaw/sandbox-skills/skills/...` (both inside the SSH workspace read mount); on close it removes those copies. Use `read docs/<name>` and `read .openclaw/sandbox-skills/skills/<name>/references/...`; `/sandbox/docs` remains available to `exec`.

- The approval card needs a client with the session page open. With nothing watching, the request times out as a denial.
- Sandboxes are named `oc-<random>`. The plugin reads the Gateway's own SQLite table `sandbox_registry_entries` (read-only) to find the session. That table is internal and may change.
- It reads `room/events.py` and the room scripts from absolute paths under `~/dev/openclaw-challenge`. The Gateway runs a captured copy of the plugin folder, so a relative path does not work.
- The room's agent cannot see `PYTHONPATH`: the exec tool replaces the environment. `python3 -m calc` resolves only because the calculator is also copied into the room's workspace, which is the agent's working directory.
- Walzer (WebAssembly) cannot run in a native view: the Control UI's CSP is `script-src 'self'` with no `wasm-unsafe-eval`. The native room view uses plain Web Audio for the knock and tones instead.
- The review gate verifies pack-key citations against `pack/figures.json` and coverage against issues recomputed from the documents by `calc/review.py`; it cannot verify household-packet-only figures through the figure checks because those checks read the note and the pack. Its seven checks are fixed and deterministic, with no model.
- The room's writable storage is tmpfs inside the OpenShell sandbox, requiring no host bind mounts, FUSE daemon, key or host config change. `up.sh` sets each room container's `memory-swap` equal to `memory` via `docker update` and starts the room with `ulimit -c 0`. Host swap is not encrypted on ai-lab-2, so the pre-flight check reports `Sealed with warnings` and prints a zram/encrypted-swap fix for the owner to run; the plugin never changes the host. The local model server and the OpenClaw gateway run outside the room and hold prompt text in their own memory, which unencrypted swap can capture.
- **The room chat shows `Full access`.** That is OpenClaw's session permission mode, not host access. `full` is the only mode that lets the room agent read `/sandbox/docs`, `/sandbox/pack` and `/sandbox/calc` (outside its `/room/workspace`) and run shell commands unattended; `read-only` forbids writes and `guarded`/`workspace` confine file tools to the workspace and add reviewer prompts (OpenClaw `docs/gateway/permission-modes.md`). Inside the room the mode is bounded by the OpenShell sandbox: no host files are mounted, writable paths are tmpfs, and egress is only the model rule and the time-limited one-note door.

For a clean recording state with no old sessions, `python3 plugin/tools/demo_profile.py --reset --port 18889` writes an isolated state/config under `silent-night/.amp/in/clean-profile` with a fresh workspace, loopback auth `none`, the local Glimmer provider (`local-glimmer/muse-glimmer-1.5-q4` at `http://127.0.0.1:8814/v1`, the only allowed room model), a dedicated `room` agent whose state symlinks to tmpfs `/dev/shm/silent-night-video/agents/room`, and `memory.search.enabled: false`. Start that Gateway with `OPENCLAW_STATE_DIR`/`OPENCLAW_CONFIG_PATH` pointing at the profile and open the Control UI on its loopback port. The owner's `~/.openclaw` state is untouched.

See `../FRICTION.md` for every rough edge met while building this as a third-party plugin.
