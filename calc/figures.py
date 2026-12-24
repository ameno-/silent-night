"""Read reference figures out of a pack ``figures.json`` file.

Every number this calculator uses comes from a figure in the pack.  Nothing is
hard-coded in this package: when a key is missing, the lookup fails with an
error that names the key rather than falling back to a default.

The pack shape is::

    {
      "tax_year": 2026,
      "items": [
        {"key": "...", "value": ..., "unit": ...,
         "source_url": ..., "retrieved": ..., "quote": ...}
      ]
    }
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any

__all__ = [
    "BadFigureError",
    "CalculatorError",
    "Figure",
    "Figures",
    "MissingFigureError",
    "PackError",
]


class CalculatorError(Exception):
    """Base class for every error this package raises."""


class PackError(CalculatorError):
    """The pack file itself is unusable: bad JSON, wrong shape, duplicate key."""


class MissingFigureError(CalculatorError):
    """A required figure key is not in the pack.

    The message always names the key so the caller can say exactly which figure
    is missing instead of quietly substituting a default.
    """

    def __init__(self, key: str) -> None:
        self.key = key
        super().__init__(
            f"figure key {key!r} is not in the pack; every figure must come "
            "from the pack and there are no defaults"
        )


class BadFigureError(CalculatorError):
    """A figure is present but has a shape this calculator cannot use."""


@dataclass(frozen=True)
class Figure:
    """One item from the pack, with the provenance needed to cite it."""

    key: str
    value: Any
    unit: str | None = None
    source_url: str | None = None
    retrieved: str | None = None
    quote: str | None = None
    source_title: str | None = None


class Figures:
    """An indexed view over a pack file."""

    def __init__(self, data: Any, path: str | Path | None = None) -> None:
        if not isinstance(data, dict):
            raise PackError("the pack must be a JSON object")
        items = data.get("items")
        if not isinstance(items, list):
            raise PackError('the pack must have an "items" list')
        self.tax_year: int | None = data.get("tax_year")
        self.path = str(path) if path is not None else None
        self._figures: dict[str, Figure] = {}
        for raw in items:
            if not isinstance(raw, dict):
                raise PackError("every item in the pack must be an object")
            key = raw.get("key")
            if not isinstance(key, str) or not key:
                raise PackError("every item in the pack needs a non-empty string key")
            if key in self._figures:
                raise PackError(f"duplicate figure key {key!r} in the pack")
            self._figures[key] = Figure(
                key=key,
                value=raw.get("value"),
                unit=raw.get("unit"),
                source_url=raw.get("source_url"),
                retrieved=raw.get("retrieved"),
                quote=raw.get("quote"),
                source_title=raw.get("source_title"),
            )

    @classmethod
    def from_path(cls, path: str | Path) -> "Figures":
        """Load a pack from ``path``."""
        file_path = Path(path)
        try:
            text = file_path.read_text(encoding="utf-8")
        except FileNotFoundError as exc:
            raise PackError(f"pack file not found: {file_path}") from exc
        except OSError as exc:
            raise PackError(f"cannot read pack file {file_path}: {exc}") from exc
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise PackError(f"pack file {file_path} is not valid JSON: {exc}") from exc
        return cls(data, path=file_path)

    def __contains__(self, key: object) -> bool:
        return key in self._figures

    def __len__(self) -> int:
        return len(self._figures)

    def keys(self) -> list[str]:
        """Every key in the pack, sorted."""
        return sorted(self._figures)

    def has(self, key: str) -> bool:
        return key in self._figures

    def figure(self, key: str) -> Figure:
        """Return the whole figure record for ``key``."""
        try:
            return self._figures[key]
        except KeyError:
            raise MissingFigureError(key) from None

    def value(self, key: str) -> Any:
        """Return the raw value of ``key``."""
        return self.figure(key).value

    def number(self, key: str) -> Decimal:
        """Return ``key`` as a decimal number."""
        figure = self.figure(key)
        raw = figure.value
        if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
            raise BadFigureError(f"figure {key!r} is not a number: {raw!r}")
        try:
            return Decimal(str(raw))
        except Exception as exc:  # pragma: no cover - defensive
            raise BadFigureError(f"figure {key!r} is not a number: {raw!r}") from exc

    def rate(self, key: str) -> Decimal:
        """Return ``key`` as a rate between 0 and 1."""
        value = self.number(key)
        if value < 0 or value > 1:
            raise BadFigureError(f"figure {key!r} is not a rate between 0 and 1: {value}")
        return value

    def brackets(self, key: str) -> list[tuple[Decimal, Decimal]]:
        """Return ``key`` as an ascending list of ``(threshold, rate)`` pairs."""
        raw = self.figure(key).value
        if not isinstance(raw, list) or not raw:
            raise BadFigureError(f"figure {key!r} is not a list of brackets")
        pairs: list[tuple[Decimal, Decimal]] = []
        for entry in raw:
            if not isinstance(entry, dict) or "over" not in entry or "rate" not in entry:
                raise BadFigureError(
                    f"figure {key!r} has a bracket without both 'over' and 'rate'"
                )
            try:
                pairs.append((Decimal(str(entry["over"])), Decimal(str(entry["rate"]))))
            except Exception as exc:
                raise BadFigureError(f"figure {key!r} has a non-numeric bracket") from exc
        pairs.sort(key=lambda pair: pair[0])
        if pairs[0][0] != 0:
            raise BadFigureError(f"figure {key!r} must start at an 'over' of 0")
        for (lower, rate), (upper, _) in zip(pairs, pairs[1:]):
            if upper <= lower:
                raise BadFigureError(f"figure {key!r} has brackets that do not increase")
            if rate < 0 or rate > 1:
                raise BadFigureError(f"figure {key!r} has a rate outside 0..1: {rate}")
        return pairs

    def strings(self, key: str) -> list[str]:
        """Return ``key`` as a list of strings."""
        raw = self.figure(key).value
        if not isinstance(raw, list) or not all(isinstance(item, str) for item in raw):
            raise BadFigureError(f"figure {key!r} is not a list of strings")
        return list(raw)

    def mapping(self, key: str) -> dict[str, Any]:
        """Return ``key`` as a mapping."""
        raw = self.figure(key).value
        if not isinstance(raw, dict):
            raise BadFigureError(f"figure {key!r} is not an object")
        return raw

    def number_from_mapping(self, key: str, field: str) -> Decimal:
        """Return ``key`` -> ``field`` as a decimal number."""
        mapping = self.mapping(key)
        if field not in mapping:
            raise BadFigureError(f"figure {key!r} has no field {field!r}")
        raw = mapping[field]
        if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
            raise BadFigureError(f"figure {key!r} field {field!r} is not a number: {raw!r}")
        try:
            return Decimal(str(raw))
        except Exception as exc:
            raise BadFigureError(
                f"figure {key!r} field {field!r} is not a number: {raw!r}"
            ) from exc


_THRESHOLD_IN_NAME = re.compile(r"^amount_if_fagi_over_(\d+)(?:_or_(\d+))?$")


def phaseout_steps(figures: Figures, key: str, family: str) -> list[tuple[Decimal, Decimal]]:
    """Read a phase-out ladder out of a pack mapping.

    The pack encodes a phase-out as a mapping whose field names carry the
    income thresholds, for example::

        {
          "single_or_mfs_fagi_over": 100000,
          "mfj_hoh_qss_fagi_over": 150000,
          "amount_if_fagi_over_100000": 1600,
          "amount_if_fagi_over_125000_or_175000": 800,
          "amount_if_fagi_over_150000_or_200000": 0
        }

    The field names hold the thresholds, so nothing here is hard-coded: the
    ladder for a filing family is derived from the names and the values in the
    pack itself.  ``family`` is ``"mfj"`` or ``"single"``.
    """
    mapping = figures.mapping(key)
    family_field = {
        "mfj": "mfj_hoh_qss_fagi_over",
        "single": "single_or_mfs_fagi_over",
    }.get(family)
    if family_field is None:
        raise BadFigureError(f"unknown filing family {family!r}")
    if family_field not in mapping:
        raise BadFigureError(f"figure {key!r} has no field {family_field!r}")

    entries: list[tuple[Decimal, Decimal | None, Decimal]] = []
    for name, value in mapping.items():
        match = _THRESHOLD_IN_NAME.match(name)
        if match is None:
            continue
        single_threshold = Decimal(match.group(1))
        pair_threshold = Decimal(match.group(2)) if match.group(2) else None
        try:
            amount = Decimal(str(value))
        except Exception as exc:
            raise BadFigureError(f"figure {key!r} field {name!r} is not a number") from exc
        entries.append((single_threshold, pair_threshold, amount))
    if not entries:
        raise BadFigureError(f"figure {key!r} holds no phase-out steps")
    entries.sort(key=lambda entry: entry[0])

    if family == "mfj":
        start = Decimal(str(mapping[family_field]))
        ladder = [
            (pair if pair is not None else start, amount)
            for _, pair, amount in entries
        ]
    else:
        ladder = [(single, amount) for single, _, amount in entries]
    ladder.sort(key=lambda step: step[0])
    return ladder
