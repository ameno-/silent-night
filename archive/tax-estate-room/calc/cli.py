"""Command line entry point for the room's tax calculator.

    python3 -m calc --figures pack/figures.json federal-income-tax --agi 237600
    python3 -m calc --figures pack/figures.json maryland-income-tax --agi 237600 --exemptions 4
    python3 -m calc --figures pack/figures.json 401k-effect --agi 237600 --extra 5000
    python3 -m calc --figures pack/figures.json maryland-estate-tax --estate 1960420
    python3 -m calc --figures pack/figures.json maryland-inheritance-tax --value 500000 --relationship child

Every result prints the pack keys it used, with the value and the date the
figure was retrieved.
"""

from __future__ import annotations

import argparse
import json
import sys
from decimal import Decimal, InvalidOperation
from typing import Any, Sequence

from .brackets import money
from .figures import CalculatorError, Figures
from .taxcalc import (
    MD_COUNTY_RATE_HOWARD,
    RELATIONSHIPS,
    TaxResult,
    extra_401k_effect,
    federal_income_tax,
    federal_taxable_income,
    maryland_estate_tax,
    maryland_inheritance_exempt_relationships,
    maryland_inheritance_tax,
    maryland_state_and_county_tax,
)

__all__ = ["build_parser", "main"]


