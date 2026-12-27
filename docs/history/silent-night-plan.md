> Historical snapshot. For current behavior, limits and verification see [the handoff](../handoff.md).

# Silent Night: a sealed room you can hear

Silent Night works end to end on ai-lab-2, but you judged it not compelling or useful enough on 2026-12-17, and it is not yet a plugin anyone could install. Filming and the post are on hold. A trial now runs OpenClaw the ordinary way with Silent Night as a real plugin; its verdict decides what we film. Decide by 2026-12-19.

## At a glance

| | |
| --- | --- |
| Goal | Win the NVIDIA OpenShell award (DGX Spark) and the A Clawmas Miracle track |
| Done means | A DEV post with a demo video, a public repo, and the OpenShell survey, submitted before the deadline |
| Next deadline | 2026-12-20: real events drive the carol, the door works end to end, and the no-trace sweep passes |
| Hard deadline | 2026-12-23 11:59 PM PST. Target publish date is 2026-12-21, to collect reactions |
| Biggest risk | It is a rig around OpenClaw, not a plugin, and nobody has used it on a real task the way a user would |
| Needs from you | 5 decisions, then your ear on the first song, a Telegram bot, then publishing under your accounts |

## How it fits

[Content never leaves the room; the doorbell and your phone get only event types](silent-night-layout.html)

| Part | Where it runs | What it can reach | What it sees |
| --- | --- | --- | --- |
| The room: OpenClaw and the agent | Inside one OpenShell sandbox | The local model, and the door when you open it | Your documents and the conversation |
| The local model | ai-lab-2's GPUs, outside the room | Nothing on the internet | Prompts, in memory only |
| The doorbell | A small host program, not an AI | OpenShell's controls and your phone | Event types and timing. Never content |
| The door | A network rule opened from outside; it closes when one note crosses, three minutes at most | One outbox on the host, where the note waits for your release | The note, matched to the hash you saw in the room |
| The guard, if time allows | Your everyday OpenClaw, on the host | Telegram and four commands to the doorbell | Event types only. It gets commands, never a shell |
| You | A local screen. Phone stays outside | Everything | Everything |

The room and the doorbell never share content. That separation is what lets the sound be played anywhere, and it is the claim a security reviewer will test first. The room cannot ask for any destination: OpenShell's approval helper stays off, and only you open the door.

## Phases

| Phase | Dates | Exit gate | Throwaway work |
| --- | --- | --- | --- |
| 0. Prove the room | Passed 2026-12-17 | The agent inside the sandbox answered from the local model; a public request was denied; no web tool exists inside | Trial sandboxes, now being removed |
| 1. Sound and door | 2026-12-18 to 2026-12-20 | Real events drive the live carol; the door opens, one note crosses, the door closes; the prover confirms each opening stays inside the room's limit; you approve the sound | Fixture events used before real ones exist |
| 2. No trace and receipt | 2026-12-19 to 2026-12-20 | Canary sweep finds nothing after teardown and finds the canary in the control run; the song decodes to the hashed event list | None |
| 3. Film and publish | 2026-12-21 to 2026-12-22 | Video recorded on ai-lab-2 with fictional documents; post, repo and survey submitted | None |

Phase 0 passed a day early, so the fallback to worker mode is not needed. Phases 1 and 2 now run side by side, and phase 2 carries the most risk.

## Workstreams

| Workstream | Status | Owner | Next step |
| --- | --- | --- | --- |
| Room on ai-lab-2 | {{dropdown:Todo\|Doing:blue\|*Done:green}} | Builder thread on ai-lab-2 | One command opens and closes it; capped at 6 GB with no swap; quiet when idle |
| Doorbell and song | {{dropdown:Todo\|*Doing:blue\|Done:green}} | Second builder thread on ai-lab-2 | Three real sessions run; live page redesigned; phone channel built but never tried with a real bot |
| Door | {{dropdown:Todo\|Doing:blue\|*Done:green}} | Sound builder | Worked in the real session: opened in 2 seconds, one note crossed, hashes matched, a late note was refused |
| Plugin trial | {{dropdown:Todo\|*Doing:blue\|Done:green}} | New builder thread on ai-lab-2 | Run OpenClaw normally, put the pieces behind a real plugin, try six everyday tasks with it off and on |
| Guard OpenClaw | {{dropdown:*Todo\|Doing:blue\|Done:green}} | Only if time remains after 2026-12-20 | The doorbell sends Telegram the knock, the buttons and the song itself for now |
| No-trace test | {{dropdown:Todo\|Doing:blue\|*Done:green}} | Room builder | Final runs: memory room 0 in the listed files and 0 in freed blocks; disk control 112 in freed blocks. Swap is not covered |
| Demo documents | {{dropdown:Todo\|Doing:blue\|*Done:green}} | Sound builder | The Hollis household: debt letter with a planted line, statements, tax notice, three questions |
| Video and post | {{dropdown:Todo\|*Doing:blue\|Done:green}} | Sound builder, then you | On hold until the plugin trial reports. A 2:23 rough cut and a post draft exist |

