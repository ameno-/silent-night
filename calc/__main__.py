"""Allow ``python3 -m calc`` to run the command line calculator."""

from __future__ import annotations

from .cli import main

if __name__ == "__main__":
    raise SystemExit(main())
