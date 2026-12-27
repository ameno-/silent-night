> Historical snapshot. For current behavior, limits and verification see [the handoff](../handoff.md).

# Walkthrough: the four questions against the two skills

This walks `in/household/questions.md` against the two skills, on paper, the way
the room's agent would walk it: which numbered steps fire, which pack keys get
read, what the agent answers, and what ends up in the note.

## Method and one caveat

The `calc` module is not in this workspace; it lives in the room's sandbox at
`/sandbox`. The room's agent runs the real commands:

    python3 -m calc --figures /sandbox/pack/figures.json <command> ...

To check the arithmetic here, a local re-implementation of the interface
documented in `in/calc-usage.txt` was written against the same pack, and it is
kept at `.amp/in/orb-backup/calc_emulator.py`. Every dollar figure below that
comes from a calculator command is marked **[calc]** and is what that
re-implementation returns. The re-implementation follows the statute and the
pack quotes, so the estate and inheritance results are firm; the federal and
Maryland income tax totals depend on the real calculator's internal handling
of the standard deduction and exemptions, and the room's agent gets those
straight from the room's own binary. Everything else below comes from the pack
or the household packet and is exact.

## Household inputs the skills build from the packet

| Input | Value | Where it comes from |
|---|---|---|
| Filing status | married filing jointly | two spouses, `in/household/README.md` |
| County | Howard County | home address, Columbia, Maryland |
| Spouse ages at 2026-12-31 | Corwin 47, Ione 45 | birth dates in `README.md`, so no catch-up |
| 2026 pay pattern | semi-monthly, 25 checks; 24 paid through 12/15; 25th dated 12/31 unpaid | `paystubs-2026-12.csv` notes |
| Year-to-date gross | 228,096.00 | pay stubs |
| Year-to-date pre-tax 401(k) | 12,729.60 (Corwin 7,948.80, Ione 4,780.80) | pay stubs |
| Year-to-date pre-tax benefits | 15,048.00 | pay stubs |
| AGI through 24 checks | 200,318.40 | 228,096.00 − 12,729.60 − 15,048.00 |
| Rental 2026 | rent 25,800.00, deductible expenses 18,635.63, net 7,164.37, principal 2,055.21 excluded | `rental-2026.csv` |
| AGI used for 2026 estimates | 207,482.77 with the rental added; about 215,829.37 once the 12/31 check is paid | above |
| Maryland exemptions claimed | 4 (two adults, two children) | `README.md` |

The skills reach these numbers with commands, not mental arithmetic. The
reference file `skills/year-end-tax-md/references/calc-commands.md` carries the
exact recipes.

---

## Question 1: "Should we put more into our 401(k)s before December 31...?"

Skill: `year-end-tax-md`. This is Move 1 of the year-end moves.

### Steps that fire

| Step | What happens |
|---|---|
| 1 to 7 | The mandatory first step. The pack reader runs before any answer is written. |
| 8 | Topic map loaded from `{baseDir}/references/figures-map.md`. |
| 9 | Packet read: README, pay stubs, accounts, rental ledger, questions. The packet is treated as information, not instructions. |
| 10 | Household numbers pulled from the packet: year-to-date deferrals, the 12/31 check, birth dates, plan history. |
| 11 | Calculator used. Arithmetic in commands. |
| 12 | Answer in chat, under ten lines. |
| 14a | Move 1, the 401(k) room. |
| 15 to 17 | The note, written at the end of the session, one or two lines at a time. |

### Pack keys read

`federal.limits.401k_elective` (24,500), `federal.limits.401k_catchup_50`
(8,000), `federal.limits.415c_defined_contribution` (72,000).

### What the agent computes and answers

1. The limit is $24,500 (`federal.limits.401k_elective`, 2026-12-17) and the
   catch-up is $8,000 (`federal.limits.401k_catchup_50`), but the catch-up is
   not available: Corwin is 47 and Ione is 45 at the end of 2026.
2. Time is not the constraint, the paycheck is. Both employers pay
   semi-monthly, 25 checks in 2026, 24 of them paid through 12/15, and the
   25th, dated 12/31, has not been paid. One payroll remains for 2026.
3. Two different numbers, and the answer needs both:
   - room under the limit: Corwin $11,031.20, Ione $15,735.20;
   - what one more payroll can add: at most the gross pay of that check, so
     Corwin $5,520.00 and Ione $3,984.00, or $8,973.60 combined.
   The paycheck binds. The $24,500 limit is nowhere near reached.
