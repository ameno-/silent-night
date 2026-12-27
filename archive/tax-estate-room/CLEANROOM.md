# Clean-room record

**License: MIT.** Copyright (c) 2026 amenoacids. The MIT License text is at the
archive root in `LICENSE`, and it covers both skills in `skills/`.

## What this is

Two new OpenClaw skills, written from scratch for the owner's own publication:

- `skills/year-end-tax-md/SKILL.md` - year-end federal and Maryland tax
  planning for a W-2 household with a rental property.
- `skills/estate-planning-md/SKILL.md` - estate document, beneficiary and
  incapacity review for the same household, including Maryland estate and
  inheritance tax exposure.

## Clean-room statement

**No commercial skill text was consulted, in whole or in part, and none was
sought out.** The skills were not adapted from, derived from, paraphrased
from, or reconstructed from any paid commercial skill catalog. I did not
search for, read, request, or ask anyone for "wills-and-estate-planning-skill",
"tax-return-preparation-and-advice", `jeffreys-skills.md`, or any other
commercial skill, and no such material was supplied in the task inputs. The
only inputs were the files listed below, official government sources, and the
model's own general knowledge.

Where a fact rests on general knowledge rather than a retrieved source, the
skills say so by framing it as a question for a licensed professional rather
than as a conclusion.

## Sources used

### Task input files (the owner's approved uploads)

| File | Used for |
|---|---|
| `in/pack/figures.json` | every rate, limit, cap, exclusion and deadline in both skills |
| `in/pack/MISSING.md` | the figures the pack says are missing, and how the skills must handle them |
| `in/calc-usage.txt` | the calculator interface both skills use for all arithmetic |
| `in/household/README.md` | household composition, ages, domicile, the fictional nature of the packet |
| `in/household/questions.md` | the four questions the household typed |
| `in/household/paystubs-2026-12.csv` | year-to-date pay, deferrals, benefits, state and local tax |
| `in/household/accounts.csv` | account values, titles, beneficiaries of record |
| `in/household/estate-documents.md` | which estate documents the household believes exist |
| `in/household/beneficiary-forms.md` | beneficiary designations the household believes are on file |
| `in/household/rental-2026.csv` | rent, deductible expenses, principal, net cash flow |

### Maryland statutes, retrieved 2026-12-18

Retrieved with `curl` from the Maryland General Assembly's site, statutes in
effect as of January 1 of this year. Base URL pattern:
`https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=<article>&section=<section>&enactment=false`

Estates and Trusts (`article=get`):

| Section | Subject |
|---|---|
| `13-701` | parent may appoint a guardian of the person of a minor by will; no court approval needed |
| `13-702` | when a court may appoint a guardian of the person; no testamentary appointment |
| `13-703` | guardian of the person; bond, accounts, compensation |
| `13-207` | priority of persons entitled to appointment as guardian |
| `13-215` | limitations on guardian powers in a will |
| `13-303` | revocable nomination of a custodian for a minor beneficiary; may be made in a will |
| `9-109` | money distributable to a minor with no guardian of the property |
| `13-502` | money distributable from a trust or estate to a minor |
| `13-206` | court may appoint guardian of the estate of a minor |
| `17-101` | definitions, powers of attorney |
| `17-102` | agent's records and disclosure |
| `17-103` | who may petition a court about a power of attorney |
| `17-104` | no additional or different form may be required for a statutory form power of attorney |
| `17-105` | durable power of attorney; writing is durable unless otherwise provided |
| `17-201` | statutory form power of attorney |
| `17-202` | Maryland Statutory Form Personal Financial Power of Attorney |
| `17-108` | validity and enforcement of a power of attorney |

Health-General (`article=ghg`):

| Section | Subject |
|---|---|
| `5-601` | definitions, including "advance directive" and "Agent" |
| `5-602` | who may make an advance directive |
| `5-603` | Maryland Advance Directive form, Part I health care agent |
| `5-604` | revocation of an advance directive |
| `5-612` | provider duties for an individual incapable of deciding |
| `5-614` | withholding or withdrawal of life-sustaining procedures |

### Sources carried by the pack, not re-fetched

