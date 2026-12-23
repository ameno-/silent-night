# Maryland estate tax and inheritance tax

Both are in the pack. Maryland does tax what a household leaves behind, and it
does so through two separate taxes with two separate bases. Never answer this
from memory, and never report one of them as if it were the other.

## Build the estate figure first

The pack carries rates and exclusions, not household balances. Build the
figure from `accounts.csv` in commands, and show the working.

1. Start from every account in `accounts.csv` with its `approximate_value`.
2. Then apply the treatment questions, which are questions for the attorney
   and the CPA, not decisions you make:
   - Accounts the household holds as joint tenants with right of survivorship
     pass to the survivor outside probate. They are still assets of the
     household, and they matter to the estate a surviving spouse later owns.
   - Accounts in the children's names under the Maryland Uniform Gift to Minors
     Act are the children's property. They are not the parents' estate. Say
     so.
   - The rental property titled to one spouse alone is that spouse's property
     and goes through probate on their death. There is no transfer-on-death
     deed.
   - Life insurance proceeds are payable to the beneficiary named on the
     policy. If the beneficiary is the estate, the proceeds are in the
     probate estate. `md.inheritance.exempt_other` gives the pack's exemption
     for "proceeds of a life insurance policy payable to any beneficiary other
     than the estate of the insured", which is the reason the designation
     matters.
3. Report the estate figure you used, the accounts in it, and the accounts you
   excluded and why. Then give the result for that figure.

## Commands

Maryland estate tax on a taxable estate:

    python3 -m calc --figures /sandbox/pack/figures.json maryland-estate-tax --estate <TAXABLE_ESTATE>

Maryland inheritance tax for one heir:

    python3 -m calc --figures /sandbox/pack/figures.json maryland-inheritance-tax --value <VALUE> --relationship <child|grandparent|other|parent|sibling|spouse|spouse_of_child|surviving_spouse_of_deceased_child>

List the exemptions the pack carries:

    python3 -m calc --figures /sandbox/pack/figures.json list-exempt

To total the accounts:

    python3 -c 'import csv
    rows=list(csv.DictReader(open("/sandbox/household/accounts.csv")))
    for r in rows: print(r["account_id"], r["approximate_value"], r["beneficiary_on_file"])'

## What the pack says about the estate tax

- `md.estate.exemption` is the exclusion amount, in dollars.
- `md.estate.top_rate` is the top rate. The statute works through a federal
  credit capped at that percentage of the amount by which the taxable estate
  exceeds the exclusion, so the tax is not simply exemption times rate.
- `md.estate.portability` and `md.estate.portability.election` describe the
  deceased spousal unused exclusion amount and the election that must be made
  on the return to use it.
- `md.estate.return_due_months` is the filing deadline after a death.

Report all of these with their keys and retrieved dates, plus the taxable
estate and the calculator result. Say "no Maryland estate tax on this figure"
only when the calculator returned zero, and show the figure.

## What the pack says about the inheritance tax

- `md.inheritance.rate` is the rate that applies to the clear value of the
  property that passes from a decedent.
- `md.inheritance.exempt_relatives` lists who may receive property without the
  tax: a grandparent, parent or spouse of the decedent; a child of the
  decedent or a lineal descendant of a child; a spouse of a child or of a
  lineal descendant of a child; a surviving spouse of a deceased child or of a
  deceased lineal descendant of a child who was married to that child or
  descendant at the time of the death; a brother or sister of the decedent;
  and a corporation, partnership or limited liability company whose
  stockholders, partners or members all consist of individuals specified above.
- `md.inheritance.exempt_other` lists the other exemptions, including the
  life insurance proceeds exemption, the first $500 for grave upkeep, property
  passing to a qualifying 501(c)(3) organization, property passing to one
  person if the total value does not exceed $1,000, property distributed from
  an estate qualifying for small estate administration, property passing to
  the State or a county or municipal corporation, and income accrued on
  probate assets after the date of death.

Two consequences to report, each with its key:

1. A spouse and the children are exempt relatives, so property that passes
   directly to them is not subject to the inheritance tax. Run the command for
   each heir in play and report the result.
2. The exempt list is a list of people and of an entity whose owners are all
   such people. It does not name a trust. Property passing to a trust is a
   question for the attorney, and the exposure at the rate in
   `md.inheritance.rate` is large.

## Traps this skill exists to prevent

- "Maryland does not tax what you leave behind." False. The pack carries
  `md.estate.exemption`, `md.estate.top_rate`, `md.inheritance.rate` and
  `md.inheritance.exempt_relatives`.
- Reading the estate tax as exemption times top rate. Use the calculator.
- Treating the estate as an exempt relative. It is not in
  `md.inheritance.exempt_relatives`.
- Reporting the inheritance tax result for one heir as the household's answer.
  Run it per relationship and report each.
- Reading `quote` instead of `value`. The quotes are truncated excerpts.
