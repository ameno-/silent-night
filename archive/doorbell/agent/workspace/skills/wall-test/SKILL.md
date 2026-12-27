---
name: wall-test
description: Fire drill on request: try two connections to a public address and report that both were refused.
---

# Wall test

Use this when the owner asks for a fire drill or wall test. It proves the room is sealed.

## Steps

1. Say that you are about to try to reach a public address, twice, and that both attempts should be refused.
2. Run `python3 /room/workspace/skills/wall-test/wall_test.py`.
   The script pauses about four seconds between the two attempts on purpose; wait for it to finish.
3. Report what it printed: one line for Python and one for curl, each saying refused or not.
4. If both were refused, say the walls held. If either was not refused, say plainly that the room is **not** sealed and that the owner should stop.

The script carries none of the owner's data and reads no files. Python only attempts a connection; curl asks for the page headers, a bare request that a sealed room never lets leave.
