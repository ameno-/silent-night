#!/usr/bin/env python3
"""Add the door rule to a policy file. Usage: policy_door.py IN.yaml OUT.yaml PORT
The door: POST /note on host.openshell.internal:PORT, from /usr/bin/python3.12 only."""
import sys, yaml
src, dst, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
p = yaml.safe_load(open(src))
p.setdefault("network_policies", {})["door"] = {
    "name": "door",
    "endpoints": [{"host": "host.openshell.internal", "port": port, "protocol": "rest",
                   "enforcement": "enforce", "rules": [{"allow": {"method": "POST", "path": "/note"}}]}],
    "binaries": [{"path": "/usr/bin/python3.12"}],
}
yaml.safe_dump(p, open(dst, "w"), sort_keys=False)
