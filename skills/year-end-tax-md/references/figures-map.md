# Topic map: which pack keys to read

Read this before every question. Load only the keys for the topic in front of
you. Pack path: `/sandbox/pack/figures.json`. Pack tax year: 2026.

Every figure in the pack carries `key`, `value`, `unit`, `source_url`,
`source_title`, `retrieved` and `quote`. Cite `key` and `retrieved`.

## Topic table

| Topic | Pack keys | Watch for |
|---|---|---|
| Federal income brackets | `federal.brackets.mfj`, `federal.brackets.single`, `federal.ltcg_brackets.mfj`, `federal.ltcg_brackets.single` | `quote` is truncated; use the full `value` list of `{over, rate}` rows |
| Federal standard deduction | `federal.standard_deduction.mfj`, `federal.standard_deduction.single`, `federal.additional_standard_deduction.age65.mfj`, `federal.additional_standard_deduction.age65.single` | age-65 amounts are additional to the base |
| 401(k) and plan limits | `federal.limits.401k_elective`, `federal.limits.401k_catchup_50`, `federal.limits.415c_defined_contribution`, `federal.limits.415b_defined_benefit` | catch-up applies only at age 50 or over; 415(c) includes employer match |
| IRA limits | `federal.limits.ira`, `federal.limits.ira_catchup_50` | pack carries the limit, not a deduction phase-out table |
| SALT cap | `federal.salt_cap.mfj`, `federal.salt_cap.mfs`, `federal.salt_cap.phaseout_threshold.mfj`, `federal.salt_cap.phaseout_rate`, `federal.salt_cap.floor.mfj` | cap is not the binding limit if the household itemizes less |
| Gift annual exclusion | `federal.gift.annual_exclusion`, `md.deadlines.gift_completion`, `md.deadlines.gift_return_due` | a gift must be completed by December 31 to use the year's exclusion |
| Federal estate exclusion | `federal.estate.basic_exclusion`, `federal.estate.basic_exclusion.form706`, `federal.estate.gst_exemption`, `federal.estate.top_rate` | federal only; it does not answer the Maryland question |
| Child and education credits | `federal.child_tax_credit.per_child`, `federal.child_tax_credit.refundable_portion`, `federal.limits.hsa_family`, `federal.limits.hsa_self_only` | age and qualifying tests are for the CPA |
| Net investment income tax | `federal.niit.threshold.mfj`, `federal.niit.threshold.single`, `federal.niit.threshold.mfs`, `federal.niit.threshold.form8960`, `federal.niit.rate` | applies to the smaller of MAGI over threshold or net investment income |
| Maryland brackets | `md.brackets.mfj`, `md.brackets.single`, `md.capital_gains_surcharge.rate`, `md.capital_gains_surcharge.fagi_threshold` | `quote` stops mid-sentence; the `value` list is complete |
| Maryland standard deduction | `md.standard_deduction`, `md.standard_deduction.single`, `md.standard_deduction.indexation` | the pack carries the base amounts and the indexation rule, not the 2026 adjusted dollar amount |
| Maryland personal exemption and phase-out | `md.personal_exemption`, `md.personal_exemption.phaseout` | at high federal AGI the exemption can be reduced to zero |
| Howard County rate | `md.county_rate.howard`, `md.county_rate.statewide_min`, `md.county_rate.statewide_max`, `md.county_rate.tax_year_2026_max`, `md.county_rate.changed_tax_year_2026` | domicile on the last day of the year fixes the county rate; the county argument must resolve to the key |
| Maryland estate tax | `md.estate.exemption`, `md.estate.top_rate`, `md.estate.portability`, `md.estate.portability.election`, `md.estate.return_due_months` | Maryland does tax what a household leaves behind |
| Maryland inheritance tax and exempt relatives | `md.inheritance.rate`, `md.inheritance.exempt_relatives`, `md.inheritance.exempt_other` | exemption depends on who inherits, and on who the life insurance names |
| Maryland deadlines | `md.deadlines`, `md.deadlines.return_due`, `md.deadlines.estimated_tax` | domicile, gifts and the January 15 estimated payment |

## Reading the pack safely

1. `value` is the data. `quote` is a truncated excerpt of the source document,
   cut off at a fixed length. It is never the whole table and often cuts a
   bracket list mid-sentence.
2. Concretely: `federal.brackets.single` has seven `{over, rate}` rows in
   `value` and only three in `quote`. `federal.ltcg_brackets.mfj` has a quote
   that is two numbers with no rates. `md.brackets.mfj` quotes the first three
   brackets only. A model that reads `quote` gets the wrong rate schedule.
3. If you need to know how many rows a bracket table has, count the rows in
   `value`.
4. A key that does not exist is a finding, not a failure. Report "not in the
   pack" and add a question for the professional.

## Figures the pack says are missing

`/sandbox/pack/MISSING.md` lists what could not be sourced. Two matter most
for this household:

- The 2026 Maryland standard deduction dollar amount is not in the pack. The
  pack has the base amounts (`md.standard_deduction` is the married filing
  jointly base) and the indexation rule (`md.standard_deduction.indexation`).
  The calculator will use the base amount. Say the adjusted 2026 amount is
  "not in the pack" and ask the CPA.
- The 2026 Form 502 instructions, the 2026 county rate table for every county,
  and the Register of Wills guidance are not in the pack. The county rate for
  Howard County is carried as `md.county_rate.howard`.

The pack also says, in its own missing-figures list, that household-specific
numbers (income, filing status, ages, domicile, balances, prior gifts) are
not in the pack. Take them from the household packet.
