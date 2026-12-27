// Cutting a recorded session by bars. A cut list is
//   { title?: { text, line, bars }, keep: [{ from, to, caption? }], card?: { title, file, seconds } }
// where from..to are bar numbers, both included. The kept bars are played back to back: the music is rendered again
// from only their tuples, so each kept bar keeps its own three seconds of picture and the carol runs on across a cut.

/** Checks the list against the session and returns the kept ranges with the new bar each starts at. */
export function planCut(cuts, nBars) {
  const keep = cuts?.keep;
  if (!Array.isArray(keep) || !keep.length) throw new Error("the cut list needs a non-empty keep array");
  let start = 0, prevTo = -1;
  const ranges = keep.map((r, i) => {
    const { from, to } = r;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from) throw new Error(`keep[${i}]: from and to must be whole bars with 0 <= from <= to`);
    if (to >= nBars) throw new Error(`keep[${i}]: bar ${to} is past the end of the session (${nBars} bars)`);
    if (from <= prevTo) throw new Error(`keep[${i}]: ranges must be in order and not overlap`);
    const out = { from, to, caption: r.caption ?? "", start, bars: to - from + 1, skippedBefore: i > 0 && from > prevTo + 1 };
    start += out.bars;
    prevTo = to;
    return out;
  });
  return { ranges, nKept: start };
}

/** The tuples of the kept bars, renumbered to their place in the cut. */
export function cutTuples(tuples, ranges) {
  const out = [];
  for (const r of ranges) for (const t of tuples) if (t[0] >= r.from && t[0] <= r.to) out.push([t[0] - r.from + r.start, ...t.slice(1)]);
  return out;
}

/** What each cell of the score strip means, in the order of the legend. */
export const KINDS = [
  { id: "quiet", label: "quiet", color: "#39435f" },
  { id: "model", label: "model", color: "#5b9bd5" },
  { id: "knock", label: "knock", color: "#ff6b5b" },
  { id: "door", label: "door open", color: "#e6c98a" },
  { id: "cross", label: "note crossed", color: "#7be0a1" },
  { id: "waiting", label: "waiting", color: "#b48ee0" },
];

/** One kind per bar, from the tuples only. Strongest first: knock, note crossed, waiting, door open (from door_open to door_close), model or work, quiet. */
export function barKinds(tuples, nBars) {
  const has = Array.from({ length: nBars }, () => new Set());
  for (const t of tuples) if (t[0] < nBars) has[t[0]].add(t[1]);
  let open = false;
  return has.map((s) => {
    if (s.has("door_close")) open = false;
    if (s.has("door_open")) open = true;
    if (s.has("blocked")) return "knock";
    if (s.has("door_cross")) return "cross";
    if (s.has("waiting")) return "waiting";
    if (open) return "door";
    if (s.has("model") || s.has("activity")) return "model";
    return "quiet";
  });
}

/** Where cell i of an n-cell strip sits; y and h are the caller's. */
export function stripGeom(n, x0 = 60, width = 1800) {
  const pitch = width / n;
  return Array.from({ length: n }, (_, i) => ({ x: Math.round(x0 + i * pitch), w: Math.max(2, Math.round(pitch) - 3) }));
}
