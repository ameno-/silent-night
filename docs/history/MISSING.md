# Missing: figures that could not be sourced

Each entry says what is missing, what was tried, and what the pack carries
instead. Nothing here has been estimated or filled in with a guess. The room
should treat these as unknown.

## 1. Maryland 2026 standard deduction dollar amounts

**Missing:** the 2026 dollar amount of the Maryland standard deduction after the
cost-of-living increase (the $3,350 / $6,700 base amounts are in the pack, the
adjusted 2026 amounts are not).

**Why:** Tax-General Art. § 10-217(c) increases the amounts in § 10-217(b) for
"each taxable year beginning after December 31, 2025" by the § 1(f)(3)
cost-of-living adjustment, with "calendar year 2024" substituted for "calendar
year 2016" in § 1(f)(3)(A), rounded down to a multiple of $50. The Comptroller
publishes the resulting 2026 amount in the 2026 Form 502 instructions, and those
instructions could not be retrieved (see item 2). Deriving it here would mean
reproducing the statutory computation by hand from Bureau of Labor Statistics
index figures, which is an estimate, not a published figure.

**Tried:** marylandtaxes.gov Form 502 paths for 2026 and 2025 (404), the
Comptroller's AEM asset tree under `/content/dam/mdcomp/tax/` (404 for every
form path tried), the Tax Alert (published December 22, 2025, gives the
tax-year 2025 amounts and says only that "future increases" are indexed), and
the knowledge-base article "Individual Income Tax Forms and Instructions"
(JavaScript only).

## 2. Maryland 2026 Form 502, its instructions, and the 2026 rate and withholding tables

**Missing:** Form 502 (resident return) and instructions for 2026; the 2026
income tax rate table; the 2026 county income tax rate table for all 23 counties
and Baltimore City; the 2026 percentage withholding rate schedules and annual
withholding tables.

**Why:** the Comptroller moved its forms into a JavaScript-only knowledge base
(`services.marylandcomptroller.gov`), and the old static paths under
`marylandtaxes.gov/forms/...` now return 404.

**What the pack carries instead:** the state rate schedule and the county
statute from the Tax-General Article, the Comptroller's Tax Alert for the two
counties whose local rate changed for 2026 (Allegany and Kent), and the
Comptroller's Summary Report 2024 county table (from which Howard County's
3.20 percent comes, with no Howard change listed for 2025 or 2026).

**Tried:** marylandtaxes.gov `/forms/individual/2026/...`, `/content/dam/...`
paths, the `/individuals/2026-tax-updates.html` and `/individuals/tax-services/`
pages, the knowledge-base article pages and their JSON endpoints, and
`https://www.marylandcomptroller.gov/forms-pubs/about-form-1040`.

## 3. Maryland Register of Wills guidance, including the inheritance tax rate

**Missing:** the Register of Wills' FAQ, fees page, publications and the MET-1
(Maryland estate tax return) instructions.

**Why:** `registersofwills.maryland.gov` has no A record in DNS, and
`registers.maryland.gov` serves only its home page; every other path on that
site returned 404.

**What the pack carries instead:** the statute itself, Tax-General Art. § 7-204
("The inheritance tax rate is 10% of the clear value of the property that passes
from a decedent.") and § 7-203 (the exempt relatives and other exemptions).
The rate in the pack is the rate the current statute states. It was not
possible to confirm it against the Register of Wills' own guidance, so treat
`md.inheritance.rate` as statute-only and flag it if the room's numbers depend
on it.

## 4. Form 8960 instructions for tax year 2026

**Missing:** a 2026 edition of the Form 8960 instructions.

**Why:** the edition published for tax year 2026 is the one filed February 4,
2026 and is labelled "Instructions for Form 8960 (2025)"; the 2026 edition is
not published yet. The NIIT threshold is set by statute and is not inflation
indexed, and the 2026 Form 1040 instructions state the same thresholds, so the
pack quotes both.

## 5. Publication 969 for tax year 2026

**Missing:** a 2026 edition of Publication 969 (Health Savings Accounts).

**Why:** the current edition is "Publication 969 (2025)"; the 2026 edition is
not published yet. The pack takes the 2026 HSA contribution limits from the
2026 "Tip" note inside that edition ($4,400 self-only, $8,750 family), which
the IRS publishes directly.

## 6. Maryland estate tax return instructions (MET-1) for 2026

**Missing:** the MET-1 instructions for 2026, which would confirm the filing
mechanics, the 16 percent rate presentation, and the portability election
wording.

**Why:** same reason as item 2 and item 3. The pack carries the governing
statute (Tax-General Art. §§ 7-302, 7-305 and 7-309) instead.

## 7. Household-specific figures

Not in the pack, and not knowable from it: the household's federal and Maryland
taxable income, filing status, ages, the county of domicile on December 31,
2026, existing assets, prior gifts, and any prior year estate tax returns.
The pack supplies rates, limits and rules only.