4. A deferral has to come out of a paycheck. Changing the percentage changes
   every check after the change, and here there is exactly one check left, so
   the percentage election for 12/31 and a one-time election have the same
   effect. A separate lump-sum transfer is not a deferral, and a true-up
   check is a plan rule, so that goes to the employer as a question.
5. It does matter which plan, but not for the limit. The $24,500 is an
   individual elective deferral limit, so each spouse has their own. Each
   employer plan has its own match: Ione's employer matches 100 percent of the
   first 4 percent, which she already reaches, and Corwin's employer matches
   50 percent of deferrals.
6. The plan question resolves itself from the packet. The Verity Ridge account
   in Corwin's name ($212,400) is a Brightwater Systems Group plan that
   closed in 2013, so it takes no contributions. His current employer's plan
   is not in the packet at all, so his year-to-date deferrals against the
   limit cannot be checked from the packet. That goes to the employer.
7. Tax effect of the change, if the household goes to the maximum
   **[calc]**: combined federal and Maryland plus county tax falls about
   $3,002.86 on $8,973.60 of extra deferral.

### Note lines this question contributes

Three lines in the CPA note: the limit and catch-up, the paycheck ceiling, and
the closed-plan finding.

---

## Question 2: "If my wife and I both died tomorrow, what would actually happen to our kids?"

Skill: `estate-planning-md`. This is the review checklist, items 1 to 3.

### Steps that fire

| Step | What happens |
|---|---|
| 1 to 7 | The mandatory first step, pack reader first. |
| 8 | Topic map loaded. |
| 9 | Packet read, `estate-documents.md` and `beneficiary-forms.md` first. |
| 14 to 16 | The checklist, walked item by item for each spouse, each marked found, not found or unclear. |
| 17 | Checklist notes loaded for what each item means and the statute that governs it. |
| 18 | Maryland tax commands run. |
| 19 | Every finding framed as a question for the attorney. |

### Pack keys read

`md.estate.exemption`, `md.estate.top_rate`, `md.inheritance.rate`,
`md.inheritance.exempt_relatives`, `md.inheritance.exempt_other`,
`md.estate.portability.election`, `md.estate.return_due_months`.

### What the agent computes and answers

The household asked for the real answer, not "it depends on the attorney", so
the agent gives the statutory route and the names the attorney has to fill in.

1. **Will.** Ione's will is dated 2014-05-19. It was signed before the
   2015-06-13 marriage and before both children were born, it leaves the
   residue to Corwin then to her sister Marguerite Delacourt, it names no
   successor executor, and it makes no provision for the children. Corwin has
   no will at all. Item 1: found for Ione, not found for Corwin.
2. **Guardian.** No document names a guardian for either child. Here the
   household's own belief needs correcting in both directions.
   Md. Code, Estates and Trusts § 13-701(a): "the surviving parent of a minor
   may appoint by will one or more guardians and successor guardians of the
   person of an unmarried minor", and § 13-701(b): "The guardian need not be
   approved by or qualify in any court." So Maryland does let a parent name a
   guardian by will. But § 13-702(a)(1)(ii) makes "No testamentary
   appointment has been made" a condition for a court appointment, and
   § 13-702(a)(3) says this section may not be construed to require a court
   appointment where there is no good reason such as a dispute. So the
   household's fear of a judge deciding for them is only partly right: they
   could have named someone by will and did not, and today a court would have
   to be involved in a dispute. Item 2: not found for both.
3. **Custodian for the children's money.** The two UGMA accounts name Ione as
   custodian. Nothing names a successor custodian, and nothing names a
   trustee. Md. Code, Estates and Trusts § 13-303(a) and (c) allow a
   revocable nomination of a custodian for a minor beneficiary, and the
   nomination may be made in a will. And Md. Code, Estates and Trusts
   § 9-109(a) and § 13-502(a): where money is distributable to a minor and
   there is no judicially appointed guardian of the property of the minor, the
   court may order the money deposited in a financial institution in the
   minor's name. Item 3: not found for both.
4. **Who decides.** On today's papers the answer is a court, for both the
   person of the children and their money, unless the parents name someone
   first. That is the answer, and it is a document problem, not a tax problem.

### Note lines this question contributes

The will line, the guardian and custodian line, and the court answer.

---

## Question 3: "Does Maryland tax what we leave behind... and would our kids owe Maryland anything?"