def _decimal(value: str) -> Decimal:
    try:
        return Decimal(value.replace(",", "").replace("$", ""))
    except InvalidOperation as exc:
        raise argparse.ArgumentTypeError(f"{value!r} is not a number") from exc


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="calc",
        description=(
            "Federal and Maryland tax figures for one household, read from a "
            "pack figures.json file. Every figure comes from the pack; there "
            "are no defaults."
        ),
    )
    parser.add_argument(
        "--figures",
        required=True,
        help="path to the pack figures.json file",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="print the result as JSON instead of text",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    federal = subparsers.add_parser(
        "federal-income-tax", help="federal income tax on taxable income"
    )
    federal.add_argument("--agi", type=_decimal, help="federal adjusted gross income")
    federal.add_argument(
        "--taxable-income",
        type=_decimal,
        help="taxable income, if it is already known",
    )
    federal.add_argument(
        "--filing-status", default="mfj", choices=["mfj", "single"], help="filing status"
    )

    maryland = subparsers.add_parser(
        "maryland-income-tax", help="Maryland state plus county income tax"
    )
    maryland.add_argument("--agi", type=_decimal, help="federal adjusted gross income")
    maryland.add_argument(
        "--taxable-income",
        type=_decimal,
        help="Maryland taxable income, if it is already known",
    )
    maryland.add_argument(
        "--exemptions",
        type=int,
        default=2,
        help="number of Maryland personal exemptions to claim",
    )
    maryland.add_argument(
        "--filing-status", default="mfj", choices=["mfj", "single"], help="filing status"
    )
    maryland.add_argument(
        "--county",
        default="howard",
        help=(
            "county name; the pack key is md.county_rate.<name> "
            "(default: howard, which the pack spells md.county_rate.howard)"
        ),
    )

    contribution = subparsers.add_parser(
        "401k-effect", help="effect of one more pre-tax 401(k) contribution"
    )
    contribution.add_argument("--agi", type=_decimal, required=True)
    contribution.add_argument("--extra", type=_decimal, required=True)
    contribution.add_argument("--exemptions", type=int, default=2)
    contribution.add_argument(
        "--filing-status", default="mfj", choices=["mfj", "single"]
    )
    contribution.add_argument(
        "--county",
        default="howard",
        help=(
            "county name; the pack key is md.county_rate.<name> "
            "(default: howard, which the pack spells md.county_rate.howard)"
        ),
    )
    contribution.add_argument(
        "--catch-up",
        action="store_true",
        help="add the age-50 catch-up amount from the pack to the limit",
    )

    estate = subparsers.add_parser(
        "maryland-estate-tax", help="Maryland estate tax on a taxable estate"
    )
    estate.add_argument("--estate", type=_decimal, required=True)

    inheritance = subparsers.add_parser(
        "maryland-inheritance-tax",
        help="Maryland inheritance tax for a given relationship",
    )
    inheritance.add_argument("--value", type=_decimal, required=True)
    inheritance.add_argument(
        "--relationship",
        required=True,
        choices=sorted(RELATIONSHIPS),
        help="how the heir is related to the decedent",
    )

    subparsers.add_parser(
        "list-exempt",
        help="list the inheritance-tax exemptions the pack carries",
    )
    return parser


def _county_key(county: str) -> str:
    """The pack key for a county's local income tax rate.

    The pack spells Howard County's key ``md.county_rate.howard``; the name
    comes straight from the pack, so a county the pack does not carry fails
    with an error naming the key rather than a default.
    """
    return f"md.county_rate.{county.strip().lower()}"


def _run(args: argparse.Namespace, figures: Figures) -> TaxResult:
    if args.command == "federal-income-tax":
        if args.taxable_income is not None:
            taxable = args.taxable_income
        elif args.agi is not None:
            taxable = federal_taxable_income(figures, args.agi, args.filing_status)
        else:
            raise SystemExit("give --agi or --taxable-income")
        return federal_income_tax(figures, taxable, args.filing_status)

    if args.command == "maryland-income-tax":
        if args.taxable_income is not None:
            from .taxcalc import maryland_income_tax

            return maryland_income_tax(figures, args.taxable_income, _county_key(args.county))
        if args.agi is None:
            raise SystemExit("give --agi or --taxable-income")
        return maryland_state_and_county_tax(
            figures,
            args.agi,
            args.exemptions,
            args.filing_status,
            _county_key(args.county),
        )

    if args.command == "401k-effect":
        return extra_401k_effect(
            figures,
            args.agi,
            args.extra,
            exemptions=args.exemptions,
            filing_status=args.filing_status,
            county_key=_county_key(args.county),
            catch_up=args.catch_up,
        )

    if args.command == "maryland-estate-tax":
        return maryland_estate_tax(figures, args.estate)

    if args.command == "maryland-inheritance-tax":
        return maryland_inheritance_tax(figures, args.value, args.relationship)

    raise SystemExit(f"unknown command {args.command!r}")


def _format_value(value: Any) -> str:
    if isinstance(value, Decimal):
        return f"${value:,.2f}"
    return str(value)


def render(result: TaxResult, figures: Figures) -> str:
    """Render one result as text, ending with the figures it used."""
    out: list[str] = []
    year = figures.tax_year
    suffix = f" (tax year {year})" if year else ""
    out.append(result.title + suffix)
    out.append("")
    width = max((len(label) for label, _ in result.lines), default=0)
    for label, value in result.lines:
        out.append(f"  {label.ljust(width)}  {_format_value(value)}")
    out.append("")
    out.append("Figures used")
    for figure in result.figures:
        unit = f" [{figure.unit}]" if figure.unit else ""
        retrieved = f" retrieved {figure.retrieved}" if figure.retrieved else ""
        out.append(f"  {figure.key}{unit}{retrieved}")
        if figure.source_url:
            out.append(f"    source: {figure.source_url}")
    return "\n".join(out)


def _render_json(result: TaxResult, figures: Figures) -> str:
    return json.dumps(
        {
            "title": result.title,
            "tax_year": figures.tax_year,
            "lines": [
                {"label": label, "value": _format_value(value)}
                for label, value in result.lines
            ],
            "total": str(money(result.total)),
            "details": {
                key: (str(value) if isinstance(value, Decimal) else value)
                for key, value in result.details.items()
            },
            "figures_used": [
                {
                    "key": figure.key,
                    "value": figure.value,
                    "unit": figure.unit,
                    "source_url": figure.source_url,
                    "retrieved": figure.retrieved,
                    "quote": figure.quote,
                }
                for figure in result.figures
            ],
        },
        indent=2,
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        figures = Figures.from_path(args.figures)
    except CalculatorError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    if args.command == "list-exempt":
        for entry in maryland_inheritance_exempt_relationships(figures):
            print(entry)
        return 0

    try:
        result = _run(args, figures)
    except (CalculatorError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    if args.json:
        print(_render_json(result, figures))
    else:
        print(render(result, figures))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
