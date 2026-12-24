#!/usr/bin/env python3
"""Add the door rule to a policy file. Usage: policy_door.py IN.yaml OUT.yaml PORT
The door: POST /note on host.openshell.internal:PORT, from /usr/bin/python3.12 only."""
import sys, yaml
src, dst, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
p = yaml.safe_load(open(src))
if p is None:
    p = {}
if not isinstance(p, dict):
    raise SystemExit("policy file is not a mapping")
network = p.get("network_policies")
if network is None:
    network = {}
if not isinstance(network, dict):
    raise SystemExit("network_policies must be a mapping or empty")
if "door" in network:
    raise SystemExit("door rule already present; run door-close.sh first")
network["door"] = {
    "name": "door",
    "endpoints": [{"host": "host.openshell.internal", "port": port, "protocol": "rest",
                   "enforcement": "enforce", "rules": [{"allow": {"method": "POST", "path": "/note"}}]}],
    "binaries": [{"path": "/usr/bin/python3.12"}],
}
p["network_policies"] = network
yaml.safe_dump(p, open(dst, "w"), sort_keys=False)
