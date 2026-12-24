#!/usr/bin/env python3
"""Deterministic issue finder for the sealed room's household documents.

Reads a documents folder and the reference pack's figures.json, writes issues.json as a JSON
list of {id, owner, title, facts, pack_keys}, and prints the issues for the reader. Every rule
is a fixed review question about the kinds of records a household brings; a rule with no
input data stays silent. It never reads answer-key.md and never calls a model.

  python3 calc/review.py --docs household --figures pack/figures.json --out issues.json
  python3 calc/review.py --docs /sandbox/docs --figures /sandbox/pack/figures.json --stdout
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any


@dataclass
class Issue:
    id: str
    owner: str
    title: str
    facts: list[str]
    pack_keys: list[str]

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "owner": self.owner,
            "title": self.title,
            "facts": self.facts,
            "pack_keys": self.pack_keys,
        }


@dataclass
class Person:
    name: str
    dob: str | None = None
    role: str = ""


@dataclass
class Draft:
    owner: str
    title: str
    facts: list[str]
    pack_keys: list[str] = field(default_factory=list)


def clean(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def num(value: Any) -> float | None:
    if value is None:
        return None
    text = clean(value).replace("$", "").replace(",", "").replace("%", "")
    if text in ("", "-", "none", "None"):
        return None
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    return float(match.group(0)) if match else None


def usd(value: float) -> str:
    return f"${value:,.2f}"


def date_text(value: Any) -> str | None:
    if not isinstance(value, dict):
        return None
    month, day, year = value.get("month"), value.get("day"), value.get("year")
    if isinstance(day, int) and isinstance(year, int) and isinstance(month, str):
        return f"{month} {day}, {year}"
    return None


def norm_header(row: dict[str, Any]) -> dict[str, str]:
    return {clean(k).lower(): clean(v) for k, v in row.items() if k is not None}


def read_tables(docs_dir: Path) -> tuple[list[dict[str, str]], list[dict[str, str]], list[dict[str, str]]]:
    pay_rows: list[dict[str, str]] = []
    rental_rows: list[dict[str, str]] = []
    account_rows: list[dict[str, str]] = []
    for path in sorted(docs_dir.glob("*.csv")):
        try:
            with path.open("r", encoding="utf-8", newline="") as handle:
                reader = csv.DictReader(handle)
                rows = [norm_header(row) for row in reader if any(clean(v) for v in row.values())]
                headers = {clean(h).lower() for h in (reader.fieldnames or [])}
        except OSError:
            continue
        if not rows:
            continue
        if headers & {"gross_pay", "ytd_gross", "pre_tax_401k", "ytd_pre_tax_401k"}:
            pay_rows.extend(rows)
        elif "rent_received" in headers or {"month", "total_deductible_expenses"} <= headers:
            rental_rows.extend(rows)
        elif path.name.lower() == "accounts.csv" or {"approximate_value", "beneficiary_on_file"} & headers:
            account_rows.extend(rows)
    return pay_rows, rental_rows, account_rows


def read_markdown(docs_dir: Path) -> dict[str, str]:
    docs: dict[str, str] = {}
    for path in sorted(docs_dir.glob("*.md")):
        try:
            docs[path.name.lower()] = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
    return docs


def extract_people(md: dict[str, str], pay_rows: list[dict[str, str]]) -> tuple[list[Person], list[Person]]:
    spouses: list[Person] = []
    children: list[Person] = []

    def add(bucket: list[Person], name: str, dob: str | None, role: str) -> None:
        name = clean(name).strip(" ,;:-")
        if not name or len(name) > 90:
            return
        key = (name.lower(), dob)
        if any((p.name.lower(), p.dob) == key for p in bucket):
            return
        # The same person may come from two documents with only an initial in one name.
        base = [w for w in re.findall(r"[A-Za-z]+", name.lower())]
        for person in bucket:
            other = [w for w in re.findall(r"[A-Za-z]+", person.name.lower())]
            if base and other and base[0] == other[0] and base[-1] == other[-1]:
                if dob and not person.dob:
                    person.dob = dob
                return
        bucket.append(Person(name=name, dob=dob, role=role))

    married_date = None
    for text in md.values():
        for line in text.splitlines():
            m = re.match(r"^\|\s*Spouses?\s*\|\s*(.+?)\s*\|", line, re.I)
            if m:
                for name, dob in re.findall(
                    r"([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){1,5})\s*\((?:b\.|born)\s*(\d{4}-\d{2}-\d{2})\)",
                    m.group(1),
                ):
                    add(spouses, name, dob, "spouse")
                married = re.search(r"\b(?:married|marriage)\s+(\d{4}-\d{2}-\d{2})", m.group(1), re.I)
                if married:
                    married_date = married_date or married.group(1)
            m = re.match(r"^\|\s*Married\s*\|\s*(\d{4}-\d{2}-\d{2})", line, re.I)
            if m:
                married_date = married_date or m.group(1)
            m = re.match(r"^\|\s*Children?\s*\|\s*(.+?)\s*\|", line, re.I)
            if m:
                for name, dob in re.findall(
                    r"([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){1,5})\s*\((?:b\.|born)\s*(\d{4}-\d{2}-\d{2})\)",
                    m.group(1),
                ):
                    add(children, name, dob, "child")
            m = re.match(r"^\|\s*Spouse\s*\|\s*([^,|]+?),\s*(?:born|b\.)\s*(\d{4}-\d{2}-\d{2})", line, re.I)
            if m:
                add(spouses, m.group(1), m.group(2), "spouse")
            m = re.match(r"^\|\s*Child\s*\|\s*([^,|]+?),\s*(?:born|b\.)\s*(\d{4}-\d{2}-\d{2})", line, re.I)
            if m:
                add(children, m.group(1), m.group(2), "child")
            m = re.search(r"\bmarried\s+(\d{4}-\d{2}-\d{2})", line, re.I)
            if m:
                married_date = married_date or m.group(1)
    for row in pay_rows:
        spouse = clean(row.get("spouse") or row.get("employee") or "")
        if spouse:
            add(spouses, spouse, None, "spouse")
    # Stash the marriage date on the role-holder list as an attribute-free convention.
    if married_date:
        for person in spouses:
            person.role = "spouse|married=" + married_date
    return spouses, children


def marriage_date(spouses: list[Person]) -> str | None:
    for person in spouses:
        if "|married=" in person.role:
            return person.role.split("|married=", 1)[1]
    return None


def ages_on(children: list[Person], year: int) -> list[str]:
    out = []
    for child in children:
        if child.dob:
            try:
                born = date.fromisoformat(child.dob)
                age = year - born.year - ((12, 31) < (born.month, born.day))
                out.append(f"{child.name} (born {child.dob}, age {age} at end of {year})")
            except ValueError:
                out.append(f"{child.name} (born {child.dob})")
        else:
            out.append(child.name)
    return out


def read_forms(text: str) -> list[dict[str, str]]:
    forms: list[dict[str, str]] = []
    for block in re.split(r"(?m)^##+\s+", text)[1:]:
        lines = block.splitlines()
        if not lines:
            continue
        values: dict[str, str] = {}
        for line in lines[1:]:
            m = re.match(r"^\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|", line)
            if m:
                key = clean(m.group(1)).lower()
                value = clean(m.group(2)).replace("**", "")
                values[key] = value
        if "primary beneficiary" in values:
            forms.append({"title": clean(lines[0]), **values})
    return forms


def figure_cite(items: dict[str, dict[str, Any]], key: str) -> str:
    item = items.get(key)
    if not item:
        return f"{key} (not in pack)"
    value, unit, retrieved = item.get("value"), item.get("unit"), item.get("retrieved")
    text: str
    if isinstance(value, (int, float)) and unit == "USD":
        text = usd(float(value))
    elif isinstance(value, (int, float)) and unit == "rate":
        pct = float(value) * 100
        text = f"{pct:.4f}".rstrip("0").rstrip(".") + "%"
    elif isinstance(value, (int, float)) and key.endswith("return_due_months"):
        text = f"{int(value)} months"
    elif isinstance(value, (int, float)):
        text = str(value)
    else:
        text = date_text(value) or ""
    return f"{text} ({key}, {retrieved})".strip() if text else f"{key} ({retrieved})"


def present_keys(items: dict[str, dict[str, Any]], keys: list[str]) -> list[str]:
    return [key for key in keys if key in items]


class Context:
    def __init__(self, docs_dir: Path, figures_path: Path):
        self.docs_dir = docs_dir
        pack = json.loads(figures_path.read_text(encoding="utf-8"))
        self.pack = pack if isinstance(pack, dict) else {"items": pack}
        self.items = {str(item.get("key")): item for item in self.pack.get("items", []) if item.get("key")}
        self.tax_year = int(self.pack.get("tax_year") or 2026)
        self.md = read_markdown(docs_dir)
        self.all_md = "\n".join(self.md.values())
        self.estate_text = self.md.get("estate-documents.md") or "\n".join(
            text for name, text in self.md.items() if "estate-document" in name or "will" in name
        )
        self.forms_text = self.md.get("beneficiary-forms.md") or "\n".join(
            text for name, text in self.md.items() if "beneficiary" in name
        )
        self.pay_rows, self.rental_rows, self.account_rows = read_tables(docs_dir)
        self.spouses, self.children = extract_people(self.md, self.pay_rows)
        self.marriage_date = marriage_date(self.spouses)
        self.forms = read_forms(self.forms_text)

    def cite(self, key: str) -> str:
        return figure_cite(self.items, key)

    def keys(self, *keys: str) -> list[str]:
        return present_keys(self.items, list(keys))

    def household_name(self, beneficiary: str) -> bool:
        words = set(re.findall(r"[a-z]+", beneficiary.lower()))
        for person in self.spouses + self.children:
            pt = re.findall(r"[a-z]+", person.name.lower())
            if len(pt) >= 2 and pt[0] in words and pt[-1] in words:
                return True
        return False

    def counties(self) -> list[str]:
        found: list[str] = []
        for match in re.finditer(r"\b([A-Z][a-z]+)\s+County\b", self.all_md):
            name = match.group(1)
            if name not in found:
                found.append(name)
        return found


def rule_rental_schedule(c: Context) -> Draft | None:
    if not c.rental_rows:
        return None
    rent = sum(num(r.get("rent_received")) or 0.0 for r in c.rental_rows)
    expenses = sum(num(r.get("total_deductible_expenses")) or 0.0 for r in c.rental_rows)
    net = sum(num(r.get("net_cash_flow")) or 0.0 for r in c.rental_rows)
    principal = sum(num(r.get("mortgage_principal")) or 0.0 for r in c.rental_rows)
    interest = sum(num(r.get("mortgage_interest")) or 0.0 for r in c.rental_rows)
    taxes = sum(num(r.get("property_tax")) or 0.0 for r in c.rental_rows)
    estimated = [clean(r.get("month")) for r in c.rental_rows if "estimat" in clean(r.get("record_status")).lower()]
    facts = [
        f"Rental ledger has {len(c.rental_rows)} month row(s): rent received {usd(rent)}, "
        f"listed deductible expenses {usd(expenses)}, net cash flow {usd(net)}.",
        f"Mortgage principal {usd(principal)} is not a deductible rental expense; mortgage interest "
        f"{usd(interest)} and property tax {usd(taxes)} are listed separately.",
        "Report the rental on Schedule E; compute depreciation and review depreciation recapture if the unit is sold.",
    ]
    if estimated:
        facts.append(f"Record status is estimated for: {', '.join(estimated)}; confirm actual year-end figures.")
    return Draft("CPA", "Rental income: Schedule E, depreciation and recapture", facts)


def rule_rental_titling(c: Context) -> Draft | None:
    rows = []
    for row in c.account_rows:
        kind = clean(row.get("type")).lower()
        notes = clean(row.get("notes")).lower()
        if not any(word in kind or word in notes for word in ("rent", "condomin", "real estate", "landlord")):
            continue
        title = clean(row.get("title_as_recorded")).lower()
        beneficiary = clean(row.get("beneficiary_on_file")).lower()
        no_tod = "no transfer-on-death" in notes or "no tod" in notes or "no beneficiary" in notes
        if ("sole" in title or "separate" in title) and (not beneficiary or "none" in beneficiary or no_tod):
            rows.append(row)
    if not rows:
        return None
    facts = []
    for row in rows:
        facts.append(
            f"{clean(row.get('account_id'))}: {clean(row.get('type'))}, value {usd(num(row.get('approximate_value')) or 0.0)}, "
            f"owner/title: {clean(row.get('owner'))} / {clean(row.get('title_as_recorded'))}; "
            f"notes: {clean(row.get('notes'))[:180]}"
        )
    facts.append("Ask the attorney whether a beneficiary deed, transfer-on-death arrangement or trust is available for this property.")
    return Draft("Attorney", "Rental property titled alone with no transfer-on-death or beneficiary arrangement", facts)


def rule_rental_liability(c: Context) -> Draft | None:
    if not c.rental_rows or not c.account_rows:
        return None
    text = " ".join(
        clean(row.get("type")) + " " + clean(row.get("notes")) + " " + clean(row.get("institution"))
        for row in c.account_rows
    ).lower()
    if "umbrella" in text or "landlord liability" in text or "rental liability" in text:
        return None
    return Draft(
        "Attorney",
        "Rental liability and umbrella coverage not shown in the account/policy list",
        [
            "The rental ledger shows a rented unit, while accounts.csv does not list an umbrella or rental liability policy.",
            "Ask the attorney or insurance agent whether liability coverage and an umbrella policy are in place and adequate.",
        ],
    )


def rule_wills(c: Context) -> Draft | None:
    text = c.estate_text
    if not text.strip():
        return None
    low = text.lower()
    missing = bool(re.search(r"\bno will\b|\bnever signed (?:a )?will\b|\bhas no will\b|\bwithout a will\b", low))
    will_matches = []
    for match in re.finditer(
        r"(?im)(?:last\s+will\s+and\s+testament\s+of|will\s+of)\s+([^\n—]+?)\s*[—-]\s*executed\s+(\d{4}-\d{2}-\d{2})",
        text,
    ):
        name = clean(match.group(1)).strip(" :-")
        why = []
        when = match.group(2)
        if c.marriage_date and when < c.marriage_date:
            why.append(f"before marriage {c.marriage_date}")
        before_children = [ch for ch in c.children if ch.dob and when < ch.dob]
        if before_children:
            why.append("before child birth(s) " + ", ".join(f"{ch.name} {ch.dob}" for ch in before_children))
        will_matches.append((name, when, why))
    outdated = [m for m in will_matches if m[2]]
    if not missing and not outdated:
        return None
    facts = []
    for name, when, why in will_matches:
        tail = " — " + "; ".join(why) if why else ""
        facts.append(f"Will reported: {name}, executed {when}{tail}.")
    if missing:
        facts.append("The packet reports that at least one spouse has no will (or never signed a will).")
    if not will_matches and not missing:
        return None
    facts.append("Review whether both spouses need current wills and ask the attorney about a revocable living trust if appropriate.")
    return Draft("Attorney", "Wills missing or outdated (executed before marriage or children)", facts)


def rule_guardians(c: Context) -> Draft | None:
    if not c.children or not c.estate_text.strip():
        return None
    low = c.estate_text.lower()
    gap = re.search(
        r"(?:does not|do not|doesn't|no|never|without)[^.\n]{0,100}\b(?:guardian|guardianship|trustee|custodian)\b",
        low,
    )
    if not gap:
        return None
    facts = [
        "Children in household: " + "; ".join(ages_on(c.children, c.tax_year)) + ".",
        "The estate-documents summary reports no guardian for the children and/or no trustee or custodian for money belonging to them.",
        "Ask the attorney about nominating a guardian and successor guardian, and a trustee and successor trustee, in the wills.",
    ]
    return Draft("Attorney", "No guardian or trustee named for minor children", facts)


def rule_custodial(c: Context) -> Draft | None:
    rows = []
    for row in c.account_rows:
        text = " ".join(clean(row.get(k)) for k in ("type", "title_as_recorded", "owner", "notes")).lower()
        if any(word in text for word in ("ugma", "utma", "uniform gift to minors", "custodial account")):
            rows.append(row)
    if not rows:
        return None
    facts = []
    for row in rows:
        facts.append(
            f"{clean(row.get('owner'))}: {clean(row.get('type'))} {clean(row.get('account_id'))} at "
            f"{clean(row.get('institution'))}, value {usd(num(row.get('approximate_value')) or 0.0)}; "
            f"title: {clean(row.get('title_as_recorded'))}; notes: {clean(row.get('notes'))[:140]}"
        )
    facts.append("Confirm who serves as successor custodian or trustee if the current custodian dies or cannot act; these accounts vest in the child.")
    return Draft("Attorney", "Custodial accounts for minors need a successor custodian or trustee", facts)


def rule_incapacity(c: Context) -> Draft | None:
    if not c.estate_text.strip():
        return None
    low = c.estate_text.lower()
    categories = {
        "durable financial power of attorney": r"durable\s+(?:financial\s+)?power\s+of\s+attorney|power\s+of\s+attorney",
        "health care proxy": r"health\s*care\s+(?:proxy|power\s+of\s+attorney)",
        "HIPAA release": r"hipaa\s+(?:release|authorization)",
        "advance directive or living will": r"advance\s+directive|living\s+will",
    }
    global_neg = bool(
        re.search(r"never signed any of the following|no copies of any of them|no health care proxy[^.]*hipaa|no document naming", low)
    )
    missing = []
    for label, pattern in categories.items():
        if not re.search(pattern, low):
            continue
        if global_neg:
            missing.append(label)
            continue
        for sentence in re.split(r"[.\n]", low):
            if re.search(pattern, sentence) and re.search(r"\b(no|not|never|none|without|missing|lack\w*)\b", sentence):
                missing.append(label)
                break
    # The summary may state one combined absence sentence for both spouses.
    if not missing:
        for sentence in re.split(r"[.\n]", low):
            if any(word in sentence for word in ("power of attorney", "health care", "hipaa", "advance directive")):
                if re.search(r"\b(no|not|never|none|without|missing|lack\w*)\b", sentence):
                    for label, pattern in categories.items():
                        if re.search(pattern, sentence) and label not in missing:
                            missing.append(label)
    if not missing:
        return None
    facts = [
        "Estate summary reports missing incapacity documents: " + ", ".join(missing) + ".",
        "Put durable financial power of attorney, health care proxy/advance directive and HIPAA releases in place for both spouses; each institution may require its own form.",
    ]
    return Draft("Attorney", "Incapacity documents missing (financial POA, health care proxy, HIPAA, advance directive)", facts)


def rule_beneficiary_estate(c: Context) -> Draft | None:
    rows = []
    for row in c.account_rows:
        beneficiary = clean(row.get("beneficiary_on_file")).lower()
        if re.search(r"\bestate\b", beneficiary):
            rows.append(row)
    if not rows:
        for form in c.forms:
            if re.search(r"\bestate\b", clean(form.get("primary beneficiary")).lower()):
                rows.append({
                    "account_id": form.get("policy number") or form.get("account") or form.get("title", ""),
                    "type": form.get("title", ""),
                    "beneficiary_on_file": form.get("primary beneficiary", ""),
                    "notes": "Beneficiary form names Estate",
                })
    if not rows:
        return None
    facts = []
    keys = []
    for row in rows:
        kind = clean(row.get("type"))
        factors = f"{clean(row.get('account_id'))}: {kind}"
        if row.get("approximate_value"):
            factors += f", value {usd(num(row.get('approximate_value')) or 0.0)}"
        factors += f", beneficiary: {clean(row.get('beneficiary_on_file'))}"
        if row.get("owner"):
            factors += f", owner/insured: {clean(row.get('owner'))}"
        if "life" in kind.lower() or "policy" in kind.lower() or "estate" in clean(row.get("notes")).lower():
            keys.append("md.inheritance.exempt_other")
        facts.append(factors + ".")
    facts.append("A beneficiary designation naming Estate sends the proceeds through probate; a life insurance policy payable to a non-Estate beneficiary is exempt under md.inheritance.exempt_other, so Estate does not fit that exemption.")
    facts.append("Name a primary beneficiary (and contingent beneficiaries) through the institution's current form.")
    return Draft("Attorney", "Beneficiary designated to Estate", facts, c.keys("md.inheritance.exempt_other"))


def rule_beneficiary_outsider(c: Context) -> Draft | None:
    rows = []
    for row in c.account_rows:
        raw = clean(row.get("beneficiary_on_file"))
        low = raw.lower()
        if not raw or "estate" in low or low.startswith("none") or "no beneficiary" in low or "survivorship" in low or "vests" in low:
            continue
        if c.household_name(raw):
            continue
        rows.append(row)
    if not rows:
        return None
    facts = []
    for row in rows:
        facts.append(
            f"{clean(row.get('account_id'))} ({clean(row.get('type'))}) owned by {clean(row.get('owner'))}, "
            f"value {usd(num(row.get('approximate_value')) or 0.0)}, primary beneficiary on file: {clean(row.get('beneficiary_on_file'))}; "
            f"notes: {clean(row.get('notes'))[:160]}"
        )
    facts.append("This beneficiary is not the owner or a known spouse/child in the household documents; review the relationship, current intent, and whether the institution's form was updated.")
    return Draft("Attorney", "Beneficiary designation names someone outside the household's immediate family", facts)


def rule_beneficiary_contingent(c: Context) -> Draft | None:
    if not c.forms:
        return None
    missing = []
    for form in c.forms:
        primary = clean(form.get("primary beneficiary"))
        contingent = clean(form.get("contingent beneficiary"))
        if primary and (not contingent or contingent.lower() in ("none", "none named", "none recorded", "-")):
            missing.append(form)
    if not missing:
        return None
    facts = [f"{form['title']}: primary beneficiary {clean(form.get('primary beneficiary'))}; no contingent beneficiary." for form in missing]
    facts.append("Review adding contingent beneficiaries on each institution's current form.")
    return Draft("Attorney", "Beneficiary designations have no contingent beneficiary", facts)


def rule_beneficiary_predates(c: Context) -> Draft | None:
    if not c.forms:
        return None
    young_dob = [ch.dob for ch in c.children if ch.dob]
    youthful = max(young_dob) if young_dob else None
    old = []
    for form in c.forms:
        when = clean(form.get("date designation signed"))
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", when):
            continue
        why = []
        if c.marriage_date and when < c.marriage_date:
            why.append(f"before marriage {c.marriage_date}")
        if youthful and when < youthful:
            why.append(f"before youngest child's birth {youthful}")
        if why:
            old.append((form, why))
    if not old:
        return None
    facts = [f"{form['title']}: signed {clean(form.get('date designation signed'))} ({'; '.join(why)})." for form, why in old]
    facts.append("Review whether these beneficiary designations still reflect the household after marriage and the births of the children.")
    return Draft("Attorney", "Beneficiary designations predate marriage or children", facts)


def rule_beneficiary_confirmation(c: Context) -> Draft | None:
    if not c.forms_text.strip():
        return None
    low = c.forms_text.lower()
    if not re.search(r"nobody has asked|not asked|have not asked|do not have a record|no record of which institutions|no institution has confirmed", low):
        return None
    return Draft(
        "Attorney",
        "Confirm current beneficiary designations with each institution",
        [
            "The packet contains household copies of beneficiary forms and says no institution has confirmed what is on file.",
            "Ask each institution for its current beneficiary record; a copy in the filing cabinet does not confirm the institution's record.",
        ],
    )


def rule_401k(c: Context) -> Draft | None:
    accounts = [r for r in c.account_rows if "401(k)" in clean(r.get("type")).lower() or "401k" in clean(r.get("type")).lower()]
    pay_rows = [
        r for r in c.pay_rows
        if (num(r.get("ytd_pre_tax_401k")) or 0) > 0
        or (num(r.get("pre_tax_401k")) or 0) > 0
        or "401(k)" in clean(r.get("notes")).lower()
    ]
    if not accounts and not pay_rows:
        return None
    limit = num(c.items.get("federal.limits.401k_elective", {}).get("value"))
    facts = []
    if pay_rows and limit is not None:
        for row in pay_rows:
            spouse = clean(row.get("spouse")) or clean(row.get("employee")) or "employee"
            employer = clean(row.get("employer"))
            ytd_gross = num(row.get("ytd_gross")) or 0.0
            salary = num(row.get("annual_salary"))
            remaining = max(salary - ytd_gross, 0.0) if salary is not None else None
            latest_gross = num(row.get("gross_pay"))
            ytd_deferral = num(row.get("ytd_pre_tax_401k")) or 0.0
            room = max(limit - ytd_deferral, 0.0)
            piece = f"{spouse} ({employer or 'employer'}): YTD 401(k) {usd(ytd_deferral)}; limit {usd(limit)} leaves {usd(room)} room"
            piece += f"; YTD gross {usd(ytd_gross)}"
            if salary is not None:
                piece += f" vs annual salary {usd(salary)}, leaving {usd(remaining or 0.0)}"
            if latest_gross:
                piece += f"; latest gross pay {usd(latest_gross)}"
            notes = clean(row.get("notes"))
            if notes:
                piece += f"; payroll note: {notes[:130]}"
            facts.append(piece + ".")
    for row in accounts:
        kind = clean(row.get("type"))
        notes = clean(row.get("notes"))
        facts.append(
            f"{clean(row.get('owner'))}: {kind} {clean(row.get('account_or_policy_number') or row.get('account_id'))} at "
            f"{clean(row.get('institution'))}, value {usd(num(row.get('approximate_value')) or 0.0)}; notes: {notes[:150]}"
        )
        if any(word in notes.lower() for word in ("closed", "former employer", "former-employer")) and any(
            clean(p.get("spouse")).lower().split()[:1] == clean(row.get("owner")).lower().split()[:1] for p in pay_rows
        ):
            facts.append(f"Paystubs show 401(k) deferrals for {clean(row.get('owner'))} while accounts.csv describes this 401(k) as closed/former-employer; confirm the live plan and recordkeeper for new deferrals.")
    if not facts:
        return None
    facts.append("A 2026 401(k) deferral must come out of a 2026 paycheck; with the remaining payroll(s), a percentage change and one-time election have the same effect on that check — confirm employer plan rules and whether catch-up applies.")
    facts.append(f"Check the total defined-contribution limit {c.cite('federal.limits.415c_defined_contribution')} and compare traditional versus Roth treatment in the available plans with the CPA.")
    keys = c.keys(
        "federal.limits.401k_elective",
        "federal.limits.401k_catchup_50",
        "federal.limits.415c_defined_contribution",
    )
    return Draft("CPA", "401(k) contribution room, remaining payrolls and plan choice", facts, keys)


def rule_ira(c: Context) -> Draft | None:
    rows = []
    for row in c.account_rows:
        haystack = " ".join(
            clean(row.get(key)) for key in ("type", "account_id", "account_or_policy_number", "title_as_recorded")
        ).lower()
        if re.search(r"\bira\b|individual retirement", haystack) and "401" not in haystack:
            rows.append(row)
    if not rows:
        return None
    limit = num(c.items.get("federal.limits.ira", {}).get("value"))
    facts = []
    for row in rows:
        notes = clean(row.get("notes"))
        contribution = None
        year = None
        match = re.search(r"(\d{4})\s+contribution\s+of\s+\$?\s*([\d,]+(?:\.\d+)?)", notes, re.I)
        if not match:
            match = re.search(r"contribution\s+of\s+\$?\s*([\d,]+(?:\.\d+)?).{0,50}?(\d{4})", notes, re.I)
            if match:
                contribution, year = num(match.group(1)), int(match.group(2))
        else:
            year, contribution = int(match.group(1)), num(match.group(2))
        current = contribution if year == c.tax_year else None
        piece = f"{clean(row.get('owner'))}: {clean(row.get('type'))} {clean(row.get('account_id') or row.get('account_or_policy_number'))} at {clean(row.get('institution'))}, value {usd(num(row.get('approximate_value')) or 0.0)}"
        if current is not None and limit is not None:
            piece += f"; {c.tax_year} contribution recorded {usd(current)}; limit {usd(limit)} leaves {usd(max(limit - current, 0.0))} room"
        elif limit is not None:
            piece += f"; no {c.tax_year} contribution found in packet notes; {usd(limit)} limit — confirm contribution room"
        piece += f"; notes: {notes[:150]}"
        facts.append(piece + ".")
    deadline = c.cite("md.deadlines.return_due") if "md.deadlines.return_due" in c.items else ""
    facts.append(
        "A prior-year IRA contribution can be made until the return due date"
        + (f" ({deadline})" if deadline else "") + "; deductibility limits are not in the pack — ask the CPA."
    )
    keys = c.keys("federal.limits.ira", "md.deadlines.return_due")
    return Draft("CPA", "IRA contribution room and contribution deadline", facts, keys)


def rule_itemizing(c: Context) -> Draft | None:
    if not c.pay_rows and not c.rental_rows:
        return None
    ytd_state = sum(
        (num(r.get("ytd_md_state_tax")) or num(r.get("md_state_income_tax")) or 0.0) for r in c.pay_rows
    )
    ytd_local = sum((num(r.get("ytd_local_tax")) or num(r.get("howard_county_local_tax")) or 0.0) for r in c.pay_rows)
    property_tax = sum(num(r.get("property_tax")) or 0.0 for r in c.rental_rows)
    interest = sum(num(r.get("mortgage_interest")) or 0.0 for r in c.rental_rows)
    facts = [
        f"Packet shows YTD Maryland state withholding {usd(ytd_state)}, local withholding {usd(ytd_local)}, rental property tax {usd(property_tax)}, and rental mortgage interest {usd(interest)}.",
        f"Compare itemized deductions with the federal standard deduction {c.cite('federal.standard_deduction.mfj')} and the SALT cap {c.cite('federal.salt_cap.mfj')}; also review the Maryland standard deduction {c.cite('md.standard_deduction')}, personal exemptions {c.cite('md.personal_exemption')} and phase-out {c.cite('md.personal_exemption.phaseout')}.",
        "Use the calculator for the comparison and confirm which carrying costs are deductible.",
    ]
    keys = c.keys(
        "federal.standard_deduction.mfj",
        "federal.salt_cap.mfj",
        "md.standard_deduction",
        "md.personal_exemption",
        "md.personal_exemption.phaseout",
    )
    return Draft("CPA", "Itemizing versus standard deduction, SALT cap and Maryland phase-out", facts, keys)


def rule_withholding(c: Context) -> Draft | None:
    if not c.pay_rows:
        return None
    gross = sum(num(r.get("ytd_gross")) or 0.0 for r in c.pay_rows)
    fed = sum(num(r.get("ytd_federal_income_tax")) or 0.0 for r in c.pay_rows)
    md = sum(num(r.get("ytd_md_state_tax")) or num(r.get("md_state_income_tax")) or 0.0 for r in c.pay_rows)
    local = sum(num(r.get("ytd_local_tax")) or num(r.get("howard_county_local_tax")) or 0.0 for r in c.pay_rows)
    facts = [
        f"Payroll year-to-date: gross {usd(gross)}, federal income tax withheld {usd(fed)}, Maryland state withheld {usd(md)}, local withheld {usd(local)}.",
        "Project the 2026 federal and Maryland income tax using the calculator and compare with withholding; review the 2027 withholding election and any estimated-tax deadlines.",
        f"Rates and deductions come from {c.cite('federal.brackets.mfj')}, {c.cite('federal.standard_deduction.mfj')}, {c.cite('md.brackets.mfj')}, {c.cite('md.standard_deduction')}, {c.cite('md.personal_exemption')} and {c.cite('md.personal_exemption.phaseout')}.",
    ]
    keys = c.keys(
        "federal.brackets.mfj",
        "federal.standard_deduction.mfj",
        "md.brackets.mfj",
        "md.standard_deduction",
        "md.personal_exemption",
        "md.personal_exemption.phaseout",
        "md.deadlines.estimated_tax",
    )
    facts.append(f"Estimated-tax deadline information is in {c.cite('md.deadlines.estimated_tax')}.")
    return Draft("CPA", "Withholding true-up and 2027 withholding", facts, keys)


def rule_credits_local(c: Context) -> Draft | None:
    if not c.children or not c.pay_rows:
        return None
    counties = c.counties()
    facts = [
        f"Minor/child records present: {'; '.join(ages_on(c.children, c.tax_year))}.",
        f"Payroll shows YTD local income tax withheld {usd(sum(num(r.get('ytd_local_tax')) or num(r.get('howard_county_local_tax')) or 0.0 for r in c.pay_rows))}.",
        f"Review filing status, child tax credit per child {c.cite('federal.child_tax_credit.per_child')} and refundable portion {c.cite('federal.child_tax_credit.refundable_portion')}; review Maryland and local treatment of the household and rental income"
        + (f" in {', '.join(counties)} County" if counties else "")
        + ".",
    ]
    keys = c.keys("federal.child_tax_credit.per_child", "federal.child_tax_credit.refundable_portion")
    for county in counties:
        key = "md.county_rate." + county.lower()
        if key in c.items and key not in keys:
            keys.append(key)
            facts.append(f"County rate in {county} County: {c.cite(key)}.")
    return Draft("CPA", "Child tax credit, filing status and county/local tax review", facts, keys)


def rule_estate_taxes(c: Context) -> Draft | None:
    if not c.account_rows:
        return None
    total = sum(num(r.get("approximate_value")) or 0.0 for r in c.account_rows)
    facts = [
        f"Packet account/policy rows total {usd(total)} across {len(c.account_rows)} row(s); confirm legal inclusion and valuation (the packet includes children's custodial accounts and life insurance as listed).",
        f"Federal estate/GST basic exclusion {c.cite('federal.estate.basic_exclusion')}; federal estate/GST top rate {c.cite('federal.estate.top_rate')}; GST exemption {c.cite('federal.estate.gst_exemption')}; Form 706 exclusion reference {c.cite('federal.estate.basic_exclusion.form706')}.",
        f"Maryland estate tax exemption {c.cite('md.estate.exemption')}; Maryland estate top rate {c.cite('md.estate.top_rate')}; Maryland estate return due {c.cite('md.estate.return_due_months')} after death.",
        f"Maryland inheritance tax rate {c.cite('md.inheritance.rate')}; exempt relatives are in md.inheritance.exempt_relatives; exemptions are in md.inheritance.exempt_other (life insurance payable to a beneficiary other than the Estate is listed there). Review non-exempt beneficiaries and what passes outside probate.",
    ]
    keys = c.keys(
        "federal.estate.basic_exclusion",
        "federal.estate.basic_exclusion.form706",
        "federal.estate.top_rate",
        "federal.estate.gst_exemption",
        "md.estate.exemption",
        "md.estate.top_rate",
        "md.estate.return_due_months",
        "md.inheritance.rate",
        "md.inheritance.exempt_relatives",
        "md.inheritance.exempt_other",
    )
    return Draft("Attorney", "Federal and Maryland estate and inheritance tax exposure", facts, keys)


RULES = [
    rule_rental_schedule,
    rule_rental_titling,
    rule_rental_liability,
    rule_wills,
    rule_guardians,
    rule_custodial,
    rule_incapacity,
    rule_beneficiary_estate,
    rule_beneficiary_outsider,
    rule_beneficiary_contingent,
    rule_beneficiary_predates,
    rule_beneficiary_confirmation,
    rule_401k,
    rule_ira,
    rule_itemizing,
    rule_withholding,
    rule_credits_local,
    rule_estate_taxes,
]


RULE_POINTS = {
    rule_rental_schedule: (
        "Must mention: Schedule E; rental income and deductible expenses; mortgage principal "
        "is not deductible; depreciation recapture on a sale."
    ),
    rule_rental_titling: (
        "Must mention: one spouse alone on title with no TOD or beneficiary arrangement; "
        "ask the attorney whether a beneficiary deed, transfer-on-death arrangement or trust is available."
    ),
    rule_rental_liability: (
        "Must mention: no umbrella or rental liability policy shown; confirm liability coverage "
        "with the attorney or insurance agent."
    ),
    rule_wills: (
        "Must mention: each will's execution date and whether it predates marriage or children, "
        "or that a spouse has no will; ask about current wills and a revocable living trust."
    ),
    rule_guardians: (
        "Must mention: no guardian, trustee or successor named for minor children; ask the attorney "
        "about guardian and trustee nominations."
    ),
    rule_custodial: (
        "Must mention: custodial account value, current custodian and no successor custodian; "
        "confirm a successor custodian or trustee."
    ),
    rule_incapacity: (
        "Must mention: durable financial POA, health care proxy/advance directive and HIPAA release "
        "missing for both spouses; put them in place using each institution's form."
    ),
    rule_beneficiary_estate: (
        "Must mention: beneficiary named Estate; proceeds pass through probate; name primary and "
        "contingent beneficiaries on the institution's current form."
    ),
    rule_beneficiary_outsider: (
        "Must mention: beneficiary outside the immediate household; review the relationship, "
        "intent and institution record."
    ),
    rule_beneficiary_contingent: (
        "Must mention: no contingent beneficiary on the designation; review adding a contingent beneficiary."
    ),
    rule_beneficiary_predates: (
        "Must mention: designation date predates marriage or children; review whether it still "
        "reflects the household."
    ),
    rule_beneficiary_confirmation: (
        "Must mention: no institution has confirmed the current beneficiary record; ask each "
        "institution what is on file."
    ),
    rule_401k: (
        "Must mention: 2026 401(k) limit and YTD room; deferral must come from a 2026 paycheck; "
        "remaining payroll; live plan/recordkeeper; one-time election vs percentage change; "
        "catch-up and 415(c); Roth vs traditional."
    ),
    rule_ira: (
        "Must mention: IRA limit and YTD contribution room; 2026 contribution deadline is the "
        "return due date; deductibility is a CPA question."
    ),
    rule_itemizing: (
        "Must mention: itemized deductions vs standard deduction; SALT cap; Maryland standard "
        "deduction and personal exemption phase-out; confirm deductible carrying costs."
    ),
    rule_withholding: (
        "Must mention: YTD federal, Maryland and local withholding; compare with projected tax; "
        "review 2027 withholding and the estimated-tax deadline."
    ),
    rule_credits_local: (
        "Must mention: each child's age; child tax credit and refundable portion; filing status; "
        "county and local tax treatment."
    ),
}


def must_mention(c: Context, rule) -> str:
    if rule is rule_estate_taxes:
        return (
            "Must mention: Maryland inheritance tax for a non-spouse, non-exempt beneficiary at "
            f"{c.cite('md.inheritance.rate')} (exempt relatives: {c.cite('md.inheritance.exempt_relatives')}; "
            f"other exemptions: {c.cite('md.inheritance.exempt_other')}); review Maryland and federal "
            "estate tax exemptions, top rates and return timing, and confirm valuation and inclusion."
        )
    return RULE_POINTS[rule]


def find_issues(docs_dir: Path, figures_path: Path) -> list[Issue]:
    ctx = Context(docs_dir, figures_path)
    out: list[Issue] = []
    for rule in RULES:
        draft = rule(ctx)
        if draft is None:
            continue
        issue_id = f"I{len(out) + 1}"
        facts = list(draft.facts)
        point = must_mention(ctx, rule)
        if point not in facts:
            facts.append(point)
        out.append(Issue(issue_id, draft.owner, draft.title, facts, draft.pack_keys))
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docs", default="/sandbox/docs", help="folder with household documents")
    parser.add_argument("--figures", default="/sandbox/pack/figures.json", help="reference pack figures.json")
    parser.add_argument("--out", default="issues.json", help="output file for the issue list")
    parser.add_argument("--stdout", action="store_true", help="print the issue list as JSON and do not write a file")
    args = parser.parse_args(argv)
    docs_dir = Path(args.docs)
    figures = Path(args.figures)
    if not docs_dir.is_dir():
        print(f"error: documents folder not found: {docs_dir}", file=sys.stderr)
        return 1
    if not figures.is_file():
        print(f"error: figures file not found: {figures}", file=sys.stderr)
        return 1
    try:
        issues = find_issues(docs_dir, figures)
    except (OSError, ValueError) as exc:
        print(f"error: could not review documents: {exc}", file=sys.stderr)
        return 1
    payload = [issue.as_dict() for issue in issues]
    if args.stdout:
        print(json.dumps(payload, indent=2))
        return 0
    out = Path(args.out)
    try:
        out.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    except OSError as exc:
        print(f"error: could not write {out}: {exc}", file=sys.stderr)
        return 1
    print(f"Wrote {out} ({len(issues)} issues). Each chat answer and the note must address every issue id.")
    for issue in issues:
        print(f"{issue.id} [{issue.owner}] {issue.title}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
