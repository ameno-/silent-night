# Year-end moves: what to check, what to compute, what to tell the CPA

Each move below lists the pack keys it needs and the calculator command it
uses. Read the pack first, every time. If a key is missing, say "not in the
pack" and add a CPA question.

## Move 1: 401(k) room before the last payroll

Keys: `federal.limits.401k_elective`, `federal.limits.401k_catchup_50`,
`federal.limits.415c_defined_contribution`.

1. Find each spouse's year-to-date deferral from the pay stub
   (`ytd_pre_tax_401k`) and the gross pay of the last check of the year.
2. The pay pattern decides the answer, not the limit. If the employers pay
   semi-monthly and the last check of 2026 is dated December 31 and has not
   been paid, then one more payroll can be deferred for 2026. A payroll
   deferral counts for the year it comes out of the paycheck, and the
   contribution has to reach the plan before the year ends.
3. So there are two separate numbers, and you need both:
   - limit room: the limit less the year-to-date deferral, from a command;
   - what one more payroll can actually add: at most the gross pay of that
     check, from a command.
   When the second number is smaller, the paycheck is the binding limit and
   the limit room is unused. Say that plainly.
4. A deferral has to come out of a paycheck. A separate lump-sum transfer from
   a bank account is not a 401(k) deferral. Some plans accept a one-time
   extra election or a true-up check; that is a plan rule, so it goes to the
   employer or the plan administrator as a question.
5. Changing the percentage changes every check after the change. When only one
   check is left in the year, changing the percentage and making a one-time
   election have the same effect, and the percentage change is the ordinary
   route.
6. Which plan matters for a different reason than the limit: each employer
   plan has its own limit and its own match. Read the match formula from the
   pay stub. Catch-up at age 50 or over is a separate pack key; check the
   birth dates in the packet before using it.
7. Watch for a plan that cannot take new contributions. If an account's
   history says the plan closed, or the account is from a former employer,
   contributions are not available there and the account is a beneficiary
   problem, not a contribution problem. Check `accounts.csv` notes.
8. Report: limit, year-to-date deferral, room, what one more payroll can add,
   the date, and the questions for the employer.

## Move 2: IRA room and the deductibility caveat

Keys: `federal.limits.ira`, `federal.limits.ira_catchup_50`.

1. An IRA contribution does not have to come from a paycheck, and it has to
   be made by December 31 of the year it is for. That makes it the flexible
   year-end move when a 401(k) payroll is capped by the size of the last
   check.
2. Room: the limit less the contributions already made for that tax year.
   Contributions for a year can be made early in the next year; read the
   dates in `accounts.csv` and count them against the year they are for, not
   the year they were made.
3. The deductibility caveat, stated carefully: the pack carries the annual
   limit, not a deduction phase-out table, and not an income limit for
   eligibility to contribute. So:
   - do not promise a deduction;
   - say the phase-out figures are "not in the pack";
   - note that a contribution can generally still be made and may simply be
     non-deductible, which the CPA has to confirm;
   - note the Maryland personal exemption phase-out
     (`md.personal_exemption.phaseout`) as a second reason to check with the
     CPA, because Maryland exemptions are reduced at this income level.
4. Report: limit, contributions made for 2026, room, the December 31 date, and
   the deductibility question.

## Move 3: The SALT cap and whether to itemize

Keys: `federal.salt_cap.mfj`, `federal.salt_cap.phaseout_threshold.mfj`,
`federal.salt_cap.phaseout_rate`, `federal.salt_cap.floor.mfj`,
`federal.standard_deduction.mfj`, `md.county_rate.howard`.

1. The cap is a ceiling on the deduction, not a floor. Whether it helps
   depends on whether the household itemizes at all.
2. Compute state and local income tax from the pay stubs
   (`ytd_md_state_tax` plus `ytd_local_tax`), and add property taxes from the
   ledger and the household's own records.
3. Compare total itemized deductions against the standard deduction
   (`federal.standard_deduction.mfj`) in a command. If the standard deduction
   is larger, the household takes the standard deduction and the cap never
   binds. Say that rather than warning about a cap that does not bite.
4. The phase-out only matters if MAGI is over
   `federal.salt_cap.phaseout_threshold.mfj`. Check it before worrying.
5. Report: total state and local taxes, the cap, the phase-out threshold, the
   standard deduction, and which route looks better, as an observation for
   the CPA.

## Move 4: Rental income and expenses

1. Read the ledger: `rent_received`, `total_deductible_expenses`,
   `mortgage_principal`, `record_status`, `notes`.
2. Mortgage principal is not an expense. The household's own note says so.
   Confirm that the expense total in the ledger excludes principal, and if a
   row includes it, subtract it in a command.
3. Sum rent received and deductible expenses in commands; the difference is
   the income to report. Report each total with its source file.
4. Flag anything the ledger marks estimated or notes as unusual: a month that
   is an estimate, repairs that are not yet known, a bill due after the year
   end, a one-time legal or preparation fee for a prior year, or an expense
   that may belong to the prior tax year. Do not decide these. Put them in the
   questions.
5. Report: rent received, deductible expenses, net result, the estimated
   month, and the items for the CPA.

## Move 5: Charitable timing

1. The pack carries no charitable contribution limits, no qualified charitable
   distribution limit, and no itemizing thresholds. Say "not in the pack" for
   each of those, and add a question.
2. The pack-grounded part is the comparison that matters: bunching charitable
   gifts is only worth it if the household itemizes, and Move 3 shows the
   standard deduction comparison. If the standard deduction wins, bunching
   does not change the result.
3. Report: what the household wants to give, the itemizing comparison, and the
   questions.

## Move 6: Gifts

Keys: `federal.gift.annual_exclusion`, `md.deadlines.gift_completion`,
`md.deadlines.gift_return_due`.

1. The annual exclusion applies per recipient per year.
2. The deadline: a gift must be completed during the year to use that year's
   exclusion. `md.deadlines.gift_completion` gives the date.
3. If the gift is large enough to need a gift tax return, the due date is in
   `md.deadlines.gift_return_due`.
4. Gift splitting between spouses is a filing choice for the CPA. Do not
   present it as a strategy the household can execute on their own.

## Other deadlines the pack carries

Keys: `md.deadlines`, `md.deadlines.return_due`, `md.deadlines.estimated_tax`,
`md.deadlines.gift_completion`, `md.deadlines.gift_return_due`.

Two of these land next to the new year rather than in it:

- The Maryland quarterly estimated income tax payments are listed in
  `md.deadlines.estimated_tax`, and the last of them is due January 15, 2027
  for 2026 income. If the household made estimated payments, the January 15,
  2027 payment is a live question for the CPA.
- The Maryland individual income tax return is due April 15, 2027
  (`md.deadlines.return_due`), and the gift tax return, if one is needed, is
  due April 15, 2027 (`md.deadlines.gift_return_due`).

`md.deadlines` also carries the December 31, 2026 items: the county of
domicile on the last day of the year fixes the county income tax rate for
2026, and a gift must be completed during 2026 to use the 2026 annual
exclusion.

## Move 7: What to bring to the CPA

Put these in the note, in this order:

1. The figures you cited, each with its pack key and retrieved date.
2. The household's own numbers you used: year-to-date deferrals, the last
   check of the year, IRA contributions made for 2026, rent and expenses.
3. The open questions, one per line: deductibility of the IRA contribution,
   any estimated or unusual rental item, the itemizing comparison, any gift,
   anything the pack does not carry.
4. Anything the household told you to check with a professional.
