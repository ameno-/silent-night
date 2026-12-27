import { Type } from "typebox";
import { defineFeatureContract } from "openclaw/plugin-sdk/feature-contract";

const Counts = Type.Object({ allowed: Type.Integer(), denied: Type.Integer() });
export const contract = defineFeatureContract({
  pluginId: "silent-night",
  operations: {
    wall: {
      kind: "query",
      description: "Show the sandboxes the Gateway created, which session each belongs to, and what the wall allowed and refused.",
      input: Type.Object({}, { additionalProperties: false }),
      output: Type.Object({
        sandboxes: Type.Array(Type.Object({ sandbox: Type.String(), sessionKey: Type.Union([Type.String(), Type.Null()]), counts: Counts, lastDenied: Type.Union([Type.String(), Type.Null()]) })),
        grants: Type.Array(Type.Object({ sandbox: Type.String(), program: Type.String(), host: Type.String(), port: Type.Integer(), how: Type.String(), closesInSeconds: Type.Integer() })),
        standingGrants: Type.Integer(),
      }),
    },
    allow: {
      kind: "action",
      description: "Ask to allow destinations the sandbox refused in this session. Pass host and port from each refusal, up to four. Each becomes its own narrow rule bound to the program that was refused, and expires. The user approves unless their standing allowance already covers it.",
      input: Type.Object({ destinations: Type.Array(Type.Object({ host: Type.String({ maxLength: 253 }), port: Type.Integer({ minimum: 1, maximum: 65535 }) }, { additionalProperties: false }), { minItems: 1, maxItems: 4 }) }, { additionalProperties: false }),
      output: Type.Object({ message: Type.String() }),
      tool: { name: "sandbox_allow_request", label: "Ask to allow a refused destination" },
    },
    room: {
      kind: "action",
      description: "Open or close the sealed room, run its pre-flight check with fixes, or ask for its one-note door. This is the owner's command, not the agent's: it is not offered as a tool.",
      input: Type.Object({ action: Type.String({ maxLength: 16 }), folder: Type.Optional(Type.String({ maxLength: 512 })) }, { additionalProperties: false }),
      output: Type.Object({ message: Type.String() }),
    },
    room_door_request: {
      kind: "action",
      description: "Ask the owner to open the sealed room's door for one note, up to three minutes. Call this tool directly with no introductory text when the owner says \"Open the room's door for one note.\". The owner answers with an approval card; the plugin checks the rule with the prover, opens the listener and posts the result. After approval, follow the door skill: send the prepared note from your workspace once with the sender, then reply NO_REPLY.",
      input: Type.Object({}, { additionalProperties: false }),
      output: Type.Object({ message: Type.String() }),
      tool: { name: "room_door_request", label: "Ask to open the room's door" },
    },
    room_note_release: {
      kind: "action",
      description: "Ask the owner to release the one note the room sent, or to drop it. The card shows the note's size and SHA-256, never its text. Call this tool directly with no introductory text. After the approval succeeds and the note is released, reply exactly NO_REPLY: the plugin already posts the result in the chat.",
      input: Type.Object({}, { additionalProperties: false }),
      output: Type.Object({ message: Type.String() }),
      tool: { name: "room_note_release", label: "Ask to release the waiting note" },
    },
  },
  events: {},
});
