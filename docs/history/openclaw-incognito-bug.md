> Historical snapshot. For current behavior, limits and verification see [the handoff](../handoff.md).

# Incognito session tool runs abort after the first tool call (OpenClaw 2026.12.13)

**Version:** OpenClaw `2026.12.13` (Linux, Node 24.24.0), stock Control UI and Gateway.
**Summary:** An incognito session created through the Control UI executes its first tool call, then does not complete the model follow-up/final reply. Gateway logs `Agent event dispatch failed ... Incognito session descriptions require awaited row preparation` and, when the run ends, `Lifecycle event dispatch failed ... Terminal accounting lost its reply operation`.

## Repro (stock main agent, no plugin view)

1. Start a Gateway with the default Control UI.
2. Open **New session** for agent `main`.
3. Click the **Incognito** toggle, then enter:
   `Use the exec tool to run whoami and reply with its output only.`
4. The session key is `agent:main:dashboard:incognito-<uuid>` (created with `sessions.create { agentId: "main", incognito: true }`).
5. The model requests `exec whoami`; the sandbox returns `sandbox`.

Observed in `/tmp` run logs:

```text
[gateway] Agent event dispatch failed runId=... stream=tool error={"name":"Error","message":"Incognito session descriptions require awaited row preparation","stack":"Error: Incognito session descriptions require awaited row preparation\n    at readResidentSessionRow (file:///.../openclaw/dist/session-row-projection-hMna59IN.mjs:23:3967)\n    at materialize (...)\n    at Object.materializePrivate (...)\n    at describe (...)\n    at AsyncLocalStorage.run (...)"}
[gateway] Lifecycle event dispatch failed sessionKey=agent:main:dashboard:incognito-... error={"name":"Error","message":"Terminal accounting lost its reply operation",...}
[session-events] Session change preparation failed error="Chat session storage admission ended"
```

The UI either stops after the tool result with no final assistant text, or remains at "Working" without a final reply. This reproduced with `plugins.entries.silent-night.enabled=false` (stock 17 plugins, no Silent Night runtime loaded) as well as through the plugin's room view.

## Control

A normal (non-incognito) session on the same `main` agent, created with `sessions.create { agentId: "main" }` (`agent:main:dashboard:<uuid>`), ran the same tool request and produced a normal final assistant message without either error. Normal sessions in the room's dedicated `room` agent also complete multi-tool runs.

## Where it happens (read-only source inspection)

`openclaw/dist/session-row-projection-hMna59IN.mjs`:

- `readResidentSessionRow` checks `r.preparedPrivate` and throws `Incognito session descriptions require awaited row preparation` when an incognito row is read without its private preparation.
- `createSessionRowDescriptionReader`'s synchronous `describe()` calls `e.materializePrivate(i, r)` for incognito rows; the tool-event dispatch path reaches this while the private row preparation is not available.
- The same missing private preparation is connected to the `Terminal accounting lost its reply operation` error thrown from the session controller's `assertCurrent` during lifecycle teardown.

Suggested upstream fix direction: prepare/materialize the private row asynchronously (or skip unavailable private descriptions) in event publication for incognito sessions, and keep the session actor alive through the tool-result continuation.

## Impact

Incognito is the only documented no-archive session path on this build. Any task requiring more than one tool step (read files, then write a note, then call another tool) cannot complete in an incognito session, which blocks privacy-preserving chat agents such as Silent Night's private room until a fallback or fix is available.

## Workaround in Silent Night (not an upstream fix)

Silent Night keeps a `roomIncognito` plugin flag off by default and runs the room on a normal `room` agent session whose `agentDir` and `agents/room` directory live on tmpfs (`/dev/shm`), with `memory.search.enabled=false` for that agent, deleting the session and purging its archive files on close. Set `roomIncognito=true` only after this bug is fixed upstream.
