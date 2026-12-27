"""Progressive bracket arithmetic.

Rates are applied bracket by bracket and each bracket's tax is rounded to the
cent before the lines are added up, the way a return adds them up.  That keeps
the arithmetic reproducible and checkable by hand.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

__all__ = ["BracketLine", "BracketResult", "CENT", "money", "tax_by_brackets"]

CENT = Decimal("0.01")


def money(value: Decimal) -> Decimal:
    """Round ``value`` to the nearest cent, halves up."""
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class BracketLine:
    """One bracket's slice of the tax."""

    rate: Decimal
    lower: Decimal
    upper: Decimal | None
    income_in_bracket: Decimal
    tax: Decimal


@dataclass(frozen=True)
class BracketResult:
    """The full bracket walk for one taxable income."""

    lines: tuple[BracketLine, ...]
    tax: Decimal
    marginal_rate: Decimal
    effective_rate: Decimal

    def as_dict(self) -> dict:
        return {
            "lines": [
                {
                    "rate": str(line.rate),
                    "lower": str(line.lower),
                    "upper": None if line.upper is None else str(line.upper),
                    "income_in_bracket": str(line.income_in_bracket),
                    "tax": str(line.tax),
                }
                for line in self.lines
            ],
            "tax": str(self.tax),
            "marginal_rate": str(self.marginal_rate),
            "effective_rate": str(self.effective_rate),
        }


def tax_by_brackets(
    brackets: list[tuple[Decimal, Decimal]], taxable_income: Decimal
) -> BracketResult:
    """Compute the tax on ``taxable_income`` from an ascending bracket list.

    ``brackets`` is a list of ``(threshold, rate)`` pairs where ``threshold`` is
    the income at which that rate starts, as the pack stores them under
    ``"over"``.  The first threshold must be 0.
    """
    if not brackets:
        raise ValueError("a bracket list cannot be empty")
    if taxable_income <= 0:
        return BracketResult(
            lines=(), tax=Decimal("0.00"), marginal_rate=Decimal("0"), effective_rate=Decimal("0")
        )

    lines: list[BracketLine] = []
    total = Decimal("0.00")
    marginal = brackets[0][1]
    for index, (lower, rate) in enumerate(brackets):
        upper = brackets[index + 1][0] if index + 1 < len(brackets) else None
        ceiling = taxable_income if upper is None else min(taxable_income, upper)
        amount = ceiling - lower
        if amount <= 0:
            continue
        lines.append(
            BracketLine(
                rate=rate,
                lower=lower,
                upper=upper,
                income_in_bracket=amount,
                tax=money(amount * rate),
            )
        )
        total += money(amount * rate)
        marginal = rate
    return BracketResult(
        lines=tuple(lines),
        tax=total,
        marginal_rate=marginal,
        effective_rate=(total / taxable_income).quantize(Decimal("0.0001")),
    )
