# Review checklist notes: what each item means and what governs it

Statute citations below are Maryland Code, retrieved from the Maryland
General Assembly's site (mgaleg.maryland.gov) on 2026-12-18, statutes in
effect as of January 1 of this year. Cite the section in the note and let the
attorney apply it.

## 1. Will

Evidence to look for: whether a will exists for each spouse, its date, who
witnessed it, where the original is kept, and whether it names a successor
executor.

The date matters more than the document's existence. A will signed before the
marriage and before the children were born is very likely to have been
written for a different family. The review reports the date and the fact that
it predates the marriage or the children, and asks the attorney what follows.
It does not decide whether the will is valid.

## 2. Guardian for the minor children

Governing text: Md. Code, Estates and Trusts § 13-701(a): "the surviving
parent of a minor may appoint by will one or more guardians and successor
guardians of the person of an unmarried minor", and § 13-701(b): "The guardian
need not be approved by or qualify in any court."

And Md. Code, Estates and Trusts § 13-702(a)(1): a court may appoint a
guardian of the person of an unmarried minor on petition, after notice and
hearing, if it finds by a preponderance that the appointment is in the best
interests of the minor, that "No testamentary appointment has been made", and
that no parent is willing or able to serve, or each parent consents, or no
parent files an objection. § 13-702(a)(2): if the minor is at least 14 and the
person is otherwise qualified, the court shall appoint the person designated
by the minor unless that is not in the minor's best interests.

What this means for the review: where no parent has named a guardian in a will,
the fallback is a court appointment, and the statute says so in terms. Report
that with the citation, as a question for the attorney about how the household
would want the matter handled. Also report Md. Code, Estates and Trusts
§ 13-207(a), the priority list for who may serve as guardian of the person,
which includes the minor's parents and a person nominated by the will of a
deceased parent.

## 3. Trustee or custodian for the children's money

Governing text: Md. Code, Estates and Trusts § 13-303(a) and (c): a person
with the right to designate a recipient may "revocably nominate a custodian to
receive the property for a minor beneficiary" and the nomination "may be made
in a will, a trust, a deed, an instrument exercising a power of appointment,
or in a writing designating a beneficiary of contractual rights". § 13-303(b):
the nomination may name substitute custodians in the order named.

And: Md. Code, Estates and Trusts § 9-109(a) and § 13-502(a): where money is
distributable to a minor and there is no judicially appointed guardian of the
property of the minor, the court may order the money deposited in a financial
institution in the minor's name. § 9-109(b): a personal representative may,
with the approval of the court, transfer the property to a custodian under the
Maryland Uniform Transfers to Minors Act.

What this means for the review: for each custodial account for a minor, report
who the custodian of record is, whether the custodian's own succession is
addressed anywhere, and whether a will naming a substitute custodian exists.
Do not write one.

## 4. Beneficiary designations on every account

For each account in `accounts.csv`, compare three things:

1. The designation on file, its date, and who it names.
2. The designation's date against the owner's marital status at that date, and
   against the date of the will.
3. The designation against the will.

Report an account as "unclear" when the household's copy is the only evidence
and no institution has confirmed it. A beneficiary form dated years ago, on a
form the household filled in at a branch or received in the mail, is evidence
about the household, not about the institution's records. Where the household
recorded that nobody has asked any institution to confirm, say that plainly.

Also report, for each designation, whether it names one person with no
contingent beneficiary, and whether the named person is connected to the
family. A designation that names a former colleague or friend, with no
contingent beneficiary, is a finding.

Spousal consent on retirement plan beneficiary forms is a plan rule. Report
whether the packet records it. Do not state the legal effect.

## 5. Accounts or policies that name "Estate"

Look for the word Estate, or a blank beneficiary line, on every account and
policy.

This matters because of the pack: `md.inheritance.exempt_other` includes
"proceeds of a life insurance policy payable to any beneficiary other than the
estate of the insured". A policy that names the estate does not get that
exemption. Report it as a finding, with the pack key, and put the question to
the attorney: what happens to the proceeds, what is the effect on the
Maryland estate tax computation, and how does it change on a later designation.

## 6. How real property is titled

