# The sealed room

An OpenClaw agent runs inside an NVIDIA OpenShell sandbox. The only way out is the local model. Nothing of a session is meant to reach the host's disk. The memory room's writable storage is tmpfs inside the sandbox, charged to a container cgroup whose memory.swap.max is 0, so it lives only in RAM that cannot be swapped and disappears when the sandbox is destroyed. This directory opens and closes that room, opens a one-note door, streams what the walls see, and checks the "nothing on disk" claim with canaries.

"Observed" below means seen on ai-lab-2 (Ubuntu 26.04, kernel 7.0, Docker 29.1.3, OpenShell 0.1.12, `openclaw@2026.12.13`). Everything else is stated as a limit.

## Prerequisites

- OpenShell 0.1.12 gateway running as the user service `openshell-gateway`, with `~/.config/openshell/gateway.toml` holding `log_level = "warn"` (key `log_level` under `[openshell.gateway]`; `warn`, `error` or `off` are accepted) and an `[openshell.gateway.ocsf_log]` sink at `/dev/shm/openshell-audit/gateway-ocsf.jsonl` (RAM). `up.sh` refuses to start without the sink, and refuses to open a room at any other log level or when the file changed after the gateway started (restart `openshell-gateway` after editing). Reason: at `info` the gateway journals a preview of every exec command. Only `sweep.sh --control` opens a room at `info` (it sets `SILENT_NIGHT_ALLOW_INFO=1` for itself).
- The room's containers get a memory limit with no swap (`SILENT_NIGHT_ROOM_MEM`, default 6g, `docker update --memory --memory-swap`), set by `up.sh` after the room is created. Docker's daemon settings are not touched. `up.sh` also starts the room command with `ulimit -c 0`, so core dumps are off for the Gateway and everything it spawns.
- No root and no host configuration changes are needed for the memory/swap protection: the writable-path mounts are driver-config tmpfs mounts and `memory-swap` is a per-container `docker update`.
- Swap on the host: `up.sh` and `status.sh` print one warning line when the host has swap that is not encrypted (see "Swap"): `Swap not encrypted on this machine; memory pages may persist there.`
- Docker, runnable by the user (no host `sudo`: documents, pack, calculator and the door helper are copied in through `docker exec -u 0` straight into the container's tmpfs). The optional sweep reads root-only directories and uses sudo.
- A model server on `127.0.0.1:8811` for the older room mode. The private room's tool-only mode needs no model server and uses `policy/room-tool-only.yaml` (no network rules): the host Gateway calls the model, the sandbox runs the tools only over SSH.
- Node on PATH (`~/.local/node/bin`, set by `lib.sh`). The image `silent-night/room:1` is built on first use.

## Commands

| Command | What it does |
|---|---|
| `up.sh [--disk] [DOCS_DIR]` | Open the room (about 8 s). Memory mode by default: writable paths are tmpfs in the sandbox, and its container cgroup gets `memory.max` = `memory.swap.max` limit via `--memory --memory-swap`. `--disk` is only for `sweep.sh --control`. Running it again changes nothing. |
| `down.sh [--wipe-audit]` | Delete the sandbox (its tmpfs RAM disappears with it), stop what `up.sh` started, and remove RAM state. |
| `status.sh [--url]` | What is running, the container memory / swap-max / swap-used numbers; `--url` prints the Control UI link with the room token. |
| `preflight.sh [room] [--receipt|--fixes]` | Host-only pre-flight check (no root, changes nothing): swap from `/proc/swaps` (none/zram/dm-crypt safe, plain disk swap warns), hibernation from `/sys/power/state`, and `RLIMIT_CORE=0` for every process in the running room's workload container. `--fixes` prints copy-paste fixes. |
| `transport.sh` | One receipt line: the local OpenSSH version and the KEX algorithms `sshd -T` offers, in order, marked post-quantum when `mlkem768x25519-sha256` or `sntrup761x25519-sha512` is first. It does not change sshd's config or log level, and says "server offers" because OpenSSH at `LogLevel INFO` does not log the method negotiated for a connection. |
| `door-open.sh <port>` | Open the door (3 s): `python3.12` may `POST /note` to the host port, nothing else. Runs the prover first and refuses unless the result is `within_boundary`. |
| `door-close.sh` | Remove the door rule (about 10 s). |
| `forwarder-stop.sh` | Stop the model forwarder on `172.17.0.1:18811`, however it was started (it also runs without a pid file when started by hand). Rooms lose their model until `up.sh` starts it again. |
| `events.sh [room]` | Reduced live events, one JSON line each (see below). |
| `sweep.sh [--control] [--full]` | Canary sweep (see below). |

The room name comes from `SILENT_NIGHT_ROOM` (default `silent-room`). A room with another name gets its own state directory, and `SILENT_NIGHT_UI_PORT` (default 18790) moves its Control UI port, so two rooms can run side by side.

## What the room contains (observed)

- `/sandbox/docs`: the owner's documents, read-only (root-owned tmpfs copy). It is the owner's own folder and stays as given.
- `/sandbox/door/send_note.py`: the door helper, root-owned.
- `/sandbox/pack` and `/sandbox/calc`: read-only reference copies (tmpfs).
- `/room` (HOME and OpenClaw state), `/tmp` and `/sandbox/outbox`: tmpfs mounts inside the sandbox. Uploads, notes and working files live there, in RAM, and disappear when the sandbox is deleted.
- `/room/workspace`: AGENTS.md and the room's skills, uploaded into the tmpfs `/room`.
- The agent advisor (`agent_policy_proposals_enabled`) and `ocsf_json_enabled` are off in the room.

## Storage, memory and pre-flight

- **Writable paths are tmpfs.** OpenShell's Docker driver takes the `driver_config` tmpfs mounts directly: `/room` (2 GiB), `/tmp` (1 GiB) and `/sandbox/outbox` (64 MiB), plus the read-only documents/pack/calculator tmpfs. No host bind mount, FUSE or key is involved.
- **The room's memory cannot swap.** After the sandbox is created, `up.sh` runs `docker update --memory 6g --memory-swap 6g` on every room container. In cgroup v2 the container scope's `memory.swap.max` is 0; writing a 16 MiB file into `/room` raises that cgroup's `memory.current`/`shmem` while `memory.swap.current` stays 0. This is a per-container setting; Docker's daemon configuration is not touched.
- **Core dumps are off.** The room's start command begins `ulimit -c 0`, and every process in the room's workload container (`openshell-default--<room>-...`, the OpenClaw Gateway and its workers) is checked for `Max core file size 0` (`RLIMIT_CORE=0`). OpenShell's separate supervisor helper container is not part of the workload container; on OpenShell 0.1.12 its helper process reports `RLIMIT_CORE` unlimited (observed) and is left to OpenShell.
- **Pre-flight check.** At `/room open` the plugin runs `preflight.sh` (no root, changes nothing) and puts its result on the receipt. It reads `/proc/swaps` (none, zram, or dm-crypt via `lsblk TYPE crypt` count as safe; plain disk swap warns), `/sys/power/state` (hibernation), and `/proc/<pid>/limits` for all processes in the room's workload container (core dumps). Verdict: `Sealed` or `Sealed with warnings`, with each warning listed. `/room check` runs the same check and prints a copy-paste fix for every warning; it never changes the host itself.
- **Limit on the receipt and in these docs:** the room's memory is covered, but the local model server and the OpenClaw gateway run outside the room and hold prompt text in their own memory.
- **Swap on this host.** Host swap is plain `/swap.img` (LVM, no dm-crypt), so the pre-flight verdict on ai-lab-2 is `Sealed with warnings`; `/room check` offers a zram fix. The receipt says `Swap not encrypted on this machine; memory pages may persist there.` while plain swap is present.
- **Transport on the receipt.** `transport.sh` reports `OpenSSH_10.2p1 Ubuntu-2ubuntu3.8; server offers (in order): mlkem768x25519-sha256,...; post-quantum first (mlkem768x25519-sha256)` on this machine. The word is "server offers", not "negotiated": sshd runs at `LogLevel INFO`, which does not log the negotiated kex. The owner can confirm their side with `ssh -vv ... 2>&1 | grep 'kex: algorithm'`. No sshd config is changed.

## Events

`events.sh` prints two kinds of line and never a host, path, URL or command line:

```
{"time":1797479425000,"kind":"door","state":"closed"}
{"time":1797479424636,"kind":"net","disposition":"denied","rule":"other","program":"python3"}
{"time":1797479422236,"kind":"net","disposition":"allowed","rule":"local_model","program":"node"}
```

- `time` is epoch milliseconds from the sandbox log. `rule` is `local_model`, `door` or `other` (a denial has no rule). `program` is `python3`, `curl`, `node` or `other`.
- `events.sh <room> --from-start` may be started before the room exists. It waits for the room, then prints every event from its creation on, including the boot knock (observed: the knock arrived as `denied`, `other`, `other`, about 12 s after `up.sh` began). The first door line is `closed` (a room starts closed). Without the flag, history is skipped as before.
- `up.sh` works for the doorbell: `SILENT_NIGHT_ROOM=name room/up.sh DOCS_DIR`. A failure prints one `error:` line on stderr and exits 1 (details in the state directory's `create.log`).
- Source: `openshell logs <room> --tail --source sandbox`. History the log replays on connect is skipped. The current door state is printed once at start and again after each "policy loaded" line if it changed. A door-open then door-close gives one `open` and one `closed` line (observed).
- A refused DNS lookup and the denied connection right after it are one attempt and print once.
- The gateway's own file (`/dev/shm/openshell-audit/gateway-ocsf.jsonl`) holds API calls only; a policy change shows there as `UpdateConfig` with the room name. It holds no allow or deny events.

- A denied request to the closed door can show as a DNS refusal for the model host with no process name in the log. `events.sh` prints it as `rule:"door"`, `program:"other"` because the log holds no program for it (observed).
- The sandbox log records the start of a model connection and request only. It has no end, status or duration line, so `events.sh` prints no `closed` event for the model and does not estimate one (observed).

## Idle room and quiet config

An idle room used to knock on OpenClaw's update server (`telemetry.openclaw.ai`, first at boot, then every 4 to 10 minutes) and look up the model catalog at boot. `up.sh` now sets these in `config/openclaw.json.tmpl`: `update.checkOnStart=false`, `models.catalogRefresh.enabled=false`, `telemetry.enabled=false`, and env `OPENCLAW_NO_AUTO_UPDATE=1`, `DO_NOT_TRACK=1`, `CLAWHUB_DISABLE_TELEMETRY=1`. The one knock that remains is the Gateway loading its hosted plugin catalogue from `clawhub.ai` at start; it is refused, and it is neither allowed nor filtered. Observed: 0 denials in 29 idle minutes after boot. Raw lines are in `evidence/idle-knock/`.

## The door

With the door open the agent took about 2 minutes to send its note, so the doorbell holds the door up to 3 minutes and closes it as soon as one accepted note crosses. The gate runs before a note is accepted. If the gate fails, the sender gets an HTTP 422 with the failing checks and the door stays open, so the room agent can read the failure, fix the note, and send it again while the timer runs. Only a note that passes the gate and is accepted closes the door.

## The sweep

`sweep.sh` plants random canaries, runs a real session the way the room is used, closes the room, and counts hits per location. Canaries live in RAM and are never printed. Nothing is delivered from the host by `openshell sandbox exec` (except the exec control below).

| Canary | How it reaches the room |
|---|---|
| doc | inside a file in the read-only documents folder; the agent is asked to read it |
| ui | typed in the Control UI (incognito session) |
| cmd | an argument of a command the agent runs itself |
| url, agenturl | URL paths of denied plain-http and https requests the agent makes (the agent may decline; the output says which canaries were exercised) |
| execarg | `--control` only: an argument of `openshell sandbox exec` |

**Locations read, each with its hit count in the output file:** `/var/lib/docker`, Docker's container-log directory, OpenShell and OpenClaw state under the home directory, `/tmp` and `/var/tmp`, `/var/log/syslog`, `/var/log/auth.log`, rotated `.gz` logs, all of `/var/log`, the evidence and repo directories, the system and user journal, and the gateway audit file. Each is read while the room is up and again after closing it.

### What each mode supports

| Run | Supports the claim | Does not support |
|---|---|---|
| quick (memory room) | **While the room is up, no canary is in any file in the listed locations.** | Anything after closing. The "after closing" counts are files only; leftovers sit in freed blocks, which only the raw scan reads. |
| `--control` (disk room) | The file search finds canaries while a disk-backed room is up (observed: 145 hits). | Any claim about the memory room. |
| `--control --full` | The raw scan finds the leftovers of a closed disk room in freed blocks, so a raw scan that finds 0 means something. | The memory room. |
| `--full` (memory room) | **After closing, no canary in any file in the listed locations and none in freed blocks on the root volume.** Valid only next to a `--control --full` that found hits. | Swap, RAM, and every volume other than the root volume: `/data/hot`, `/nix`, `/data/cold`, `/boot`, `/boot/efi` are not scanned. |

`--full` adds a raw scan of the root volume (`/dev/mapper/ubuntu--vg-ubuntu--lv`, 100 GB; observed 2 minutes 14 seconds at idle I/O priority). Exit 0 means no hit. A control exits 1 if it finds nothing.

### The exec control, and why normal use never passes content by exec

An `openshell sandbox exec` call makes the gateway write a `command_preview` of the command line into the journal when its log level is `info`. That is the one path by which content typed to the room reaches the host's logs, so the room never passes content that way: documents are copied in as files and questions are typed in the Control UI. `--control` passes a canary as an exec argument and checks the journal. On this machine the gateway runs at `log_level = "warn"` (set in `gateway.toml` for exactly this reason), so the preview is not written and the control expects 0 journal lines; the positive case needs `info`. Observed with the gateway temporarily at `info` (`evidence/sweep-journal-control-info-20261217-070911.txt`): the exec argument appeared 2 times in the journal (and once in `/var/log/syslog`); the gateway was then set back to `warn` and restarted.

The sweep searches for the canaries' fixed prefix and shape (`SN`, an 8-hex run tag, one route letter, 16 hex) instead of holding the values: the values exist only in a RAM directory until they are delivered, then that directory is deleted, and the chat driver and its browser are ended (their process group is killed) before any scan. The sweep still cannot erase what its earlier steps left in host memory.

The raw scan says where each hit lies: in an unallocated block (a leftover of a deleted file), in `swap.img` (host RAM that was paged out), or in a live file. Only unallocated blocks count for the "after closing" control; swap hits are listed apart, because the sweep's own processes hold the canaries too and they cannot be told from the room's.

### Observed results (2026-12-17)

- Quick, memory room: 0 hits in every location while up (doc, ui and cmd carried through the agent; the agent declined the two denied curls, so url and agenturl were not exercised).
- `--control --full`, disk room: 153 hits in files while up (ui 49, cmd 44, doc 26 in the first run, a normal non-incognito chat), then 125 of 129 raw hits in unallocated blocks after closing, 4 in `swap.img`. The control works.
- The disk room's chat is saved by OpenClaw; an incognito session (used in the memory room) is not, which is why the control uses a normal session.
- `--full`, memory room, swap on, after the changes above (room limited to 6 GB, no swap; prefix-and-shape search; all five canaries carried through the agent): `evidence/sweep-memory-full-20261217-071417.txt`: files 0 while up and after closing, raw scan of the root volume 0 hits (unallocated 0, `swap.img` 0). The room's session peaked at 2592 MB of the 6144 MB limit, swap used 0, 0 OOM kills.
- Matching control for that scan method: `evidence/sweep-disk-full-20261217-072037.txt` (`--control --full`): 132 file hits while up, 112 raw hits, all 112 in unallocated blocks after closing. CONTROL OK.
- Earlier memory runs with the old full-value search (`evidence/sweep-memory-full-20261217-065835.txt`, `evidence/old-sweeps/`): 62, 6 and 0 hits in `swap.img`, none in files or unallocated blocks. Swap content varies from run to run, so one run with 0 swap hits shows that the sweep itself left less in swap, not that swap is clean.

Results are in `evidence/sweep-*.txt`.

### What a sweep cannot see

- RAM contents while the room runs, and swap: see "Swap" below. Only `--full` reads the swap file.
- Another disk, another machine, the model server's memory and logs (vLLM saw the prompts), the gateway's memory.
- Anything that matches a canary only in encoded or compressed form (journal and Docker data are searched as raw bytes and as text; rotated `.gz` logs are decompressed).
- Docker's json-file log of a disk-backed room is on disk by design. With `ocsf_json_enabled` off it held no host, path or typed text in the memory room (observed). Per-sandbox `log_driver` is not accepted by the Docker driver, and a second Docker daemon was not needed.
- The agent can decline a request: it refused to send token-like strings to an outside host without the door, so the url canaries are only exercised when it complies.

## Swap

Observed on ai-lab-2: `/swap.img`, a file of 8 GB on the root volume (LVM on NVMe, no dm-crypt, so not encrypted), 7.3 GB in use, swappiness 60 (not changed; turning swap off on this machine is not safe at that level of use and is the owner's decision).

- **The room's own memory cannot swap.** `up.sh` sets the memory and memory-swap limits of the room's containers to the same value, so the container cgroup's `memory.swap.max` is 0. This covers the room's `/room`, `/tmp` and `/sandbox/outbox` tmpfs pages and its process memory while the sandbox runs; the sandbox is deleted on close.
- **The rest of the host is not covered.** The owner's browser (the Control UI page, the typed question and the answer), the OpenClaw Gateway, and the model server (it sees every prompt) keep conversation text in host memory outside the room. With unencrypted swap on this host, that memory can reach `/swap.img`. So the receipt and these docs say: the room's memory is covered, but the local model server and the OpenClaw gateway run outside the room and hold prompt text in their own memory; and while plain swap is present, `Swap not encrypted on this machine; memory pages may persist there.`. The pre-flight verdict is `Sealed with warnings` on ai-lab-2 because its `/swap.img` is plain swap.
- A `--full` sweep with swap on reports unallocated blocks and swap hits separately. Swap hits include the sweep's own processes and are not attributable to the room.

## Exposure and limits

- **Model forwarder.** `fwd.py` listens on `172.17.0.1:18811` (the docker0 address) and pipes every connection to the model server on `127.0.0.1:8811`. It has no authentication and no filter. Any process on the host, and any container on the default Docker bridge, can reach the whole model API through it (observed: a container started with `docker run` got HTTP 200 from `/v1/models` with no key). The address is the host's docker0 address, so other machines reach it only if they can route to `172.17.0.1`; I did not test that, and the host firewall (ufw inactive, iptables INPUT policy ACCEPT) does not block it. It exposes the owner's `inkling` model with no key. Stop it with `room/forwarder-stop.sh`. The room's policy limits the room to `GET /v1/models` and `POST /v1/chat/completions`; the forwarder does not. The model server sees the room's prompts.
- **UI forward.** The Control UI is forwarded to `127.0.0.1:18790` and is protected by a per-room token (kept in RAM under `/dev/shm`). The state directory is mode 700 (owner only), but any process of that user, or anyone holding the URL, can use the agent.
- **Model rule, as written in `policy/room.yaml`:** host `172.17.0.1`, port 18811, protocol `rest`, enforcement `enforce`, `allowed_ips: ["172.17.0.1/32"]`, allow `GET /v1/models` and `POST /v1/chat/completions`, binaries `/opt/node/bin/node` and `/usr/bin/curl`. The room reaches the model through the Docker bridge address and the forwarder, not through `host.openshell.internal`. The door rule (added by `policy_door.py`) is the one that uses `host.openshell.internal`: port the owner chooses, protocol `rest`, enforcement `enforce`, allow `POST /note`, binary `/usr/bin/python3.12`.
- **OpenClaw plugin close (observed, 2026-12-20).** The plugin removes the room agent's tmpfs directory and recreates it empty after `sessions.delete`, but OpenClaw's own state DB (`state/openclaw.sqlite`) keeps audit and approval rows with the room's session id, times and the two approvals, plus one stale `sandbox_registry_entries` row (OpenClaw 2026.12.13 has no prune command for it). No message, document or note text is there; the certificate discloses this line.
- **Denied file access leaves no event (observed, 2026-12-17).** In a throwaway room a process tried to write a new file in `/sandbox/docs`, append to and delete a file there (all `PermissionError`, errno 13), and read `/dev/zero`, `/etc/shadow`, `/var/lib` and `/home` (errno 13; `/sys/class/net/eth0/address` was not found). The sandbox log, the supervisor's OCSF JSON (with `ocsf_json_enabled` on), the gateway audit file and `events.sh` held nothing about them: the only lines in that window were the exec relay, `ExecSandbox` and a boot-time DNS refusal. Only the failing process saw the error.
- **Door.** Open, it lets `python3.12` `POST /note` to one host port and blocks every other method, path and program.
- **Issue finder and review gate.** `/sandbox/calc/review.py` reads the read-only `/sandbox/docs` and `/sandbox/pack/figures.json`, writes `issues.json` into the room workspace, and never reads the answer key. The host plugin's release gate runs the same script again on the original documents to check that every issue id appears in the note and no unknown id does.
- **Host names.** The raw sandbox log carries destination host names. `events.sh` reduces them away; do not tail `openshell logs` into a screen others see.
- **Gateway log level.** At `info` the gateway journals the command line of each exec call. `log_level = "warn"` keeps it out.
- **Wall.** The room blocks connections; it does not prevent the agent from writing what it knows into the one note the owner sends through the door.
- **The chat shows `Full access`.** This is OpenClaw's session permission mode (docs/gateway/permission-modes.md), not access to the host. Inside the room `full` is the only mode that can read the root-owned `/sandbox/docs`, `/sandbox/pack` and `/sandbox/calc` outside `/room/workspace` and run shell commands unattended (`read-only` omits writes; `guarded` and `workspace` confine file tools to the session workspace and add human or model review to exec). The OpenShell sandbox is the boundary: no host files are mounted, writable paths are tmpfs, and the network policy allows only the local model rule and, while the door is open, one `python3.12` `POST /note`.
