"""The tax calculations this room can do, all driven from pack figures.

Five jobs:

1. federal income tax by bracket
2. Maryland state income tax plus the county income tax
3. the effect of one more pre-tax 401(k) contribution
4. Maryland estate tax on a taxable estate
5. Maryland inheritance tax for a given relationship

Every figure comes from the pack by key.  A key that is not in the pack raises
``MissingFigureError`` naming the key; there are no defaults anywhere.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from .brackets import BracketResult, money, tax_by_brackets
from .figures import Figure, Figures, phaseout_steps

__all__ = [
    "FEDERAL_BRACKETS_MFJ",
    "FEDERAL_LIMITS_401K_CATCHUP_50",
    "FEDERAL_LIMITS_401K_ELECTIVE",
    "FEDERAL_STANDARD_DEDUCTION_MFJ",
    "MD_BRACKETS_MFJ",
    "MD_COUNTY_RATE_HOWARD",
    "MD_ESTATE_EXEMPTION",
    "MD_ESTATE_RETURN_DUE_MONTHS",
    "MD_ESTATE_TOP_RATE",
    "MD_INHERITANCE_EXEMPT_OTHER",
    "MD_INHERITANCE_EXEMPT_RELATIVES",
    "MD_INHERITANCE_RATE",
    "MD_PERSONAL_EXEMPTION",
    "MD_PERSONAL_EXEMPTION_PHASEOUT",
    "MD_STANDARD_DEDUCTION",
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
]

FEDERAL_BRACKETS_MFJ = "federal.brackets.mfj"
FEDERAL_STANDARD_DEDUCTION_MFJ = "federal.standard_deduction.mfj"
FEDERAL_LIMITS_401K_ELECTIVE = "federal.limits.401k_elective"
FEDERAL_LIMITS_401K_CATCHUP_50 = "federal.limits.401k_catchup_50"
MD_BRACKETS_MFJ = "md.brackets.mfj"
MD_STANDARD_DEDUCTION = "md.standard_deduction"
MD_STANDARD_DEDUCTION_SINGLE = "md.standard_deduction.single"
MD_PERSONAL_EXEMPTION = "md.personal_exemption"
MD_PERSONAL_EXEMPTION_PHASEOUT = "md.personal_exemption.phaseout"
MD_COUNTY_RATE_HOWARD = "md.county_rate.howard"
MD_ESTATE_EXEMPTION = "md.estate.exemption"
MD_ESTATE_TOP_RATE = "md.estate.top_rate"
MD_ESTATE_RETURN_DUE_MONTHS = "md.estate.return_due_months"
MD_INHERITANCE_RATE = "md.inheritance.rate"
MD_INHERITANCE_EXEMPT_RELATIVES = "md.inheritance.exempt_relatives"
MD_INHERITANCE_EXEMPT_OTHER = "md.inheritance.exempt_other"


#: Which pack entry in ``md.inheritance.exempt_relatives`` each relationship
#: code relies on.  ``None`` means the relationship is not an exempt one.  The
#: mapping is checked against the pack at run time, so a pack whose wording has
#: changed fails loudly instead of quietly giving the wrong answer.
RELATIONSHIPS: dict[str, str | None] = {
    "spouse": "spouse of the decedent",
    "child": "child of the decedent or a lineal descendant of a child of the decedent",
    "parent": "parent of the decedent",
    "grandparent": "grandparent of the decedent",
    "sibling": "brother or sister of the decedent",
    "spouse_of_child": (
        "spouse of a child of the decedent or a spouse of a lineal descendant "
        "of a child of the decedent"
    ),
    "surviving_spouse_of_deceased_child": (
        "surviving spouse of a deceased child of the decedent or of a deceased "
        "lineal descendant of a child of the decedent who was married to the "
        "child or lineal descendant of the child at the time of the child's or "
        "lineal descendant's death"
    ),
    "other": None,
}


@dataclass
class TaxResult:
    """What one calculation produced, and which figures it leaned on."""

    title: str
    lines: list[tuple[str, Any]]
    total: Decimal
    figures: list[Figure]
    details: dict[str, Any] = field(default_factory=dict)

    @property
    def keys_used(self) -> list[str]:
        """The pack keys behind this result, in the order they were read."""
        return [figure.key for figure in self.figures]


def _figure(figures: Figures, key: str) -> Figure:
    return figures.figure(key)


def _percent(value: Decimal) -> str:
    """Render a rate the way a return or a worksheet shows it."""
    return f"{(value * 100).quantize(Decimal('0.01'))}%"


def _bracket_lines(walk: BracketResult) -> list[tuple[str, Decimal]]:
    """One labelled line per bracket the income reaches."""
    lines: list[tuple[str, Decimal]] = []
    for line in walk.lines:
        if line.upper is None:
            span = f"above ${money(line.lower):,.2f}"
        else:
            span = (
                f"from ${money(line.lower):,.2f} to ${money(line.upper):,.2f}"
            )
        lines.append((f"{_percent(line.rate)} on income {span}", line.tax))
    return lines


def federal_taxable_income(
    figures: Figures, federal_agi: Decimal, filing_status: str = "mfj"
) -> Decimal:
    """Federal taxable income: AGI less the standard deduction."""
    key = (
        FEDERAL_STANDARD_DEDUCTION_MFJ
        if filing_status == "mfj"
        else "federal.standard_deduction.single"
    )
    deduction = figures.number(key)
    return max(federal_agi - deduction, Decimal("0"))


def federal_income_tax(
    figures: Figures, taxable_income: Decimal, filing_status: str = "mfj"
) -> TaxResult:
    """Federal income tax on ``taxable_income``, by bracket."""
    key = (
        FEDERAL_BRACKETS_MFJ
        if filing_status == "mfj"
        else "federal.brackets.single"
    )
    brackets = figures.brackets(key)
    walk = tax_by_brackets(brackets, taxable_income)
    lines = _bracket_lines(walk)
    lines.append(("Federal income tax", walk.tax))
    lines.append(("Marginal rate", _percent(walk.marginal_rate)))
    lines.append(("Effective rate", _percent(walk.effective_rate)))
    return TaxResult(
        title="Federal income tax"
        + ("" if filing_status == "mfj" else f" ({filing_status})"),
        lines=lines,
        total=walk.tax,
        figures=[_figure(figures, key)],
        details={
            "taxable_income": taxable_income,
            "marginal_rate": walk.marginal_rate,
            "effective_rate": walk.effective_rate,
            "bracket_walk": walk.as_dict(),
        },
    )


def maryland_personal_exemption(
    figures: Figures, federal_agi: Decimal, filing_status: str = "mfj"
) -> Decimal:
    """The Maryland personal exemption amount for one person at this income.

    Maryland phases each exemption down as federal adjusted gross income rises.
    The thresholds and the reduced amounts are read from the pack.
    """
    base = figures.number(MD_PERSONAL_EXEMPTION)
    family = "mfj" if filing_status == "mfj" else "single"
    steps = phaseout_steps(figures, MD_PERSONAL_EXEMPTION_PHASEOUT, family)
    amount = base
    for threshold, reduced in steps:
        if federal_agi > threshold:
            amount = reduced
    return amount


def maryland_taxable_income(
    figures: Figures,
    federal_agi: Decimal,
    exemptions: int = 2,
    filing_status: str = "mfj",
) -> tuple[Decimal, dict[str, Any]]:
    """Maryland taxable income: AGI less the standard deduction and exemptions.

    ``exemptions`` counts everyone the household claims, so a married couple
    with two children passes 4.  This uses federal AGI as the starting point
    and models Maryland's standard deduction and personal exemptions; it does
    not model every Maryland adjustment, which a CPA confirms.
    """
    deduction_key = (
        MD_STANDARD_DEDUCTION if filing_status == "mfj" else MD_STANDARD_DEDUCTION_SINGLE
    )
    standard_deduction = figures.number(deduction_key)
    per_person = maryland_personal_exemption(figures, federal_agi, filing_status)
    exemption_total = per_person * exemptions
    taxable = max(federal_agi - standard_deduction - exemption_total, Decimal("0"))
    details = {
        "federal_agi": federal_agi,
        "standard_deduction": standard_deduction,
        "exemptions": exemptions,
        "personal_exemption_each": per_person,
        "personal_exemption_total": exemption_total,
    }
    return taxable, details


def maryland_income_tax(
    figures: Figures,
    md_taxable_income: Decimal,
    county_key: str = MD_COUNTY_RATE_HOWARD,
) -> TaxResult:
    """Maryland state income tax plus the county income tax."""
    brackets = figures.brackets(MD_BRACKETS_MFJ)
    walk = tax_by_brackets(brackets, md_taxable_income)
    county_rate = figures.rate(county_key)
    county_tax = money(md_taxable_income * county_rate)
    total = money(walk.tax + county_tax)

    lines = _bracket_lines(walk)
    lines.append(("Maryland state income tax", walk.tax))
    lines.append((f"County income tax ({county_key})", county_tax))
    lines.append(("Maryland state and county income tax", total))
    lines.append(("Marginal state rate", _percent(walk.marginal_rate)))
    lines.append(("Marginal county rate", _percent(county_rate)))
    lines.append(
        ("Marginal state and county rate", _percent(walk.marginal_rate + county_rate))
    )
    return TaxResult(
        title="Maryland state and county income tax",
        lines=lines,
        total=total,
        figures=[
            _figure(figures, MD_BRACKETS_MFJ),
            _figure(figures, county_key),
        ],
        details={
            "md_taxable_income": md_taxable_income,
            "state_tax": walk.tax,
            "county_tax": county_tax,
            "county_rate": county_rate,
            "marginal_state_rate": walk.marginal_rate,
            "marginal_county_rate": county_rate,
            "bracket_walk": walk.as_dict(),
        },
    )


def maryland_state_and_county_tax(
    figures: Figures,
    federal_agi: Decimal,
    exemptions: int = 2,
    filing_status: str = "mfj",
    county_key: str = MD_COUNTY_RATE_HOWARD,
) -> TaxResult:
    """Maryland tax from federal AGI, deductions and exemptions included."""
    taxable, deduction_details = maryland_taxable_income(
        figures, federal_agi, exemptions, filing_status
    )
    result = maryland_income_tax(figures, taxable, county_key)
    deduction_key = (
        MD_STANDARD_DEDUCTION if filing_status == "mfj" else MD_STANDARD_DEDUCTION_SINGLE
    )
    result.lines = [
        ("Federal adjusted gross income", federal_agi),
        ("Maryland standard deduction", deduction_details["standard_deduction"]),
        (
            f"Maryland personal exemptions ({deduction_details['exemptions']} at "
            f"${money(deduction_details['personal_exemption_each']):,.2f})",
            deduction_details["personal_exemption_total"],
        ),
        ("Maryland taxable income", taxable),
    ] + result.lines
    result.figures = [
        _figure(figures, deduction_key),
        _figure(figures, MD_PERSONAL_EXEMPTION),
        _figure(figures, MD_PERSONAL_EXEMPTION_PHASEOUT),
    ] + result.figures
    result.details = {**result.details, **deduction_details}
    return result


def extra_401k_effect(
    figures: Figures,
    federal_agi: Decimal,
    extra: Decimal,
    exemptions: int = 2,
    filing_status: str = "mfj",
    county_key: str = MD_COUNTY_RATE_HOWARD,
    catch_up: bool = False,
) -> TaxResult:
    """What one more pre-tax 401(k) contribution does to this year's tax.

    The limit is per participant, so call this once for each spouse with that
    spouse's own contribution room.  ``catch_up`` adds the age-50 catch-up
    amount from the pack to the limit.
    """
    if extra <= 0:
        raise ValueError("the extra contribution must be positive")

    limit = figures.number(FEDERAL_LIMITS_401K_ELECTIVE)
    limit_keys = [FEDERAL_LIMITS_401K_ELECTIVE]
    if catch_up:
        limit += figures.number(FEDERAL_LIMITS_401K_CATCHUP_50)
        limit_keys.append(FEDERAL_LIMITS_401K_CATCHUP_50)
    if extra > limit:
        raise ValueError(
            f"an extra contribution of {money(extra):,.2f} is more than the "
            f"{money(limit):,.2f} limit in {FEDERAL_LIMITS_401K_ELECTIVE}"
        )

    before_federal = federal_income_tax(
        figures, federal_taxable_income(figures, federal_agi, filing_status), filing_status
    )
    after_federal = federal_income_tax(
        figures,
        federal_taxable_income(figures, federal_agi - extra, filing_status),
        filing_status,
    )
    before_maryland = maryland_state_and_county_tax(
        figures, federal_agi, exemptions, filing_status, county_key
    )
    after_maryland = maryland_state_and_county_tax(
        figures, federal_agi - extra, exemptions, filing_status, county_key
    )

    federal_saving = money(before_federal.total - after_federal.total)
    maryland_saving = money(before_maryland.total - after_maryland.total)
    total_saving = money(federal_saving + maryland_saving)
    net = money(total_saving - extra)

    lines = [
        ("Extra pre-tax contribution", money(extra)),
        ("Federal income tax before", before_federal.total),
        ("Federal income tax after", after_federal.total),
        ("Federal tax saved", federal_saving),
        ("Maryland state and county tax before", before_maryland.total),
        ("Maryland state and county tax after", after_maryland.total),
        ("Maryland tax saved", maryland_saving),
        ("Total tax saved", total_saving),
        ("Net effect (saving less the contribution)", net),
    ]
    figures_used = [
        _figure(figures, key)
        for key in [
            *limit_keys,
            FEDERAL_STANDARD_DEDUCTION_MFJ,
            FEDERAL_BRACKETS_MFJ,
            MD_STANDARD_DEDUCTION,
            MD_PERSONAL_EXEMPTION,
            MD_PERSONAL_EXEMPTION_PHASEOUT,
            MD_BRACKETS_MFJ,
            county_key,
        ]
        if key in figures
    ]
    return TaxResult(
        title="Effect of one more pre-tax 401(k) contribution",
        lines=lines,
        total=net,
        figures=figures_used,
        details={
            "extra_contribution": money(extra),
            "limit": money(limit),
            "federal_agi_before": federal_agi,
            "federal_agi_after": federal_agi - extra,
            "federal_tax_before": before_federal.total,
            "federal_tax_after": after_federal.total,
            "federal_saving": federal_saving,
            "maryland_tax_before": before_maryland.total,
            "maryland_tax_after": after_maryland.total,
            "maryland_saving": maryland_saving,
            "total_saving": total_saving,
            "net_effect": net,
            "county_key": county_key,
        },
    )


def maryland_estate_tax(figures: Figures, taxable_estate: Decimal) -> TaxResult:
    """Maryland estate tax on a taxable estate."""
    exemption = figures.number(MD_ESTATE_EXEMPTION)
    rate = figures.rate(MD_ESTATE_TOP_RATE)
    excess = max(taxable_estate - exemption, Decimal("0"))
    tax = money(excess * rate)
    due_months = figures.number(MD_ESTATE_RETURN_DUE_MONTHS)

    lines = [
        ("Taxable estate", money(taxable_estate)),
        ("Maryland estate tax exclusion", money(exemption)),
        ("Estate above the exclusion", money(excess)),
        (f"Maryland estate tax at {_percent(rate)}", tax),
        ("Return due (months after death)", f"{due_months:.0f}"),
    ]
    return TaxResult(
        title="Maryland estate tax",
        lines=lines,
        total=tax,
        figures=[
            _figure(figures, MD_ESTATE_EXEMPTION),
            _figure(figures, MD_ESTATE_TOP_RATE),
            _figure(figures, MD_ESTATE_RETURN_DUE_MONTHS),
        ],
        details={
            "taxable_estate": money(taxable_estate),
            "exemption": money(exemption),
            "top_rate": rate,
            "estate_tax": tax,
            "return_due_months": due_months,
        },
    )


def maryland_inheritance_tax(
    figures: Figures, clear_value: Decimal, relationship: str
) -> TaxResult:
    """Maryland inheritance tax on property passing to ``relationship``.

    ``relationship`` is one of the codes in ``RELATIONSHIPS``.  A relationship
    the pack lists as exempt is not taxed; anything else is taxed at the rate
    in the pack.
    """
    if relationship not in RELATIONSHIPS:
        raise ValueError(
            f"unknown relationship {relationship!r}; use one of: "
            + ", ".join(sorted(RELATIONSHIPS))
        )
    rate = figures.rate(MD_INHERITANCE_RATE)
    exempt_entries = figures.strings(MD_INHERITANCE_EXEMPT_RELATIVES)
    pack_entry = RELATIONSHIPS[relationship]
    exempt = pack_entry is not None
    if exempt and pack_entry not in exempt_entries:
        raise ValueError(
            f"figure {MD_INHERITANCE_EXEMPT_RELATIVES!r} does not contain the entry "
            f"this build expects for {relationship!r}: {pack_entry!r}"
        )
    tax = Decimal("0.00") if exempt else money(clear_value * rate)

    lines = [
        ("Clear value passing to the heir", money(clear_value)),
        ("Relationship", relationship),
        ("Exempt under the pack's exempt-relative list", "yes" if exempt else "no"),
        ("Maryland inheritance tax", tax),
    ]
    result = TaxResult(
        title="Maryland inheritance tax",
        lines=lines,
        total=tax,
        figures=[
            _figure(figures, MD_INHERITANCE_RATE),
            _figure(figures, MD_INHERITANCE_EXEMPT_RELATIVES),
        ],
        details={
            "clear_value": money(clear_value),
            "relationship": relationship,
            "exempt": exempt,
            "exemption_basis": pack_entry,
            "rate": rate,
            "inheritance_tax": tax,
        },
    )
    return result


def maryland_inheritance_exempt_relationships(figures: Figures) -> list[str]:
    """The exempt relationships and other exemptions the pack lists."""
    relatives = figures.strings(MD_INHERITANCE_EXEMPT_RELATIVES)
    other = figures.strings(MD_INHERITANCE_EXEMPT_OTHER) if MD_INHERITANCE_EXEMPT_OTHER in figures else []
    return [*relatives, *other]