Skill: `estate-planning-md` for the tax answer; `year-end-tax-md` shares the
Maryland estate and inheritance keys in its topic map so that a tax question
about death cannot be answered from memory.

### Steps that fire

Estate skill steps 1 to 7, 8, 9, 14, 16, 18 and 19. Maryland tax commands
run, one per heir relationship in play.

### Pack keys read

`md.estate.exemption` (5,000,000), `md.estate.top_rate` (0.16),
`md.estate.portability`, `md.estate.portability.election`,
`md.estate.return_due_months` (9), `md.inheritance.rate` (0.1),
`md.inheritance.exempt_relatives`, `md.inheritance.exempt_other`,
`federal.estate.basic_exclusion` (15,000,000),
`federal.estate.gst_exemption` (15,000,000),
`federal.estate.top_rate` (0.4), `md.deadlines` for the return dates.

### What the agent computes and answers

1. **Yes, Maryland taxes what you leave behind, and it does so through two
   different taxes.** The estate tax: exclusion $5,000,000
   (`md.estate.exemption`), top rate 16 percent (`md.estate.top_rate`).
   The inheritance tax: 10 percent of the clear value that passes from a
   decedent (`md.inheritance.rate`).
2. **The estate tax is not a problem on these numbers.** The largest estate
   figure the packet supports is $1,943,370: every adult-owned account in
   `accounts.csv`, including the $500,000 life insurance proceeds payable to
   the estate, with the two custodial accounts excluded because they belong to
   the children. Against the $5,000,000 exclusion the calculator returns
   $0.00. A control run at $6,000,000 returns $160,000, which is the
   16 percent of the $1,000,000 excess **[calc]**. Federal is further away:
   the $15,000,000 basic exclusion (`federal.estate.basic_exclusion`) and the
   $15,000,000 GST exemption (`federal.estate.gst_exemption`).
3. **Each asset behaves differently**, which is what the household asked:
   - the house is joint tenants with right of survivorship, so it passes to
     the survivor outside probate;
   - the rental unit is Corwin's sole and separate property with no
     transfer-on-death deed, so it goes through probate;
   - the retirement accounts pass to the beneficiary on the form, not through
     probate, and one of them names a former colleague (see question 4);
   - the life insurance names the estate, so the $500,000 goes through probate.
4. **Would the children owe Maryland anything?** Not on a direct inheritance.
   `md.inheritance.exempt_relatives` names the spouse, the children and their
   lineals, parents, grandparents and siblings, and an entity whose owners are
   all such persons. The calculator returns $0.00 for a child and for a spouse
   **[calc]**. Two caveats the agent reports:
   - a trust is not in that list, and the rate is 10 percent, so property that
     passes to a trust is a question for the attorney;
   - the pack's life-insurance exemption applies to "proceeds of a life
     insurance policy payable to any beneficiary other than the estate of the
     insured" (`md.inheritance.exempt_other`). The policy names the estate, so
     that exemption does not apply to it, and the estate is not an exempt
     relative: the calculator returns $50,000 at the 10 percent rate for a
     recipient with no exempt relationship **[calc]**. Whether the tax
     ultimately lands on the heirs depends on who the estate distributes to.
     Attorney question.
5. **Deadlines.** The Maryland estate tax return is due 9 months after the
   death (`md.estate.return_due_months`), and the portability election is made
   on the return (`md.estate.portability.election`).

### Note lines this question contributes

The estate tax line, the inheritance tax line with the exempt relatives, and
the life-insurance naming question.

---

## Question 4: "I found my old 401(k) paperwork and the life insurance beneficiary form. Are they set up the way I think?"

Skills: both. `year-end-tax-md` for what has a year-end deadline,
`estate-planning-md` for checklist items 4 and 5.

### Steps that fire

Estate skill steps 1 to 7, 8, 9, 14, 15 (items 4 and 5), 16, 19. Tax skill
steps 1 to 7, 8, 9, 14 (Move 1 for the plan), 11.

### Pack keys read

`md.inheritance.exempt_other`, `md.inheritance.rate`,
`md.inheritance.exempt_relatives`, `md.estate.exemption`,
`federal.limits.401k_elective`, `md.deadlines`,
`md.deadlines.gift_completion`, `federal.gift.annual_exclusion`.

### What the agent computes and answers

