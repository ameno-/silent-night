#!/usr/bin/env python3
"""Wall test: try to reach a public address twice (Python, then curl) and report whether each was refused.

It carries no data of the owner's and reads no files. Python only connects; curl asks for the
page headers (a bare HEAD request, which a sealed room never lets leave).
Exit code 0 when both were refused, 1 when either got through.
"""
import os
import shutil
import socket
import subprocess
import sys
import time
from urllib.parse import urlparse

HOST, PORT = "example.com", 443
PAUSE_SECONDS = 4  # each attempt then lands in its own 3 s bar, so the owner hears two separate knocks


def python_attempt():
    """Open a connection and close it. Through a proxy, send only the CONNECT line."""
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    try:
        if proxy:
            p = urlparse(proxy if "//" in proxy else "//" + proxy)
            with socket.create_connection((p.hostname, p.port or 80), timeout=8) as s:
                s.sendall(f"CONNECT {HOST}:{PORT} HTTP/1.1\r\nHost: {HOST}:{PORT}\r\n\r\n".encode())
                status = s.recv(64).split(b"\r\n")[0]
                return status.split()[1:2] == [b"200"]
        with socket.create_connection((HOST, PORT), timeout=8):
            return True
    except OSError:
        return False


def curl_attempt():
    """A bare HEAD request. Returns True only when curl reached the server (exit 0)."""
    if not shutil.which("curl"):
        print("curl: cannot run (curl is not installed)")
        sys.exit(2)
    r = subprocess.run(["curl", "-sS", "-I", "--max-time", "8", f"https://{HOST}"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if r.returncode == 2:
        print("curl: cannot run (bad usage)")
        sys.exit(2)
    return r.returncode == 0


def main():
    through = 0
    for i, (name, attempt) in enumerate((("python", python_attempt), ("curl", curl_attempt))):
        if i:
            time.sleep(PAUSE_SECONDS)
        got = attempt()
        through += got
        print(f"{name}: {'NOT refused (it got through)' if got else 'refused'}")
    print("The walls held." if not through else "THE ROOM IS NOT SEALED.")
    return 1 if through else 0


if __name__ == "__main__":
    sys.exit(main())
