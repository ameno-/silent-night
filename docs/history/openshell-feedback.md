# OpenShell feedback

From building a sealed room (an OpenClaw agent in an OpenShell sandbox, a local model as its only way out) on one Ubuntu 26.04 host, kernel 7.0, Docker 29.1.3, OpenShell 0.1.12. Everything below was observed on that host; the evidence files are in the repository's `evidence/` directory.

## What worked well

- **Default deny is real and readable.** A request outside the policy returned a 403 with `policy_denied`, the missing rule and next steps (`evidence/step3-denied-response.txt`). With the sealed policy, the model host answered and public egress stayed denied.
- **Approval round trip.** A proposal sent to `policy.local` showed up in `openshell rule get --status pending` with the prover's verdict. After `rule approve` the retry succeeded in 4.6 s; `rule reject` woke the waiting agent in about 48 ms; `policy update --remove-rule --wait` took about 3.9 s until the first 403.
- **Prover with a counterexample.** `openshell policy prove` gave `within_boundary` for two candidate policies and `exceeds_boundary` for a third, with a concrete counterexample (`host=example.com:443 destination_ip=8.8.8.8 ... method=GET path=/`). That made "refuse to open the door unless the prover agrees" a one-line check.
- **Live policy changes.** A door to one host port opened in 0.6 to 7 s and closed in 1.5 to 3 s, without recreating the sandbox.
- **Per-sandbox tmpfs mounts** through `--driver-config-json` let the room keep its files in RAM, and the cgroup charged them to the container.

## Friction (OpenShell 0.1.12)

1. **0.1.13 ships no deb, rpm or snap.** The release assets for v0.1.12 include deb, rpm and snap; v0.1.13 lists only tar.gz files and Windows zips. I installed 0.1.12 from the deb. A package or a note in the release text on how to install would help.
2. **A rule's binary must be the resolved path.** `/usr/bin/python3.12` matched; the `python3` symlink did not. A denial that says "binary resolves to X" would save the search.
3. **`--allowed-ip 127.0.0.1/32` is rejected**, so a sandbox cannot reach a model server on host loopback. I ran a small forwarder on the docker0 address and allowed `172.17.0.1/32`. A documented host-loopback option, or the reason it is refused in the error text, would help.
4. **`--driver-config-json` takes only `cdi_devices` and `mounts`.** A `log_driver` field fails with `unknown field log_driver, expected cdi_devices or mounts`. Memory and swap limits are not accepted either, so I applied them with `docker update` after creation.
5. **Per-sandbox driver config needs `allow_driver_config = true`** in the gateway file. It is easy to miss; the error for leaving it out should name the key.
6. **Network events reach the host in two weaker forms.** Full OCSF JSON only appeared in the supervisor container's output; the streaming API and `openshell logs` carry shorthand text. Parsing shorthand meant matching strings. A structured stream from the API would help.
7. **No end-of-request event.** The sandbox log records the start of a connection and request, with no end, status or duration. I could not show how long a model call took from events alone.
8. **A DNS refusal has no process name.** A denied request to the closed door showed as a refused lookup with no program, so it could not be tied to a binary.
9. **No audit event for a denied file access.** Across 899 captured events there is no file-access event class; I did not trigger a denied read on purpose to confirm the gap, so treat this as unconfirmed.
10. **Argument fragments in audit events.** `actor.process.cmd_line` on network events holds a comma-joined list of paths and arguments (`/dev/null, /bin/sh, /tmp/poll.sh`; one event held a file name chosen by the agent). Content the user typed can reach the audit log this way. An option to omit or hash it would help.
11. **Exec command previews in the gateway journal at `info`.** With the gateway at `info`, an argument passed to `openshell sandbox exec` appeared twice in the journal and once in syslog. I run the gateway at `warn` for that reason. I did not check what the unset default is.
12. **Approved rules do not expire.** I saw no expiry option on `rule approve`, and an approved door rule stayed until I removed it with `--remove-rule`. A time limit on approval would suit a door that should close itself.
13. **`openshell status` sometimes reports "not connected" for a few seconds** with the gateway running; two of my scripted runs failed on it before I added a retry.
