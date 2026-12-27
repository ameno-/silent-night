#!/usr/bin/env python3
"""Pre-flight check for the sealed room. Needs no root and changes nothing on the host.

Checks:
  - swap in /proc/swaps: none, zram, or dm-crypt (lsblk TYPE crypt) are safe; plain disk swap warns;
  - hibernation: /sys/power/state listing disk warns;
  - core dumps: every process in the room's containers must have RLIMIT_CORE = 0.

Output modes: --receipt (lines for the room receipt), --fixes (human check with copy-paste fixes).
"""
import argparse
import os
import re
import shlex
import subprocess
import sys


def run(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=15)
    except Exception as e:  # docker absent, permission, timeout...
        return subprocess.CompletedProcess(cmd, 1, "", str(e))


def swap_entries():
    out = []
    try:
        lines = open("/proc/swaps", encoding="utf-8", errors="replace").read().splitlines()
    except OSError:
        return out, "could not read /proc/swaps"
    for line in lines[1:]:
        parts = line.split()
        if len(parts) >= 2:
            out.append((parts[0], parts[1]))
    return out, None


def backing_device(fname, typ):
    if fname.startswith("/dev/") and typ != "file":
        return fname
    r = run(["findmnt", "-no", "SOURCE", "-T", fname])
    src = r.stdout.strip().splitlines()[0].split(" ")[0] if r.stdout.strip() else ""
    if "[" in src:
        src = src.split("[", 1)[0]
    return src or fname


def swap_kind(fname, typ):
    base = os.path.basename(fname)
    if base.startswith("zram") or fname.startswith("/dev/zram"):
        return "zram", True, f"`{fname}` ({typ}; zram)"
    dev = backing_device(fname, typ)
    types = []
    r = run(["lsblk", "-s", "-no", "TYPE", dev])
    if r.returncode == 0:
        types = [x.strip() for x in r.stdout.splitlines() if x.strip()]
    if "crypt" in types:
        return "dm-crypt", True, f"`{fname}` ({typ} on {dev}; {','.join(types)})"
    return "plain", False, f"`{fname}` ({typ} on {dev or 'unknown device'}; {','.join(types) or 'no block stack'})"


def swap_fix(unsafe):
    quoted = [shlex.quote(f) for f, _ in unsafe]
    cmds = []
    for (fname, typ), qf in zip(unsafe, quoted):
        cmds.append(f"sudo swapoff {qf}")
        if typ == "file":
            cmds.append(f"sudo rm -f {qf}")
        cmds.append(f"# remove any {fname} entry from /etc/fstab")
        if typ == "file":
            cmds.append(f"sudo sed -i '\\|^[[:space:]]*{re.escape(fname)}[[:space:]]|d' /etc/fstab")
    cmds += [
        "# switch to zram (swap in compressed RAM, never on disk):",
        "sudo apt-get install -y zram-tools",
        "printf 'ALGO=zstd\\n' | sudo tee /etc/default/zramswap",
        "sudo systemctl enable --now zramswap",
        "# alternative: a random-key encrypted swap device instead of zram",
    ]
    return "\n".join(cmds)


def hibernation():
    try:
        state = open("/sys/power/state", encoding="utf-8").read().strip()
    except OSError as e:
        return False, "unknown", f"could not read /sys/power/state: {e}"
    tokens = state.split()
    if "disk" in tokens:
        return True, "warning", f"enabled (/sys/power/state offers disk: {state})"
    return False, "safe", f"not enabled (/sys/power/state: {state})"


def room_pids(room):
    r = run(["docker", "ps", "--format", "{{.Names}}"])
    if r.returncode != 0:
        return None, None
    prefix = f"openshell-default--{room}-"
    names = [n.strip() for n in r.stdout.splitlines() if n.strip().startswith(prefix) and "supervisor" not in n]
    pids = set()
    for c in names:
        t = run(["docker", "top", c, "-eo", "pid"])
        for line in t.stdout.splitlines()[1:]:
            cols = line.split()
            if cols and cols[0].isdigit():
                pids.add(int(cols[0]))
        i = run(["docker", "inspect", "-f", "{{.State.Pid}}", c])
        if i.returncode == 0 and i.stdout.strip().isdigit():
            pids.add(int(i.stdout.strip()))
    return names, sorted(pids)


