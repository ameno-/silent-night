"""Reduce `openshell logs <room> --tail` to a few safe fields. Writes only the fields below, never log text."""
import json, os, re, select, subprocess, time

ROOM, DOOR_PORT, MODEL_PORT = os.environ["ROOM_NAME"], os.environ["DOOR_PORT"], os.environ["FWD_PORT"]
FROM_START = os.environ.get("FROM_START") == "1"  # print the room's whole log from its creation on
HOLD_MS = 250  # a refused DNS lookup and the denied connection right after it are one attempt
LINE = re.compile(r"^\[(\d+)\.(\d+)\] \[sandbox\] \[OCSF \] \[ocsf\] (\S+) \[\w+\] (.*)$")
OPEN = re.compile(r"^(ALLOWED|DENIED) (\S+?)\(\d+\) -> \S+?:(\d+) \[policy:([\w-]+)")
HTTP_DENY = re.compile(r"^DENIED \w+ https?://[^/\s:]+:?(\d+)?")
PROGRAMS = ("python3", "curl", "node")


def program(exe):
    base = os.path.basename(exe)
    return next((p for p in PROGRAMS if base.startswith(p)), "other")


def rule(policy, port):
    if policy in ("local_model", "door"):
        return policy
    return {MODEL_PORT: "local_model", DOOR_PORT: "door"}.get(port, "other")


def out(obj):
    print(json.dumps(obj, separators=(",", ":")), flush=True)


def door_state():
    r = subprocess.run(["openshell", "sandbox", "get", ROOM, "--policy-only"], capture_output=True, text=True)
    return "open" if re.search(r"^  door:", r.stdout, re.M) else "closed"


class Reducer:
    def __init__(self):
        # the log replays history on connect; skip anything older. With --from-start the first
        # connection prints all of it; the floor applies only to later reconnects.
        self.floor = int(time.time() * 1000) if not FROM_START else -1
        self.floor_on = not FROM_START
        self.door = None
        self.held = None  # a lookup refusal waiting to see whether a denied connection follows

    def flush(self):
        if self.held:
            out(self.held); self.held = None

    def check_door(self, t):
        state = door_state()
        if state != self.door:
            self.door = state
            out({"time": t, "kind": "door", "state": state})

    def handle(self, line):
        m = LINE.match(line)
        if not m:
            return
        t, kind, rest = int(m.group(1)) * 1000 + int(m.group(2)), m.group(3), m.group(4)
        if self.floor_on and t <= self.floor:
            return
        self.floor = t
        if self.held and t - self.held["time"] > HOLD_MS:
            self.flush()
        if kind == "NET:OPEN":
            o = OPEN.match(rest)
            if o:
                if o.group(1) == "DENIED":
                    self.held = None  # this event replaces the lookup refusal of the same attempt
                out({"time": t, "kind": "net", "disposition": o.group(1).lower(),
                     "rule": rule(o.group(4), o.group(3)), "program": program(o.group(2))})
        elif kind == "NET:REFUSE" and rest.startswith("DENIED"):
            self.flush()
            # a lookup refusal names no program; the door's own host name tells which rule was knocked on
            door = rest.split()[1:2] == ["host.openshell.internal"]
            self.held = {"time": t, "kind": "net", "disposition": "denied",
                         "rule": "door" if door else "other", "program": "other"}
        elif kind.startswith("HTTP:") and rest.startswith("DENIED"):
            h = HTTP_DENY.match(rest)
            out({"time": t, "kind": "net", "disposition": "denied", "rule": rule("-", (h and h.group(1)) or ""),
                 "program": "other"})
        elif kind == "CONFIG:LOADED":
            self.check_door(t)


def room_exists():
    r = subprocess.run(["openshell", "sandbox", "list"], capture_output=True, text=True)
    return any(l.split()[:1] == [ROOM] for l in r.stdout.splitlines())


def main():
    r = Reducer()
    while True:
        if FROM_START:
            while not room_exists():
                time.sleep(1)
        n = "100000" if FROM_START else "0"
        p = subprocess.Popen(["openshell", "logs", ROOM, "--tail", "-n", n, "--source", "sandbox"],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
        if not FROM_START or r.door is not None:
            r.check_door(int(time.time() * 1000))
        elif r.floor < 0:
            r.door = "closed"  # a room starts with the door closed; later policy loads re-check
            out({"time": int(time.time() * 1000), "kind": "door", "state": "closed"})
        buf = b""
        while True:
            ready, _, _ = select.select([p.stdout], [], [], HOLD_MS / 1000 if r.held else None)
            if not ready:
                r.flush()  # nothing followed the refusal: it stands alone
                continue
            chunk = os.read(p.stdout.fileno(), 65536)
            if not chunk:
                break
            *lines, buf = (buf + chunk).split(b"\n")
            for raw in lines:
                r.handle(raw.decode("utf-8", "replace").strip())
        r.flush()
        r.floor_on = True
        time.sleep(2)  # stream ended (room closed or gateway restarted): connect again


try:
    main()
except KeyboardInterrupt:
    pass