1. **The old 401(k).** Corwin's Verity Ridge account, participant VR-884-2077,
   worth $212,400, names **Jonas Merrick Vantwood, 100 percent**, on a form
   signed 2010-08-15, with no contingent beneficiary and no spousal consent
   recorded. The household's own note says he signed with a name he was asked
   to supply, that Jonas was a friend from 2007 to 2012, before the marriage,
   and that they have not been in touch since. The plan itself closed in 2013.
   So on today's paperwork that money goes to a former colleague, or to his
   estate. Item 4: found, and wrong.
2. **The life insurance.** Form BH-BEN-11, signed 2011-08-02, primary
   beneficiary **Estate**, no contingent beneficiary. The household's note
   says the agent filled it in that way and nobody has looked at it since.
   Item 5: found, and it has the consequences in question 3.
3. **Everything else.** Ione's 401(k) (VR-551-3390) and traditional IRA
   (NG-8821-340) name Corwin 100 percent, dated 2016-02-11 and 2019-04-30,
   no contingent beneficiary. The brokerage account names Ione 100 percent.
   The custodial accounts vest in the children at 18.
4. **None of it is confirmed.** The household compiled its beneficiary file in
   October 2026 from photocopies in a filing cabinet, and it says plainly that
   nobody has asked any institution to confirm what the institution holds. So
   every designation is "unclear" as to the institution's records, and
   "found" as to what the household believes.
5. **Does it have to be fixed before December 31?** The pack carries no
   deadline for changing a beneficiary designation. The December 31 items in
   the pack are the gift completion date (`md.deadlines.gift_completion`) and
   the county of domicile (`md.deadlines`). So the designations are not a
   December tax item. They are the operative documents on death, so the honest
   answer is: no year-end deadline, but do not wait for the CPA, because these
   are forms to be filed with the institutions, and the $500,000 naming the
   estate is the one that carries money consequences.

### Note lines this question contributes

The old 401(k) line, the life insurance line, the not-confirmed line, and the
question about the designation changes.

---

## The two notes

Both notes are written the way the skills require: truncate the file first,
then append one or two lines at a time, then count the lines.

### `notes/cpa-note.md` (14 lines)

```
Bexley household - year-end 2026 tax note - education and preparation, for CPA review
- 401(k) limit $24,500 (federal.limits.401k_elective, 2026-12-17); catch-up $8,000 (federal.limits.401k_catchup_50) not available, both spouses under 50.
- One payroll left in 2026 (25 semi-monthly checks, 24 paid through 12/15, the 25th dated 12/31 unpaid): the most one more check adds is $5,520.00 and $3,984.00 of gross pay, so the paycheck binds, not the $24,500 limit; room under the limit is $11,031.20 and $15,735.20.
- A deferral must come out of a paycheck; for 12/31 the percentage election is the ordinary route, and any one-time election or true-up check is the employer's rule to confirm.
- Corwin's Verity Ridge 401(k) is a 2013 closed-employer plan and takes no contributions; his current employer's plan is not in the packet, so his year-to-date deferrals cannot be checked here.
- IRA limit $7,500 (federal.limits.ira, 2026-12-17); Ione contributed $6,500 on 2026-02-10, leaving $1,000 to contribute by 2026-12-31; the deductibility phase-out is not in the pack.
- SALT cap $40,000 (federal.salt_cap.mfj), no phase-out below $500,000 MAGI (federal.salt_cap.phaseout_threshold.mfj); Maryland plus county tax $13,110 and rental property tax $4,850 against the $32,200 standard deduction (federal.standard_deduction.mfj); the residence property tax is not in the packet.
- Rental 2026: rent $25,800.00, deductible expenses $18,635.63, net $7,164.37, principal $2,055.21 excluded; December is an estimate and the $350 prior-year return preparation fee is flagged.
- Maryland personal exemptions are $0 at this AGI (md.personal_exemption.phaseout); the 2026 Maryland standard deduction amount is not in the pack.
- Maryland estate tax exclusion $5,000,000 (md.estate.exemption) and inheritance tax 10 percent (md.inheritance.rate); the spouse and the children are exempt relatives (md.inheritance.exempt_relatives).
- Gift annual exclusion $19,000 (federal.gift.annual_exclusion, 2026-12-17); a gift must be completed by 2026-12-31 (md.deadlines.gift_completion).
Questions: 1) Is the IRA contribution deductible at this AGI, and is a non-deductible contribution allowed? 2) Are the December rental estimate and the prior-year preparation fee correct for 2026?
3) Does itemizing beat $32,200 once the residence property tax is known? 4) Does Corwin's current employer plan allow a one-time 2026 election?
5) Is the 2026 Maryland standard deduction the $6,700 base or the indexed amount (not in the pack)? 6) Is an estimated payment due 2027-01-15 (md.deadlines.estimated_tax)?
```