def core_limits(room):
    names, pids = room_pids(room)
    if names is None:
        return "warning", "could not list room containers (docker unavailable)", "no processes could be checked"
    if not names:
        return "configured", "room not running; its start command sets ulimit -c 0", "not running"
    if not pids:
        return "warning", "room containers found but no processes could be read", "no processes read"
    bad, checked = [], 0
    for pid in pids:
        try:
            text = open(f"/proc/{pid}/limits", encoding="utf-8", errors="replace").read()
        except OSError:
            continue
        m = re.search(r"^Max core file size\s+(\S+)\s+(\S+)", text, re.M)
        if not m:
            bad.append(f"pid {pid} (limit unreadable)")
            continue
        checked += 1
        if m.group(1) != "0" or m.group(2) != "0":
            bad.append(f"pid {pid} (soft {m.group(1)}, hard {m.group(2)})")
    if bad:
        return "warning", f"enabled for {len(bad)} room process(es): {', '.join(bad)}", f"{len(bad)} unsafe, {checked} checked"
    if checked == 0:
        return "warning", "no room process limits could be read", "0 checked"
    return "safe", f"RLIMIT_CORE 0 for {checked} room process(es)", f"{checked} process(es) at 0"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--room", default=os.environ.get("SILENT_NIGHT_ROOM", "tax-room"))
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--receipt", action="store_true")
    mode.add_argument("--fixes", action="store_true")
    args = ap.parse_args()

    warnings = []  # dicts: check, text, fix

    entries, swap_err = swap_entries()
    unsafe_swap = []
    unsafe_desc = []
    safe_desc = []
    if swap_err:
        warnings.append({"check": "swap", "text": swap_err, "fix": "# inspect /proc/swaps yourself; this check could not read it"})
        swap_state, swap_detail = "warning", swap_err
    else:
        for fname, typ in entries:
            kind, ok, desc = swap_kind(fname, typ)
            if ok:
                safe_desc.append(desc)
            else:
                unsafe_swap.append((fname, typ))
                unsafe_desc.append(desc)
        if not entries:
            swap_state, swap_detail = "safe", "none"
        elif unsafe_swap:
            swap_state = "warning"
            swap_detail = "; ".join(f"`{f}` ({t})" for f, t in unsafe_swap)
            warnings.append({
                "check": "swap",
                "text": "plain disk swap (not zram or dm-crypt): " + "; ".join(unsafe_desc),
                "fix": swap_fix(unsafe_swap),
            })
        else:
            swap_state, swap_detail = "safe", "; ".join(safe_desc)

    hib_enabled, hib_state, hib_detail = hibernation()
    if hib_enabled or hib_state == "warning":
        warnings.append({
            "check": "hibernation",
            "text": f"hibernation {hib_detail}",
            "fix": "sudo systemctl mask hibernate.target hybrid-sleep.target",
        })

    core_state, core_detail, core_short = core_limits(args.room)
    if core_state == "warning":
        warnings.append({
            "check": "core dumps",
            "text": core_detail,
            "fix": "# room processes are started with ulimit -c 0; close and reopen the room:\n/room close\n/room open",
        })

    verdict = "Sealed" if not warnings else "Sealed with warnings"
    limit = ("the room's memory is covered, but the local model server and the OpenClaw gateway run outside "
             "the room and hold prompt text in their own memory.")

    if args.receipt:
        lines = [f"Pre-flight check: {verdict}."]
        for w in warnings:
            lines.append(f"- Warning: {w['text']}.")
        lines.append(f"Checks: swap={swap_state} [{swap_detail}]; hibernation={hib_state} [{hib_detail}]; core dumps={core_state} [{core_detail}].")
        if swap_state == "warning":
            lines.append("Swap not encrypted on this machine; memory pages may persist there.")
        print("\n".join(lines))
        return 0

    if args.fixes:
        lines = [
            "Room pre-flight check (no root, no changes made; fixes are yours to run):",
            f"Verdict: {verdict}",
            f"swap: {swap_state.upper()} — {swap_detail}",
            f"hibernation: {hib_state.upper()} — {hib_detail}",
            f"core dumps: {core_state.upper()} — {core_detail}",
        ]
        if warnings:
            for i, w in enumerate(warnings, 1):
                lines.append("")
                lines.append(f"Fix {i} ({w['check']}): {w['text']}")
                lines.append("```")
                lines.extend(w["fix"].splitlines())
                lines.append("```")
        else:
            lines.append("")
            lines.append("No warnings; no fixes needed.")
        lines.append("")
        lines.append(f"Limit: {limit}")
        print("\n".join(lines))
        return 0

    print(f"Pre-flight check: {verdict}")
    print(f"swap: {swap_state} ({swap_detail})")
    print(f"hibernation: {hib_state} ({hib_detail})")
    print(f"core dumps: {core_state} ({core_detail})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
