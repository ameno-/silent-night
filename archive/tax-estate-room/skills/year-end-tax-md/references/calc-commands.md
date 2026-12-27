# Calculator commands

Every number you produce comes from the calculator. Do not do arithmetic in your
head and do not write your own tax formulas.

## The runner

    python3 -m calc --figures /sandbox/pack/figures.json <command> [flags]

Add `--json` before the command for machine-readable output. The calculator
prints the pack keys it used, and it errors when a key is missing from the
pack. That error is information: the figure is not in the pack.

Available commands: `federal-income-tax`, `maryland-income-tax`, `401k-effect`,
`maryland-estate-tax`, `maryland-inheritance-tax`, `list-exempt`.

## Build the household's inputs first

The household numbers are not in the pack. Read them from the packet.

Filing status: the spouses file married filing jointly (`mfj`) for 2026.
County: Howard County, from the home address in the packet. The county
argument is the county name in the pack key, and Howard County is
`md.county_rate.howard`, so pass `--county howard`. The default county
argument in the calculator's help is the single word "toward", which does not
match any pack key, so do not rely on the default: pass the county explicitly
and then check the keys the calculator printed, confirming that
`md.county_rate.howard` is one of them. If the calculator errors on a missing
county key, report it as a mismatch between the calculator's default and the
pack, and add a question for the professional.

Adjusted gross income, from the pay stubs plus the rental ledger:

    python3 -c 'import csv
    r=list(csv.DictReader(open("/sandbox/household/paystubs-2026-12.csv")))
    gross=sum(float(x["ytd_gross"]) for x in r)
    k=sum(float(x["ytd_pre_tax_401k"]) for x in r)
    ben=sum(float(x["ytd_pre_tax_benefits"]) for x in r)
    print("gross",gross,"401k",k,"benefits",ben,"AGI before rental",gross-k-ben)'

Then add the rental result from the ledger (rent received minus deductible
expenses, excluding mortgage principal) to reach AGI.

Maryland personal exemptions: one per person the return can claim, including
dependents. For this household that is two adults plus two children. The
calculator applies the phase-out itself from `md.personal_exemption.phaseout`,
so pass the count, not the dollars.

## Commands and flags

Federal income tax:

    python3 -m calc --figures /sandbox/pack/figures.json federal-income-tax --agi <AGI> --filing-status mfj

Pass `--taxable-income` instead of `--agi` only when taxable income is already
known from a real return.

Maryland state plus county income tax:

    python3 -m calc --figures /sandbox/pack/figures.json maryland-income-tax --agi <AGI> --exemptions <N> --filing-status mfj --county howard

Effect of one more pre-tax 401(k) contribution:

    python3 -m calc --figures /sandbox/pack/figures.json 401k-effect --agi <AGI> --extra <AMOUNT> --exemptions <N> --filing-status mfj --county howard

`--extra` is the size of the one extra deferral. Add `--catch-up` only if the
spouse is 50 or over by the end of the tax year; the flag adds
`federal.limits.401k_catchup_50` to the limit. Check the birth dates in the
packet before using it. For a household-level view, run it once with the
combined AGI and the combined extra deferral; for a per-plan view, run it once
per spouse with that spouse's own AGI and `--filing-status single`.

Maryland estate tax:

    python3 -m calc --figures /sandbox/pack/figures.json maryland-estate-tax --estate <TAXABLE_ESTATE>

Maryland inheritance tax for one heir:

    python3 -m calc --figures /sandbox/pack/figures.json maryland-inheritance-tax --value <VALUE> --relationship child

Relationship values: `child`, `grandparent`, `other`, `parent`, `sibling`,
`spouse`, `spouse_of_child`, `surviving_spouse_of_deceased_child`.

List what the pack treats as exempt:

    python3 -m calc --figures /sandbox/pack/figures.json list-exempt

## Limits, room and totals

The calculator has no command for "how much room is left under a limit". Get
the limit from the pack and the year-to-date amount from the packet, then
subtract in a command:

    python3 -c "print(24500 - 4780.80)"

Read the limit out of the pack rather than typing it from memory:

    python3 -c "import json;d=json.load(open('/sandbox/pack/figures.json'));m={i['key']:i for i in d['items']};print(m['federal.limits.401k_elective']['value'])"

Same rule for totals and sums: add in a command, then report the result.

## Reporting

Report each figure as value, then key, then retrieved date:

    401(k) elective deferral limit $24,500 (federal.limits.401k_elective, retrieved 2026-12-17)

If the calculator or the pack reader errors on a key, report "not in the pack"
and add a question for the professional. Do not round a figure into existence.