For each property, report the exact title as recorded, and whether
survivorship applies. A tenancy with right of survivorship passes outside
probate to the survivor. Property titled to one spouse alone with no
transfer-on-death deed is that spouse's property and goes through probate on
their death.

The packet records the residence as joint tenants with right of survivorship
and the rental as sole and separate. Report the title as recorded and the
absence of a transfer-on-death deed, and ask the attorney whether one is
available for the rental.

## 7. Durable financial power of attorney

Governing text: Md. Code, Estates and Trusts § 17-105(b) and (c): a power of
attorney in writing is a durable power of attorney unless the terms say
otherwise, and § 17-105(a) defines it as a power of attorney whose authority
is exercisable notwithstanding the principal's subsequent disability or
incapacity.

Md. Code, Estates and Trusts § 17-201 provides that a document substantially in
one of the statutory forms in Title 17, Subtitle 2 may be used to create a
statutory form power of attorney, and § 17-202 is the Maryland Statutory Form
Personal Financial Power of Attorney. § 17-104(a): a person may not require an
additional or different form of power of attorney for any authority granted in
a statutory form power of attorney.

Report per spouse: not found, or found with its date and where the original
is kept. When it is not found, note that the statutory form exists and that
the attorney should prepare it.

## 8. Health care agent and advance directive

Governing text: Md. Code, Health-General § 5-601(c): "Agent" means an adult
appointed by the declarant under an advance directive to make health care
decisions for the declarant. § 5-602(a)(1): any competent individual may, at
any time, make a written or electronic advance directive regarding the
provision of health care. § 5-603 is the Maryland Advance Directive form,
whose Part I names the health care agent and back-up agents.

Report per spouse: not found, or found with its date and where the original is
kept and who holds a copy. Note that the household's own document list records
the absence of these papers for both spouses.

## 9. HIPAA release

No Maryland statute is cited here, because a HIPAA authorization is a federal
privacy permission rather than a Maryland probate document. Report per
spouse: not found, or found, with its date and where it is stored. Note that
it is the one incapacity document in the checklist that the family medical
information release is missing from, and that the attorney should supply the
form with the health care directive.

## 10. Maryland estate tax exposure

Keys: `md.estate.exemption`, `md.estate.top_rate`, `md.estate.portability`,
`md.estate.portability.election`, `md.estate.return_due_months`.

Compute the estate figure and run the calculator command in
{baseDir}/references/md-estate-and-inheritance.md. Report the exemption, the
top rate, the taxable estate you used and how you built it, and the result.

Two questions for the attorney in every case: what counts in the taxable
estate, and whether the portability election is made on the return.
`md.estate.portability.election` shows the election is made on the Maryland
estate tax return, and `md.estate.return_due_months` gives the filing deadline
after a death.

## 11. Maryland inheritance tax exposure

Keys: `md.inheritance.rate`, `md.inheritance.exempt_relatives`,
`md.inheritance.exempt_other`.

Run the inheritance tax command once per heir relationship that is actually
in play. Report the rate, who is exempt, and the result for each heir.

Report the two facts that decide the outcome: who inherits, and who the life
insurance names. `md.inheritance.exempt_relatives` lists the relatives to whom
property may pass without the tax, including the spouse, children and lineal
descendants, parents, grandparents and siblings, and an entity whose owners
are all such persons. A trust is not in that list, so property passing to a
trust is a question for the attorney: at the rate in `md.inheritance.rate` the
exposure is large.

## 12. Federal estate and generation-skipping transfer exposure

Keys: `federal.estate.basic_exclusion`, `federal.estate.basic_exclusion.form706`,
`federal.estate.gst_exemption`, `federal.estate.top_rate`.

Report the exclusion, the top rate, and the result for the estate figure
computed in item 10. Note the Maryland estate tax is separate from the federal
one, and that Maryland's own portability provision is in item 10.

## How to write a finding

One line. Name the document or account, the fact, and the source. Then a
question for the attorney if one is needed. Example:

    - Life policy BH-4488-2271 names Estate, dated 2011-08-02, no contingent
      (md.inheritance.exempt_other); question: what changes if it names the
      spouse?
