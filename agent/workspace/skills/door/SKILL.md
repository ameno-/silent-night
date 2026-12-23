---
name: door
description: Carry one note out of the room through the door when the owner asks to open it.
---

# Door

Use this when the owner asks to open the room's door for one note or to carry a note out.
The owner approves a native card; the plugin checks the rule with the prover, opens the
listener, and posts the result in this chat. You cannot open the door yourself.

## Steps

1. **Open the door first.** When the owner says "Open the room's door for one note." (or asks
   for the door), call `room_door_request` directly at once, with no preamble. Do not say you
   cannot open it.
2. **After approval.** The plugin posts that the door is open. If the note is already written
   in your workspace (for example `household-note.md`), show its full text if you have not
   already, then run the sender once on that file:
   `python3 /sandbox/door/send_note.py household-note.md`.
3. **If the note is not written yet**, write it once in your workspace, show the owner the
   full text, then run the sender on that same file while the door is open.
4. **Show the printed hash and size**, exactly as printed. Tell the owner to compare them with
   what appears outside the room. If they differ, the note should not be trusted.
5. **If the review gate refuses the note**, the note was not accepted. Read the listed
   failures, fix the note in your workspace, show the owner the full revised text, and run the
   sender again while the same opening is still open. If the door itself refused or could not
   be reached, say so and stop; do not try another route, tool or address. On success reply
   exactly `NO_REPLY`: the plugin has already posted the sender's result.

## Rules

- Only one accepted note per opening. A note refused by the review gate was not accepted, so
  send the corrected note once while the same opening is still open.
- Never send a second accepted note through the same opening.
- Never send anything the owner has not seen.
- Once the sender accepts a note, never change the file.