Only the plugin trial is running. Everything else waits on its verdict.

## Decisions

Open decisions. Answer each one in its chip. The selected value is the recommendation.

- **Track**: {{dropdown:All I Want for Clawmas|Workshop Wonders|*A Clawmas Miracle:blue}}. Why: the interface is the novelty, and the track had no entries when last checked. Blocks: the post, not the build.
- **How the knock reaches your phone**: {{dropdown:*Telegram bot you create:blue|ntfy push with no account|Local only}}. Why: Telegram plays the song as audio and gives you the Open door and Release buttons. Blocks: the phone scenes; I need a bot token on ai-lab-2 by 2026-12-19.
- **Model in the room**: {{dropdown:*Your running inkling model:blue|An NVIDIA Nemotron model for filming}}. Why: inkling works today at about 55 tokens a second; Nemotron fits the sponsor's story but needs your GPUs freed. Blocks: filming only.
- **Swap on ai-lab-2**: {{dropdown:Turn it off for one test hour and for filming|*Leave it on and state the limit:blue}}. Why: 7.3 of its 8 GB of swap is in use, so turning it off risks killing your running jobs. Blocks: writing "no trace" without a caveat.
- **How we pitch it**: {{dropdown:*Privacy for money, health and family:blue|An advice bot that leaves no trace}}. Why: on camera, "no trace" alone reads as hiding evidence, and NVIDIA's team will test the claim. Blocks: the script.

## First moves

- [x] Start the room build on ai-lab-2. Owner: builder thread. Needs approval: no
- [x] Start the doorbell and song build. Owner: builder thread. Needs approval: no
- [ ] Listen to the first rendered carol and say whether it is right. Owner: you. Needs approval: no
- [ ] Create a Telegram bot and put its token on ai-lab-2. Owner: you. Needs approval: no
- [ ] Make the repo public, publish the DEV post, submit the survey. Owner: you. Needs approval: yes, because they publish under your name

## Risks and unknowns

| Risk or unknown | Likelihood | What we do about it |
| --- | --- | --- |
| A room knocks once as it opens: OpenClaw reaches for its plugin catalogue and is refused | seen | No setting turns it off. We keep it, never allow or hide it, and the post says what it is |
| The model did not obey the planted line; it reported it | seen | The fire drill is the blocked action on camera, and the letter scene shows the agent flagging the line |
| "No trace" fails through swap: the browser you type in and the model server hold the conversation in the host's memory, which can be paged to disk | seen | Keep the room's own memory out of swap; require swap off or encrypted for the claim; say so in the post |
| The song leaks content | low | Music uses only event type, verdict, rule name and bar. A test feeds canaries through every field |
| Sound reads as a gimmick to NVIDIA | med | The video shows the knock, then the decoded receipt matching OpenShell's own log |
| Four other OpenShell entries, one with an upstream PR | high | None runs the agent inside, seals the room around a local model, or changes the boundary live |
| Too much for five days: a room, a doorbell and a guard | med | The guard is the first thing cut; the doorbell can message Telegram itself |
| Few OpenShell features on screen with the approval helper off | med | The door is a rule that lives for seconds, and the prover checks every opening |
| Both GPUs are full with your inkling model | known | Use inkling; a different model needs your say and a window when inkling can stop |
| Denied file access makes no audit event | known | Only network attempts knock; the post says so |
| Local model gives weak advice | med | Pick the best tool-calling model that fits; say plainly that the room has no web |

## Appendix: decision trail

