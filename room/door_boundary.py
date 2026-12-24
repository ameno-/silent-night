"""Build the trusted ceiling from a shipped base policy, never the live policy."""
from pathlib import Path
import sys
import yaml

policies = Path(__file__).resolve().parent / 'policy'
mode, output, port = sys.argv[1:]
base = {'1': 'room-tool-only.yaml', '0': 'room.yaml'}[mode]
policy = yaml.safe_load((policies / base).read_text())
door = yaml.safe_load((policies / 'door-boundary.yaml').read_text())
door['endpoints'][0]['port'] = int(port)
policy['network_policies']['door'] = door
Path(output).write_text(yaml.safe_dump(policy, sort_keys=False))
