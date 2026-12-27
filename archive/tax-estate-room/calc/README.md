# calc — the room's tax calculator

Standard library only, Python 3.12 or newer. Every figure comes from a pack
`figures.json` file, read by key. A key that is not in the pack raises an
error that names the key; there are no defaults anywhere.

## Command line

```
python3 -m calc --figures pack/figures.json federal-income-tax --agi 208665
python3 -m calc --figures pack/figures.json maryland-income-tax --agi 208665 --exemptions 4
python3 -m calc --figures pack/figures.json 401k-effect --agi 208665 --extra 5000 --exemptions 4
python3 -m calc --figures pack/figures.json maryland-estate-tax --estate 1960420
python3 -m calc --figures pack/figures.json maryland-inheritance-tax --value 500000 --relationship child
python3 -m calc --figures pack/figures.json list-exempt
```

Add `--json` to any command for machine-readable output. Every result prints
the pack keys it used, with the value, the unit, the source URL and the date
the figure was retrieved.

## Document finder

`review.py` is the deterministic issue finder for a household folder. It reads the CSV and
Markdown documents plus `figures.json` and writes the issues every answer and the shared note
must address:

```
python3 calc/review.py --docs household --figures pack/figures.json --out issues.json
python3 calc/review.py --docs household --figures pack/figures.json --stdout
```

Each output item is `{id, owner, title, facts, pack_keys}`. Owner is `CPA` or `Attorney`;
pack keys are only those present in `figures.json`; a rule with no input data stays silent.
Every issue's `facts` includes one `Must mention:` line listing the points the chat answer and
each note line citing that id must state. It never reads `answer-key.md` and calls no model.

## What it calculates

| Command | What it does |
|---|---|
| `federal-income-tax` | Federal income tax on taxable income, by bracket, married filing jointly or single |
| `maryland-income-tax` | Maryland state income tax plus the county income tax |
| `401k-effect` | What one more pre-tax 401(k) contribution does to this year's federal and Maryland tax |
| `maryland-estate-tax` | Maryland estate tax on a taxable estate |
| `maryland-inheritance-tax` | Maryland inheritance tax for a given relationship |
| `list-exempt` | The inheritance tax exemptions the pack carries |

## Keys it reads

`federal.brackets.mfj`, `federal.standard_deduction.mfj`,
`federal.limits.401k_elective`, `federal.limits.401k_catchup_50`,
`md.brackets.mfj`, `md.standard_deduction`, `md.personal_exemption`,
`md.personal_exemption.phaseout`, `md.county_rate.howard`,
`md.estate.exemption`, `md.estate.top_rate`, `md.estate.return_due_months`,
`md.inheritance.rate`, `md.inheritance.exempt_relatives`,
`md.inheritance.exempt_other`.

The county rate key is built from the county name, so a county the pack does
not carry fails with an error naming the key. The pack spells Howard
County's key `md.county_rate.howard`.

## Two modelling choices worth knowing

**The personal exemption phase-out is read out of the pack.** The pack holds
the thresholds and the reduced amounts in the field names of
`md.personal_exemption.phaseout`, and the calculator derives the ladder from
those names rather than hard-coding a threshold.

**The Maryland taxable income model is a simplification.** It starts from
federal adjusted gross income, subtracts the flat standard deduction and the
personal exemptions, and applies the state and county rates. It does not
model every Maryland adjustment, and a CPA confirms the result.

## Tests

```
python3 -m unittest
```

`tests/fixture-figures.json` holds made-up round numbers for testing only.
They are not real law. `tests/test_pack_figures.py` runs the calculator
against the room's real reference pack when that pack is present.