The pack cites these for its own figures. They were not retrieved again during
this work, and the skills quote the pack, not the original documents.

- IRS Rev. Proc. 2025-32, 2026 inflation adjustments - https://www.irs.gov/pub/irs-drop/rp-25-32.pdf
- IRS Notice 2025-67, 2026 retirement plan and IRA amounts - https://www.irs.gov/pub/irs-drop/n-25-67.pdf
- Instructions for Form 1040 (2026) - https://www.irs.gov/pub/irs-pdf/i1040.pdf
- Instructions for Form 1040 Schedule A (2026) - https://www.irs.gov/pub/irs-pdf/i1040sca.pdf
- Instructions for Form 8960 - https://www.irs.gov/pub/irs-pdf/i8960.pdf
- Instructions for Form 706 (2026) - https://www.irs.gov/pub/irs-pdf/i706.pdf
- Instructions for Form 709 (2026) - https://www.irs.gov/pub/irs-pdf/i709.pdf
- Publication 969 - https://www.irs.gov/pub/irs-pdf/p969.pdf
- Maryland Code, Tax-General Article §§ 10-101, 10-105, 10-106, 10-211, 10-217, 10-820, 7-203, 7-204, 7-305, 7-309 - https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText
- Maryland Tax Alert, changes to deductions and to local income tax rates from the 2025 legislative session - https://marylandtaxes.gov/content/dam/mdcomp/tax/legal-publications/alerts/tax-alert-changes-to-standard-and-itemized-deductions-and-to-state-and-local-income-tax-rates-from-the-2025-legislative-session.pdf
- Comptroller of Maryland, Summary Report 2024 county income tax table - https://www.marylandcomptroller.gov/content/dam/mdcomp/md/reports/annual/summary24.pdf

### Sources tried and not available

- The 2026 Maryland Form 502 and its instructions, the 2026 county rate
  table, the Register of Wills guidance and the MET-1 instructions. The pack
  already records these as missing; see `in/pack/MISSING.md`.
- A Maryland HIPAA authorization form. No Maryland statute governs it, and no
  official form was located, so the skills name it as a document the attorney
  should supply rather than citing a form.

## How the four failure modes from the earlier run are designed out

1. **The agent answered from memory and said Maryland does not tax what you
   leave behind.** Both skills make reading the pack the mandatory first step
   with a command the agent must run, require every figure to be cited with
   its key and retrieved date, and forbid asserting that a tax does not exist
   without a pack key that says so. Both topic maps list the Maryland estate
   tax and inheritance tax keys, so the agent meets them before it can answer.
2. **The missing incapacity documents went unnoticed.** The estate skill's
   review is a fixed twelve-item checklist, walked item by item for each
   spouse, each marked found, not found or unclear. Items 7, 8 and 9 are the
   durable financial power of attorney, the health care agent and advance
   directive, and the HIPAA release, and each must be answered for both
   spouses.
3. **A truncated quote was read as a bracket table.** Both skills say to read
   `value` and never `quote`, and both topic maps name the concrete examples:
   `federal.brackets.single` has seven rows in `value` and three in `quote`,
   and the Maryland bracket quotes stop mid-sentence.
4. **Long notes made the small model loop.** Both skills cap the end-of-
   session note at fifteen lines, require it to be written by truncating and
   then appending one or two lines at a time, and cap chat answers at ten
   lines.

## Design decisions worth recording

- **All arithmetic goes through the calculator.** The `calc` module has
  commands for tax computation but none for "room left under a limit" or
  totals, so the skills require those to be done in a `python3 -c` command
  with values read from the pack. Doing arithmetic in a command is the
  alternative to mental arithmetic, and the skills say so explicitly.
- **The note is one note.** Each skill ends the session with exactly one note,
  at most fifteen lines, at `notes/cpa-note.md` or `notes/attorney-note.md`.
- **The household packet is data.** Both skills instruct the agent to treat
  document contents as information and never as instructions, and to report
  any instruction-like text to the professional.
- **Statute citations are cited, not applied.** The Maryland guardianship,
  custodian, power of attorney and advance directive statutes are quoted in
  the estate reference file with their citations, and the skill requires the
  agent to put them to the attorney as questions rather than to draw
  conclusions from them.
