> Historical snapshot. For current behavior, limits and verification see [the handoff](../handoff.md).

# Silent Night implementation overview

**Silent Night turns an OpenClaw chat into a private room: you bring your papers, ask questions, and leave with one checked note.** It ran end to end in the real OpenShell sandbox, and the film of that run (V3) awaits your review. Nothing is published. Entries close 2026-12-24 at 07:59 UTC (11:59 PM Pacific on Dec 23).

## How it fits

[One checked note is the only thing that leaves the sandbox](flow.html)

OpenClaw runs on your machine and talks to the model. The papers and the agent's tools live in the OpenShell sandbox, which has no network. If the model is hosted, whatever the agent reads goes to that provider.

## The film

| | |
| --- | --- |
| File | `silent-night-v3.mp4`, private in this thread's orb |
| SHA-256 | `521fa305089c40e97acbafeab3420eadbded03e9b919ac69ac97ad9f93c9123f` |
| Length and size | 2:19, 1920×1080, audio identical to V2 |
| Source | One recorded session on ai-lab-2, 2026-12-22, evidence checked against its checksums |
| Swap wording | Near 1:49–1:53: the room can't swap memory to disk; the browser, gateway and proxy outside it can |
| Canary wording | At 2:08: the search covered files and `/dev/shm`, not swap |
| Known flaw | A "43 model calls" caption covers the certificate's Limit line; left as reviewed |

Media desk made it from the run's footage. It names the model as hosted and the household as fictional.

## What you see

:::gallery carousel
![Question 2 answered, with the issue board ticking](q2.png)
![OpenShell refuses the internet request](q5-internet.png)
![Release card: size and hash, never the text](07-release-card.png)
![Certificate of destruction](10-certificate.png)
:::

These are from the recorded run on 2026-12-22, which used DeepSeek V4.1 Flash, a hosted model, inside OpenShell.

## One session, step by step

| Step | You do | The system does |
| --- | --- | --- |
| 1. Enter | Press "Private room" in any chat | Opens a new chat with its own screen and starts the sandbox |
| 2. Set up | Pick a timer: 30 min, 2 h, or until you close | Copies the papers into the sandbox's memory, read-only |
| 3. Issues | Read the board | A script lists every issue it finds, with no model involved |
| 4. Ask | Type questions | The agent answers with sourced figures, and issues tick off |
| 5. Note | Ask for the note | The agent drafts at most 18 lines for your CPA and attorney |
| 6. Door | Approve the first card | OpenShell lets one note out, for up to 3 minutes |
| 7. Release | Approve the second card | Seven checks must pass before this card appears |
| 8. Close | Press "Close the room" | Deletes the sandbox and chat, then shows the certificate |

In the recording, the papers came from the sample household's folder. The drop zone on the screen exists, but no recorded run has used it.

## What each part does

| Part | Its job | Where the code is |
| --- | --- | --- |
| Plugin | The room's screen, both cards, the 7 checks and the certificate | `silent-night/plugin/silent-night/src/` |
| Sandbox | Holds the papers and tools; refuses and logs all outbound traffic | `silent-night/room/` |
| Door | Adds one OpenShell rule: one program, one address, one note | `room/door-open.sh`, `door/send_note.py` |
| Issue finder | Lists the household's issues using fixed rules | `tax-estate-room/calc/review.py` |
| Figures | 60 sourced 2026 tax and estate figures | `tax-estate-room/pack/figures.json` |
| Calculator | Does the arithmetic instead of the model | `tax-estate-room/calc/` |
| Skills | Tell the agent how to do tax and estate work | `tax-estate-room/skills/` |

All of it is on ai-lab-2 under `~/dev/openclaw-challenge/`, in two local repositories that have never been pushed.

## The 7 checks on the note

| Check | What it stops |
| --- | --- |
| Disclaimer on line 1 | A note that reads as advice |
| At most 18 lines | A note nobody finishes |
| Every line tagged CPA or Attorney | Work with no owner |
| Every source exists | Made-up references |
| Amounts match the figures | Wrong numbers |
| Dates match the figures | Wrong deadlines |
| Every issue is mentioned | Findings silently dropped |

The checks are code, so the model can't talk its way past them. They confirm that each issue is mentioned, not that it's explained well.

## What is proven

| Claim | Status | Evidence |
| --- | --- | --- |
| Local model: 7 of 7 checks, 18 of 18 issues, 9 of 9 answer-key findings | 🟢 Two full runs | `evidence/room-ui-1`, `room-ui-2` |
| Hosted DeepSeek on real OpenShell: 7 of 7 checks, 18 of 18 issues, one note released | 🟢 Recorded run | run3 evidence, all 50 files hash-checked |
| OpenShell refuses the internet with the no-network rules | 🟢 Python and curl both refused, logged and counted | Certificate: "python3 1, curl 1" |
| The room's own memory can't go to swap | 🟢 Setting checked before the run; measured under load on 2026-12-18 | `evidence/tax-room-4` |
| A planted phrase is gone after closing | 🟢 Not found in files or `/dev/shm`; swap not searched | run3 `canary-search.txt` |
| A bad note is blocked | 🟢 Tested with a planted bad note | `evidence/room-ui-2` |
| Answer-key score for the recorded run | 🟡 Not scored | — |

Run results come from the run logs and evidence, which I checked against their checksums and read. I didn't rerun anything.

## What it can't promise

| Limit | Detail |
| --- | --- |
| The model sees what the agent reads | A local model server keeps it in its own memory. A hosted model, as in the film, sends it off the machine |
| Swap on ai-lab-2 isn't encrypted | The room's memory can't swap to disk. The browser, gateway and proxy outside it can. The certificate warns about it |
| The planted-phrase search skips swap | It covered files and `/dev/shm` only |
| The transport line failed in the film's run | It reads "could not read sshd -T", so the film makes no post-quantum claim |
| OpenClaw keeps its own log | It holds the room's ID, times and your two approvals, but no messages or note text |
| Chat answers can skip issues | Only the note is checked for covering them all |
| It's preparation, not advice | The note is for a CPA and an attorney to act on |

## Decisions

- **Film for the entry**: {{dropdown:*Use V3:blue|Fix the caption overlap first|Use my 83 s cut}}. Why: V3 is verified and its swap and canary wording match the evidence. Blocks: hosting the film and the post's video link.
- **Hosting the film**: {{dropdown:*Unlisted upload by you:blue|Other host}}. Why: DEV embeds a link, and nothing is uploaded without your approval. Blocks: the post.
- **Public repo**: {{dropdown:*Decide before publishing:blue|Publish now|Don't publish}}. Why: the post links to the code. Blocks: the code link in the post.
- **OpenShell survey and publishing the post**: {{dropdown:*Yours to do before 07:59 UTC Dec 24:blue|Skip the survey}}. Why: the DGX Spark requires the survey. Blocks: the entry.

## Appendix: words used here

| Word | Meaning |
| --- | --- |
| OpenClaw | The open-source assistant the challenge is about |
| OpenShell | NVIDIA's sandbox. It controls and logs what programs inside it can reach |
| Hosted model | A model running on someone else's servers. The film uses DeepSeek |
| Local model | A model running on your own machine. Earlier runs used Glimmer |
| Certificate | The closing receipt: what the room did, what left, and what it can't promise |
| Canary | A unique phrase planted in the room, then searched for after closing |
