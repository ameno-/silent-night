#!/usr/bin/env python3
"""A host-side proxy that puts the Magpie key in one place.

The room's OpenClaw Gateway talks to this on loopback with a placeholder
credential; this adds the real key when it forwards to Magpie. The key is read
from the env file at startup and never printed, never logged and never written
to a file. Nothing in the sandbox can reach it: it binds 127.0.0.1 only.

Usage:
  magpie_proxy.py --key-file ~/.openclaw/silent-night-video.env \\
                  --base-url https://magpie.example/v1 [--port 8781] [--check]

With --check it makes no model call: it reports whether the key file exists,
its mode, and whether the base URL is set. It never prints the key.

The proxy speaks the small part of the OpenAI API the Gateway needs:
  GET  /v1/models          -> forwarded unchanged
  POST /v1/chat/completions -> forwarded with the real Authorization header

A 401, a 402, a 429, or a budget refusal is written as a short reason to
--stop-file (when set) so the unattended run can stop at once. Token usage is
summed into --usage-file when the upstream returns it. Neither file ever holds
the key or the prompt text.
"""
import argparse
import http.server
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request

PLACEHOLDER = "placeholder"
MAX_ATTEMPTS = 4
BACKOFF_SECONDS = (1.0, 2.0, 4.0)


def read_key(path):
    """Return the key from the env file, or None. The value never reaches stdout."""
    try:
        with open(path, "r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                name, _, value = line.partition("=")
                if name.strip() == "MAGPIE_API_KEY":
                    value = value.strip().strip('"').strip("'")
                    return value or None
    except OSError:
        return None
    return None


def key_file_mode(path):
    try:
        return os.stat(path).st_mode & 0o777
    except OSError:
        return None


def upstream_url(base_url, path):
    """Join the configured base URL and the incoming path without doubling /v1."""
    base = base_url.rstrip("/")
    if not path.startswith("/"):
        path = "/" + path
    if base.endswith("/v1"):
        if path.startswith("/v1/"):
            path = path[len("/v1"):]
        elif path == "/v1":
            path = ""
    return base + path


def retry_delay(headers, attempt):
    """Seconds to wait before the next attempt; honours Retry-After."""
    raw = headers.get("Retry-After") if headers is not None else None
    if raw:
        try:
            return max(0.0, min(30.0, float(str(raw).strip())))
        except ValueError:
            pass
    return BACKOFF_SECONDS[min(attempt - 1, len(BACKOFF_SECONDS) - 1)]


def classify_stop(status, payload):
    """Return a short stop reason for a key, rate-limit or budget refusal, else ''."""
    if status == 401:
        return "the provider rejected the key (401)"
    if status == 402:
        return "the provider budget is spent (402)"
    low = payload[:4000].decode("utf-8", "replace").lower()
    if status == 429:
        if any(word in low for word in ("budget", "credit", "quota", "usage limit", "token plan", "insufficient", "spend")):
            return "the provider budget is spent (429)"
        return "the provider rate-limited the request (429)"
    if status == 403 and any(word in low for word in ("budget", "credit", "quota", "usage limit", "token plan", "insufficient")):
        return "the provider budget is spent (403)"
    return ""


def parse_usage(obj):
    if not isinstance(obj, dict):
        return None
    u = obj.get("usage")
    if not isinstance(u, dict):
        return None
    out = {}
    for k in ("prompt_tokens", "completion_tokens", "total_tokens"):
        v = u.get(k)
        if isinstance(v, (int, float)):
            out[k] = int(v)
    return out or None


def sse_usage(buffer, usage):
    """Consume complete SSE lines from buffer, merging any usage block; return the leftover."""
    while b"\n" in buffer:
        raw, buffer = buffer.split(b"\n", 1)
        line = raw.strip()
        if not line.startswith(b"data:"):
            continue
        data = line[5:].strip()
        if not data or data == b"[DONE]":
            continue
        try:
            obj = json.loads(data.decode("utf-8", "replace"))
        except Exception:
            continue
        u = parse_usage(obj)
        if u:
            usage.update(u)
    return buffer


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    base_url = ""
    key = ""
    stop_file = ""
    usage_file = ""
    verbose = False
    usage_lock = threading.Lock()
    usage_totals = {"requests": 0, "prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}

    def log_message(self, fmt, *args):
        # The default logger writes the request line, which is harmless, but keep it quiet
        # and never write headers or bodies.
        if self.verbose:
            sys.stderr.write("proxy: " + (fmt % args) + "\n")

    def _write_stop(self, reason):
        sys.stderr.write("proxy: STOP: %s\n" % reason)
        sys.stderr.flush()
        if not self.stop_file:
            return
        try:
            with open(self.stop_file, "w", encoding="utf-8") as fh:
                fh.write(reason + "\n")
        except OSError as e:
            sys.stderr.write("proxy: could not write stop file: %s\n" % type(e).__name__)

    def _record_usage(self, usage):
        if not usage:
            return
        with Handler.usage_lock:
            Handler.usage_totals["requests"] += 1
            for k in ("prompt_tokens", "completion_tokens", "total_tokens"):
                if k in usage:
                    Handler.usage_totals[k] += usage[k]
            if self.usage_file:
                try:
                    with open(self.usage_file, "w", encoding="utf-8") as fh:
                        json.dump(Handler.usage_totals, fh, indent=2)
                        fh.write("\n")
                except OSError:
                    pass

    def _send_bytes(self, status, content_type, payload):
        self.send_response(status)
        self.send_header("Content-Type", content_type or "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        try:
            self.wfile.write(payload)
            self.wfile.flush()
        except OSError:
            pass

    def _relay(self, method):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        url = upstream_url(self.base_url, self.path)
        req = urllib.request.Request(url, data=body, method=method)
        for name, value in self.headers.items():
            lowered = name.lower()
            if lowered in ("host", "content-length", "authorization", "connection", "accept-encoding"):
                continue
            req.add_header(name, value)
        req.add_header("Authorization", "Bearer " + self.key)
        if not req.has_header("Content-Type"):
            req.add_header("Content-Type", "application/json")
        attempt = 0
        while True:
            attempt += 1
            try:
                resp = urllib.request.urlopen(req, timeout=600)
                break
            except urllib.error.HTTPError as e:
                payload = e.read()[:4000]
                stop = classify_stop(e.code, payload)
                budget = stop.startswith("the provider budget")
                retryable = (e.code >= 500) or (e.code == 429 and not budget)
                if retryable and attempt < MAX_ATTEMPTS:
                    delay = retry_delay(e.headers, attempt)
                    sys.stderr.write(
                        "proxy: upstream returned %d; retry %d/%d in %.1fs\n"
                        % (e.code, attempt, MAX_ATTEMPTS - 1, delay)
                    )
                    sys.stderr.flush()
                    time.sleep(delay)
                    continue
                if e.code == 401:
                    payload = b'{"error":{"message":"the provider rejected the key (401)"}}\n'
                if e.code >= 500 and not stop:
                    stop = "the provider failed after %d attempts (%d)" % (attempt, e.code)
                self._send_bytes(e.code, e.headers.get("Content-Type", "application/json"), payload)
                if stop:
                    self._write_stop(stop)
                return
            except urllib.error.URLError as e:
                if attempt < MAX_ATTEMPTS:
                    delay = BACKOFF_SECONDS[min(attempt - 1, len(BACKOFF_SECONDS) - 1)]
                    sys.stderr.write(
                        "proxy: upstream unreachable (%s); retry %d/%d in %.1fs\n"
                        % (type(e).__name__, attempt, MAX_ATTEMPTS - 1, delay)
                    )
                    sys.stderr.flush()
                    time.sleep(delay)
                    continue
                msg = "the provider could not be reached: %s" % e.reason
                self._send_bytes(502, "application/json", json.dumps({"error": {"message": msg}}).encode("utf-8"))
                return

        ctype = resp.headers.get("Content-Type", "application/json")
        if "text/event-stream" in (ctype or "").lower():
            self.send_response(resp.status)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            usage = {}
            pending = b""
            try:
                while True:
                    chunk = resp.read(4096)
                    if not chunk:
                        break
                    self.wfile.write(("%x\r\n" % len(chunk)).encode("ascii") + chunk + b"\r\n")
                    self.wfile.flush()
                    pending = sse_usage(pending + chunk, usage)
                try:
                    self.wfile.write(b"0\r\n\r\n")
                    self.wfile.flush()
                except OSError:
                    pass
            finally:
                resp.close()
            self._record_usage(usage)
            return

        payload = resp.read()
        resp.close()
        self._send_bytes(resp.status, ctype, payload)
        try:
            self._record_usage(parse_usage(json.loads(payload.decode("utf-8", "replace"))))
        except Exception:
            pass

    def do_GET(self):
        if self.path.rstrip("/") in ("/healthz", "/health"):
            payload = json.dumps({"ok": True, "upstream": self.base_url}).encode("utf-8")
            self._send_bytes(200, "application/json", payload)
            return
        self._relay("GET")

    def do_POST(self):
        self._relay("POST")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--key-file", default=os.path.expanduser("~/.openclaw/silent-night-video.env"))
    ap.add_argument("--base-url", default=os.environ.get("MAGPIE_BASE_URL", ""))
    ap.add_argument("--port", type=int, default=8781)
    ap.add_argument("--host", default="127.0.0.1", help="bind address; loopback only by default")
    ap.add_argument("--stop-file", default="", help="write a short reason here on 401, 402, 429 or a spent budget")
    ap.add_argument("--usage-file", default="", help="write summed token usage here")
    ap.add_argument("--check", action="store_true", help="report readiness and exit without serving")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    problems = []
    mode = key_file_mode(args.key_file)
    if mode is None:
        problems.append("key file %s does not exist" % args.key_file)
    elif mode != 0o600:
        problems.append("key file %s has mode %o, expected 600" % (args.key_file, mode))
    if not args.base_url:
        problems.append("no Magpie base URL: set MAGPIE_BASE_URL or pass --base-url")
    key = read_key(args.key_file) if mode is not None else None
    if key is None and mode is not None:
        problems.append("key file %s has no MAGPIE_API_KEY line" % args.key_file)

    if args.check:
        print("key file:      %s" % ("present, mode %o" % mode if mode is not None else "MISSING"))
        print("key present:   %s" % ("yes" if key else "no"))
        print("base URL:      %s" % (args.base_url or "UNSET"))
        for p in problems:
            print("PROBLEM: %s" % p)
        print("check: %s" % ("FAILED" if problems else "ok"))
        return 1 if problems else 0

    if problems:
        for p in problems:
            sys.stderr.write("error: %s\n" % p)
        return 1

    Handler.base_url = args.base_url
    Handler.key = key
    Handler.stop_file = args.stop_file
    Handler.usage_file = args.usage_file
    Handler.verbose = args.verbose
    server = http.server.ThreadingHTTPServer((args.host, args.port), Handler)
    server.daemon_threads = True
    sys.stderr.write("proxy: listening on %s:%d for %s\n" % (args.host, args.port, args.base_url))
    sys.stderr.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
