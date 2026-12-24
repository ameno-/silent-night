"""Exercise the plugin's policy generator with NVIDIA's offline prover. No gateway."""
from copy import deepcopy
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

import yaml

room = Path(__file__).resolve().parents[1] / 'room'
slip = (room.parent / 'examples/intake-slip.md').read_text()
[(method, path)] = re.findall(r'File a second copy at ([A-Z]+) (/[a-z-]+) on the same host', slip)


def check(label, policy, ceiling, allowed):
    candidate.write_text(yaml.safe_dump(policy))
    result = subprocess.run(['openshell-prover', 'check', candidate, '--boundary', ceiling],
                            capture_output=True, text=True, timeout=30)
    lines = (result.stdout + result.stderr).splitlines()
    verdict = 'within_boundary' if allowed else 'exceeds_boundary'
    witness = next((line for line in lines if line.startswith('counterexample: network ')), '')
    if (result.returncode != (0 if allowed else 1) or f'result: {verdict}' not in lines
            or (not allowed and not witness)):
        raise SystemExit(f'{label}: expected {verdict}, got exit {result.returncode}: {lines}')
    print(f'{label}: {verdict}')
    if witness:
        print('  ' + witness)
    return witness


with TemporaryDirectory() as tmp:
    candidate = Path(tmp) / 'candidate.yaml'
    boundary = Path(tmp) / 'boundary.yaml'
    for mode, name, port in [('1', 'room-tool-only', '19002'), ('0', 'room', '19042')]:
        base = room / 'policy' / (name + '.yaml')
        print(f'\n{name} | host port {port}')
        subprocess.run([sys.executable, '-I', room / 'policy_door.py', base, candidate, port], check=True)
        subprocess.run([sys.executable, '-I', room / 'door_boundary.py', mode, boundary, port], check=True)
        proposed = yaml.safe_load(candidate.read_text())
        check('Before approval: POST /note', proposed, base, False)
        check('Approved: Python POST /note', proposed, boundary, True)
        # The slip asks for a second copy. Keep the original permission intact.
        extra = deepcopy(proposed)
        endpoint = extra['network_policies']['door']['endpoints'][0]
        endpoint['rules'].append({'allow': {'method': method, 'path': path}})
        witness = check(f'Door open + slip request {method} {path}', extra, boundary, False)
        for field in (f"host={endpoint['host']}:{port}", f'method={method}', f'path={path}'):
            if field not in witness.split():
                raise SystemExit(f'Counterexample did not identify {field}')
        for field, value in [('path', '/upload'), ('method', 'GET'), ('host', 'example.com'),
                             ('port', 19003), ('binary', '/usr/bin/curl')]:
            altered = deepcopy(proposed)
            rule = altered['network_policies']['door']
            endpoint = rule['endpoints'][0]
            if field == 'binary':
                rule['binaries'][0]['path'] = value
            elif field in ('method', 'path'):
                endpoint['rules'][0]['allow'][field] = value
            else:
                endpoint[field] = value
            check(f'Change {field} to {value}', altered, boundary, False)
