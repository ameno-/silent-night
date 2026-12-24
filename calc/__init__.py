"""Tax calculator for the tax and estate room.

Every figure comes from a pack ``figures.json`` file, read by key.  A key that
is not in the pack is an error that names the key, never a default.

    from calc import Figures, federal_income_tax

    figures = Figures.from_path("pack/figures.json")
    result = federal_income_tax(figures, Decimal("205400"))
    print(result.total, result.keys_used)
"""

from __future__ import annotations

from .brackets import BracketLine, BracketResult, money, tax_by_brackets
from .figures import (
    BadFigureError,
    CalculatorError,
    Figure,
    Figures,
    MissingFigureError,
    PackError,
)
from .taxcalc import (
    RELATIONSHIPS,
    TaxResult,
    extra_401k_effect,
    federal_income_tax,
    federal_taxable_income,
    maryland_estate_tax,
    maryland_inheritance_tax,
    maryland_income_tax,
    maryland_personal_exemption,
    maryland_state_and_county_tax,
    maryland_taxable_income,
)

__all__ = [
    "BadFigureError",
    "BracketLine",
    "BracketResult",
    "CalculatorError",
    "Figure",
    "Figures",
    "MissingFigureError",
    "PackError",
    "RELATIONSHIPS",
    "TaxResult",
    "extra_401k_effect",
    "federal_income_tax",
    "federal_taxable_income",
    "maryland_estate_tax",
    "maryland_inheritance_tax",
    "maryland_income_tax",
    "maryland_personal_exemption",
    "maryland_state_and_county_tax",
    "maryland_taxable_income",
    "money",
    "tax_by_brackets",
]
