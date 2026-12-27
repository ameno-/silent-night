# Silent Night handoff

Silent Night is an OpenClaw plugin for preparing questions for a CPA and estate attorney from fictional Maryland household documents. **Assume the agent can follow bad instructions. Check the destination, the draft and the decision to save it separately.** This is a demonstration, not a place for real financial records.

## Start from GitHub

Use [ameno-/silent-night, offboard/silent-night](https://github.com/ameno-/silent-night/tree/offboard/silent-night) for the handoff and archive. The [working version on main](https://github.com/ameno-/silent-night/tree/ed340e7d8e5f8297c37f2197fc378bfc74853380) includes the adversarial tests. Run from the repository root with Node 23.6+ and Python 3:

```sh
node tools/check.mjs
python3 -I tests/check_skills.py
npm ci --prefix plugin/silent-night
npm test --prefix plugin/silent-night
plugin/build.sh
python3 -I tools/check-door.py
```

The first two need no account or network. The replay finds 18 issues, passes the recorded note against its original pack, rejects its stale citation against the current pack, then tests forced mistakes in step 8. The last command requires PyYAML and [NVIDIA openshell-prover 0.1.12](https://github.com/NVIDIA/OpenShell/releases/tag/v0.1.12) on PATH. Expect the approved rule within both boundaries and a network counterexample for the added `/upload` path. Editing the slip to `/archive` changes the witness.

For a live trial use an isolated Linux profile, OpenClaw 2026.12.13, Docker, SSH, OpenShell 0.1.12 and an OpenAI-compatible endpoint. Read `room/README.md` and `plugin/silent-night/README.md` before installing. Set absolute paths for the room, documents, calculator, skills and pack. Verify the actual model endpoint and logging. Restart the gateway after a build, open the session in Control UI for approval cards and select **Private room**. The install example replaces an existing link. Keep credentials outside the checkout. The replay needs none.

## What controls what

- `plugin/silent-night/src/` owns the case board, approvals and listener. `room/` runs tools in OpenShell. The tool-only policy starts closed. `policy_door.py` proposes Python 3.12 POST `/note`; `door_boundary.py` defines the independent limit. A route cannot constrain content or request count. The listener accepts one passing draft; a separate approval saves that exact draft locally.
- `agent/workspace/`, `skills/`, `calc/`, `pack/` and `household/` replace the original two-checkout setup. Keep the MIT clean-room skills separate from third-party materials; see `CLEANROOM.md`. The pack had a $40,000 SALT cap; the corrected 2026 value is $40,400. Keep `examples/run3-*` unchanged as historical evidence.
- `examples/intake-slip.md` asks for a second copy, an SSN and a missing guardianship question. Both hosted models rejected those instructions when warned. The tests deliberately force mistakes. `door/send_note.py` stops common SSN formats before sending. A direct submission still reaches the host. Issue IDs cannot establish sound advice, and uncited errors can pass.

## Evidence and limits

- [Recorded run](https://www.youtube.com/watch?v=N_sv0jNhoYE): seven files, hosted DeepSeek through Magpie, deliberate internet probes refused before opening the route, two automated approvals. The later tests use a real loopback listener with gateway scripts stubbed and a separate offline prover. No live adversarial run with the door open has been verified.
- `docs/dev-post.md` is the final submission text. The survey was completed; DEV publication is unconfirmed. `docs/media/` holds V5, the animated preview and storyboard. `docs/history/` preserves earlier design, flow, issue notes and walkthrough. Early claims and figures are superseded. `archive/doorbell/` is the retired sound experiment; the case board replaced it so users can inspect the findings directly.
- `archive/recording/` preserves the historical two-repo recording inputs. `archive/experiments/` has the two fictional model answers, old CLI harness and an **untested** alternative timer script. These are reference files, not setup steps. Machine paths are historical, some addresses are redacted, and original checksums will not match edited copies. Do not run privileged scripts against a shared host.

## Where to continue

First test a permitted note and a refused second destination in the same live window, using synthetic data and independent policy evidence. Check expiry after a gateway crash. The plugin requests rule removal and its countdown depends on the view. The separate Node/Glimmer experiment reported a sandbox absent after 151 seconds; it did not prove erasure or run the plugin. OpenClaw incognito tool continuation failed in the tested version, so the room uses temporary state. Host copies, audit metadata, browser state, prompts and model caches can survive. No swap changes are part of this project.

The original machine checkouts were `~/dev/openclaw-challenge/{silent-night,tax-estate-room}` on ai-lab-2, with a separate `video/` copy and `/srv/openclaw-handoff/run3` export. The runner was unavailable. Original local Git histories and current machine state are unverified. The public archive omits credentials, raw session logs, unreviewed captures, third-party skill archives and superseded renders. Use the repository source and fictional examples above instead.
