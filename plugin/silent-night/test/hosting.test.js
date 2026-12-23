// The room's hosted-model wording.
//
// The room's default is a local model. A hosted run sets modelHosting to
// "hosted": the model runs elsewhere and the prompt text leaves the machine;
// the sandbox itself still has no network.
//
// Run: npm test (it compiles src/ first).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  bandTitle, certificateMemoryRow, certificateParagraph, modelBadge, modelHosting,
  modelPickerLabel, openingLabel, pickerHint, receiptLimit, sealedNotice,
} from "../dist/hosting.js";

const here = dirname(fileURLToPath(import.meta.url));
const pluginSrc = join(here, "..", "src");

test("the default is local and only an explicit setting turns it hosted", () => {
  assert.equal(modelHosting(undefined), "local");
  assert.equal(modelHosting("local"), "local");
  assert.equal(modelHosting("hosted"), "hosted");
  assert.equal(modelHosting("nonsense"), "local");
});

test("the hosted badge does not depend on the base URL being a loopback address", () => {
  // A hosted model reached through a local proxy still leaves the machine.
  assert.equal(modelBadge("hosted", true), "hosted");
  assert.equal(modelBadge("hosted", false), "hosted");
  assert.equal(modelBadge("local", true), "local");
  assert.equal(modelBadge("local", false), "gateway");
});

test("hosted wording never calls the model local, says the room has no network, and says the prompt text leaves", () => {
  const hosted = [
    bandTitle("hosted"), modelPickerLabel("hosted"), openingLabel("hosted"),
    certificateMemoryRow("hosted"), certificateParagraph("hosted"), receiptLimit("hosted"),
    sealedNotice("hosted", "DeepSeek V4.1 Flash (hosted via Magpie)"),
    pickerHint("hosted", "magpie", "group/deepseek-v4.1-flash"),
  ];
  for (const line of hosted) {
    assert.ok(!/\blocal\b/i.test(line), `hosted wording says "local": ${line}`);
  }
  assert.equal(bandTitle("hosted"), "Classified · OpenShell sealed sandbox · no network");
  assert.ok(hosted.some((l) => /no network/i.test(l)), "the hosted wording does not say the sandbox has no network");
  assert.ok(hosted.some((l) => /left this machine|leave this machine/i.test(l)), "the hosted wording does not say the prompt text left the machine");
  assert.ok(hosted.some((l) => /magpie/i.test(l)), "the hosted label does not name the provider");
});

test("the profile and the run script carry no fallback model", () => {
  for (const rel of ["tools/demo_profile.py", "tools/room_ui_states.mjs", "tools/ai_lab_run.sh"]) {
    const text = readFileSync(join(here, "..", "..", rel), "utf8");
    assert.ok(!/minimax/i.test(text), `${rel} still mentions MiniMax`);
  }
});

test("the local wording is unchanged, so the default still describes a local model", () => {
  assert.equal(modelPickerLabel("local"), "Model · local only");
  assert.equal(openingLabel("local"), "opening sandbox · no network · local model only");
  assert.equal(bandTitle("local"), "Classified · OpenShell sealed room · no network");
  assert.equal(certificateMemoryRow("local"), "prompt text in the model server's memory");
  assert.ok(/local model server/.test(receiptLimit("local")));
  assert.ok(/local/.test(sealedNotice("local", "Muse Glimmer 1.5 30B Q4 (local)")));
});

test("the plugin's own source carries no leftover hosted-blind wording", () => {
  // Every place that used to hardcode "local" or "no network" now reads the
  // shared wording, so the two modes cannot drift.
  for (const file of ["control-ui.ts", "index.ts", "room.ts"]) {
    const text = readFileSync(join(pluginSrc, file), "utf8");
    const hardcoded = text.match(/"[^"\n]*\b(local model only|no network|local model server)[^"\n]*"/g) ?? [];
    assert.deepEqual(hardcoded, [], `${file} still hardcodes: ${hardcoded.join(", ")}`);
  }
});