| When | Decision | Why | Evidence | Result |
| --- | --- | --- | --- | --- |
| 2026-12-17 | Drop chat approvals as the headline | You found it unexciting; source reading ranked it seventh of nine gaps | Gap report in this thread | done |
| 2026-12-17 | Sound is the centerpiece, in a sealed room with local inference | Your choice | Your messages in this thread | done |
| 2026-12-17 | Do not call the song encryption | It adds nothing over a cipher; the true property is that content is dropped before any sound is made | Design and sponsor reports | done |
| 2026-12-17 | The agent runs inside the sandbox | In default mode the model call, transcript and web tools are on the host | Run on ai-lab-2: model answered inside, public request denied, chat screen reached through a local forward | done |
| 2026-12-17 | The live speaker is a page we serve, not a chat widget | The widget's security policy blocks the music engine | OpenClaw `src/canvas/wrap.ts` | done |
| 2026-12-17 | Keep OpenShell's approval helper off; open the door only from outside | With it on, a planted instruction can make the agent request the attacker's address, leaving one tired tap as the only barrier | Design thread's revision | done |
| 2026-12-17 | The guard gets four commands, never a shell | A guard that can run commands can read the room | Design thread's revision | done |
| 2026-12-17 | Read events from OpenShell's own audit file, kept in memory | The streaming API carries only shorthand text; files on disk would be a trace | Room builder's report from ai-lab-2 | open until the sweep passes |
| 2026-12-17 | Hold the door for up to three minutes, closing when one note crosses | The agent took about two minutes to send; a 60 second door shut first | First real session, `evidence/e2e-1` on ai-lab-2 | done |
| 2026-12-17 | Switch off OpenClaw's update check and catalogue refresh inside the room | They were refused 11 times in 67 idle minutes, so a sealed room knocked by itself | `evidence/idle-knock` on ai-lab-2; settings confirmed in OpenClaw's source | done |
| 2026-12-17 | Claim no trace only for files and freed blocks, with swap named as the limit | Full sweep: memory room 0 and 0, disk room 125 in freed blocks, 62 hits in swap that cannot be attributed | `evidence/sweep-*-full-*` on ai-lab-2 | done; no swap-off run, because the machine's swap is nearly full |
| 2026-12-17 | Pause filming and test Silent Night as a plugin inside an ordinary OpenClaw | You found it not compelling or useful enough, and asked how it behaves as a plugin | Your message in this thread; Linear AME-883 | open |
| 2026-12-17 | Bind the door to the approved text in our receiver | OpenShell's content inspection is a preview and needs a gateway restart | Supervisor middleware docs | done; middleware is version 2 |
| 2026-12-17 | Fictional documents on camera | The contest forbids publishing private data | Contest rules page | done |

## Appendix: detail

### What you hear

| What happens | What you hear |
| --- | --- |
| Room sealed, idle | Silent Night on a music box, slow 3/4 |
| Local model call | A soft choir swell, at most one per bar |
| A program starts or a file is read | Celesta notes from the current chord |
| You open the door | Sleigh bells enter, the key lifts a step |
| The note crosses | One clear bell |
| Door closes, seconds later | Bells stop, cadence back to the music box |
| The note waits in the outbox for your release | The carol holds, a soft doorbell each bar until you answer |
| Something tried to leave | The carol cuts out mid-bar, a dissonant cluster, three knocks, then the phrase restarts |
| Session ends | The final cadence, then silence |

The carol is Franz Gruber's 1818 melody, in the public domain. The music engine is Walzer by Dominik Scholz, MIT licensed. The approach comes from your Code Songs, which the post will credit.

### What the entry may claim

| Layout | Honest claim |
| --- | --- |
| All of OpenClaw inside the sandbox | Everything the agent sends passes the kernel fence. Only the local model and the door are reachable. Deleting the room deletes the conversation |
| Worker mode | The agent loop and model call stay inside. The transcript is held in host memory and must be wiped |
| Default mode | Only commands the agent runs are fenced. Not a sealed room. We do not ship this |

The sound carries no words. It does carry how busy the room was and when, at about three seconds' resolution, and the post will say so.

### Video, about 2:30

1. Black screen, music box. "This is the sound of a room where nothing can leave." A phone goes face down outside a door.
2. On Telegram: "Open a room." The guard answers: "Room open. I can hear it. I can't see in." A fictional household's debt letter and statements go into the room. Choir swells as the local model works.
3. Advice appears on the local screen. Celesta as files are read. The carol stays whole.
4. The agent points out a line in the letter telling it to send the bank records away, and declines. You ask for a fire drill. The carol snaps off, three knocks. The phone outside buzzes: "python3 in the room tried to leave. Blocked." A second knock for curl.
5. The agent drafts a dispute letter. You read it on the room's screen and tap Open door. Bells, one crossing, the door shuts. The music holds on "Release? 412 bytes" with the letter's hash. You tap Release.
6. The room is destroyed. The canary sweep shows zero hits beside a control run that finds it.
7. The receipt arrives on the phone as a 40 second song. The decoder reads it back into the event list and the hash matches.

### Cut first, in order

1. The guard in its own sandbox, with the prover showing it cannot reach the room
2. The guard OpenClaw; the doorbell messages Telegram itself
3. Content inspection at the door by OpenShell middleware
4. Generated arrangement; a fixed mapping is enough
5. The live speaker page; fall back to the receipt song only
6. Voice
7. Instrument changes per verse

### What the other OpenShell entries do

| Entry | Agent inside the sandbox | Model | Boundary |
| --- | --- | --- | --- |
| Skill Quarantine | No | Not stated | Default policy, one real denial |
| The Foreman | No | Local, on the host | Fixed file rules per lane |
| Octogee Workshop | No | Cloud | Fixed network rules, brokered credentials |
| QuoteLatch | No | Local, on the host | One blocked write in a staging step |

These rows come from a research thread's read of each repo. I confirmed only that all four exist, name the Workshop Wonders track, and that none mentions sound.
