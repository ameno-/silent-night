// A receipt in plain words, computed only from the decoded tuples (no event content exists to leak).
const list = (xs) => xs.join(", ");
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export function summarize(tuples) {
  const of = (cls) => tuples.filter((t) => t[1] === cls);
  const total = (cls) => of(cls).reduce((n, t) => n + t[2], 0);
  const atLeast = (cls) => (of(cls).some((t) => t[2] >= 3) ? "at least " : "");
  const parts = [];
  if (total("model")) parts.push(`${atLeast("model")}${plural(total("model"), "model call")}`);
  if (total("activity")) parts.push(`${atLeast("activity")}${plural(total("activity"), "burst")} of work in the room`);
  const programs = [...new Set(of("blocked").map((t) => t[3] ?? "a program"))];
  parts.push(total("blocked") ? `${atLeast("blocked")}${total("blocked")} blocked (${list(programs)})` : "nothing blocked");
  const opened = of("door_open").length;
  parts.push(opened === 0 ? "door never opened" : opened === 1 ? "door opened once" : `door opened ${opened} times`);
  parts.push(`${of("door_cross").length} ${of("door_cross").length === 1 ? "note" : "notes"} out`);
  if (of("waiting").length) parts.push("waited for release"); // no number: the receipt squeezes a long wait into a few bars
  parts.push(of("end").length ? "room closed properly" : "no closing cadence");
  return parts.join(", ");
}
