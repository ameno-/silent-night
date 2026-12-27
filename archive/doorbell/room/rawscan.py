# usage: sudo python3 -I rawscan.py DEVICE RUNTAG  -- prints offsets and the canary label only, never disk content
# A canary is SN + RUNTAG + one route letter + 16 hex; the scan holds the tag and the shape, not the values.
import sys, re
dev, tag = sys.argv[1], sys.argv[2]
LAB = {b'd':'doc', b'u':'ui', b'm':'cmd', b'r':'url', b'a':'agenturl', b'x':'execarg'}
rx = re.compile(b'SN' + tag.encode() + b'([dumrax])[0-9a-f]{16}')
CH = 64 << 20; OV = 64   # a canary is 27 bytes, so the overlap covers any match split between two chunks
hits = []
with open(dev, 'rb', buffering=0) as f:
    pos = 0; prev = b''
    while True:
        b = f.read(CH)
        if not b: break
        buf = prev + b; base = pos - len(prev)
        for m in rx.finditer(buf):
            if m.end() > len(prev):   # skip matches fully inside the overlap, seen last round
                hits.append((base + m.start(), LAB[m.group(1)]))
        prev = buf[-OV:]; pos += len(b)
print("scanned bytes:", pos)
for off, k in hits[:400]: print(off, k)
print("total hits:", len(hits), {k: sum(1 for h in hits if h[1] == k) for k in LAB.values()})
