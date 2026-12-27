// Planned bars -> Walzer song source (a string). Deterministic: same bars, same bytes.
// Used unchanged by the browser (live), the headless render and the receipt.

// One entry per instrument. `kind` is how the notation is read; `chain` is the sound design.
// {G} is replaced by the per-bar gain list.
export const TRACKS = {
  box: { kind: "note", chain: `.sound("kalimba").gain({G}).room(0.25, 2)` },
  boxCut: { kind: "note", chain: `.sound("kalimba").gain({G}).release(0.05)` },
  hold: { kind: "note", chain: `.sound("warmPad").gain({G}).attack(0.6).release(1.2).room(0.3, 2)` },
  choir: { kind: "note", chain: `.sound("voxAh").gain({G}).attack(0.9).release(1.6).room(0.5, 2)` },
  celesta: { kind: "note", chain: `.sound("glass").gain({G}).room(0.3, 2)` },
  bellsEnter: { kind: "sound", chain: `.gain({G}).speed(1.6)` },
  bellsKeep: { kind: "sound", chain: `.gain({G}).speed(1.6)` },
  cross: { kind: "note", chain: `.sound("tubularBells").gain({G}).room(0.4, 2)` },
  doorbell: { kind: "note", chain: `.sound("bell").gain({G}).room(0.3, 2)` },
  cadence: { kind: "note", chain: `.sound("kalimba").gain({G}).room(0.3, 2)` },
  cluster: { kind: "note", chain: `.sound("sawtooth").gain({G}).lpf(1400).attack(0.01).release(0.05)` },
  // The knock: a damped low body, a little wood above it, and a hard click on the attack.
  // The accent makes the first of the three the strongest (a 30-step bar, 100 ms a step).
  knockThud: { kind: "note", chain: `.sound("sine").gain({G}).adsr(0.002, 0.11, 0, 0.02).penv(4).pdecay(0.04).accent("[1@20 1@2 .9@2 .85@2 1@4]")` },
  knockWood: { kind: "sound", chain: `.gain({G}).bpf(420, 2).adsr(0.001, 0.07, 0, 0.02).accent("[1@20 1@2 .9@2 .85@2 1@4]")` },
  knockClick: { kind: "sound", chain: `.gain({G}).hpf(1800).adsr(0.0005, 0.008, 0, 0.004).accent("[1@20 1@2 .9@2 .85@2 1@4]")` },
  endBox: { kind: "note", chain: `.sound("kalimba").gain({G}).room(0.4, 2)` },
  endChoir: { kind: "note", chain: `.sound("voxAh").gain({G}).attack(0.5).release(2.5).room(0.5, 2)` },
};

// Everything except the knock sits 4.4 dB lower, so the knock is the loudest thing in the piece
// without clipping. postgain leaves the gain the receipt decoder reads untouched.
const BED = 0.6;
const num = (x) => String(Math.round(x * 1000) / 1000);

/**
 * bars: array of {layers}. Returns Walzer source. loop=false plays once then rings out.
 * barSec is the length of one 3/4 bar in seconds (Walzer counts four beats per bar, so bpm = 240 / barSec).
 */
export function songSource(bars, { barSec = 3, loop = false, title = "Silent Night", tracks = TRACKS } = {}) {
  const used = Object.keys(tracks).filter((name) => bars.some((b) => b.layers[name]));
  const lines = [`// ${title}: generated, do not edit.`];
  const names = ["rest"];
  lines.push(`const rest = note("~").sound("sine").gain(0);`);
  for (const name of used) {
    const { kind, chain } = tracks[name];
    const items = bars.map((b) => b.layers[name]?.n ?? "~").join(" ");
    const gains = bars.map((b) => num(b.layers[name]?.g ?? 0.5)).join(" ");
    lines.push(`const ${name} = ${kind}("<${items}>")${chain.replace("{G}", `"<${gains}>"`)}${name.startsWith("knock") ? "" : `.postgain(${BED})`};`);
    names.push(name);
  }
  lines.push(`export default song({ title: ${JSON.stringify(title)}, bpm: ${num(240 / barSec)}, bars: ${bars.length}, loop: ${loop} }, { ${names.join(", ")} });`);
  return lines.join("\n") + "\n";
}