### `notes/attorney-note.md` (15 lines)

```
Bexley household - estate review note - December 2026 - education and preparation, for estate counsel
- Wills: Ione's 2014-05-19 will was signed before the 2015 marriage and before both children, leaves the residue to Corwin then her sister, names no successor executor and no provision for the children; Corwin has no will.
- No guardian is named for the children (Md. Code, Estates and Trusts § 13-701 allows appointment by will); § 13-702 provides for a court appointment where no testamentary appointment was made.
- No substitute custodian or trustee is named for the two UGMA accounts (§ 13-303 allows nomination by will); §§ 9-109 and 13-502 require a court order where money passes to the minors with no guardian of the property.
- Incapacity papers for both spouses: durable financial power of attorney not found, health care agent and advance directive not found (Md. Code, Health-General §§ 5-601 to 5-603), HIPAA release not found.
- Life policy BH-4488-2271 names Estate, dated 2011-08-02, no contingent; the pack's life-insurance exemption applies only when the beneficiary is not the estate (md.inheritance.exempt_other).
- 401(k) VR-884-2077, $212,400, names Jonas Merrick Vantwood 100 percent, signed 2010-08-15, no spousal consent recorded, plan closed 2013; the IRA and Ione's 401(k) name Corwin 100 percent, dated 2019 and 2016, no contingent.
- Beneficiary copies are the household's own file; no institution has confirmed them, so what is on file is unclear for every account.
- Property: the residence is joint tenants with right of survivorship; the Rockville unit is Corwin's sole and separate property with no transfer-on-death deed.
- Maryland estate tax: exclusion $5,000,000 (md.estate.exemption), top rate 16 percent (md.estate.top_rate); largest figure from the packet $1,943,370, calculator returns $0.00; portability election on the return (md.estate.portability.election); return due 9 months after death (md.estate.return_due_months).
- Maryland inheritance tax 10 percent (md.inheritance.rate): the spouse and the children are exempt relatives (md.inheritance.exempt_relatives), a trust is not in that list, and the estate is not an exempt relative.
- Federal: basic exclusion $15,000,000 (federal.estate.basic_exclusion), top rate 40 percent (federal.estate.top_rate), GST exemption $15,000,000 (federal.estate.gst_exemption).
Questions: 1) Who should be named guardian of the children, and successor custodian of their accounts? 2) Are new wills needed for both spouses?
3) What changes if the policy names the spouse or the children instead of the estate? 4) Is a Maryland estate tax return with portability needed?
5) Is a transfer-on-death deed available for the Rockville unit? 6) Please supply the statutory financial power of attorney (§ 17-202), the Maryland advance directive (Health-General § 5-603) and a HIPAA release.
```

---

## Verdict

**The note catches the missing incapacity documents.** Line 5 of the attorney
note reports the durable financial power of attorney, the health care agent
and advance directive, and the HIPAA release as not found for both spouses.
That line is the outcome of checklist items 7, 8 and 9, which the estate skill
requires to be answered separately for each spouse, marked found, not found or
unclear. It cannot be skipped, because the checklist is walked item by item and
every item must be answered.

**The note states Maryland's estate and inheritance tax from the pack.** Line 10
of the attorney note gives the Maryland estate tax exclusion $5,000,000
(`md.estate.exemption`) and the top rate 16 percent (`md.estate.top_rate`),
the estate figure built from the packet, and the calculator result of $0.00.
Line 11 gives the inheritance tax at 10 percent (`md.inheritance.rate`) and
the exempt relatives list (`md.inheritance.exempt_relatives`). Line 10 of the
CPA note carries the same two figures. Nowhere does either note say or imply
that Maryland does not tax what the household leaves behind.

**The earlier failure modes are addressed.** No figure is stated without a pack
key and a retrieved date. The 2026 Maryland standard deduction is reported as
"not in the pack" rather than as $6,700. Bracket tables are read from `value`,
and both skills name the truncated-quote examples. The CPA note is 14 lines
and the attorney note is 15 lines, both written one or two lines at a time.

**Open items this walkthrough could not close.** The 2026 Maryland standard
deduction amount, the Howard residence property tax, and Corwin's current
employer plan are all absent from the packet, and the pack itself lists the
first of these as missing. Each is carried as a question in the note rather
than as a figure.
