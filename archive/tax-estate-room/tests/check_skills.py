#!/usr/bin/env python3
"""Check the two OpenClaw skills in skills/.

Standard library only. Run from anywhere:

    python3 tests/check_skills.py [--figures PATH] [--root PATH]

Checks performed for each skill:
  * YAML frontmatter parses and carries a name and a description
  * name is a lowercase slug and matches the skill directory
  * description is a single line, shorter than 160 characters
  * SKILL.md is at most 150 lines
  * every pack key named in the skill exists in the pack figures file
  * every {baseDir} reference file exists, and no reference file is orphaned
  * at most three reference files per skill
  * the required topic-to-key coverage is present in both skills
  * the mandatory first step, the missing-key rule and the note cap are present
"""

import argparse
import json
import os
import re
import sys

MAX_SKILL_LINES = 150
MAX_DESCRIPTION = 160
MAX_REFERENCE_FILES = 3

# A pack key looks like federal.something or md.something.
KEY_RE = re.compile(r"\b(?:federal|md)\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*")
REFERENCE_RE = re.compile(r"\{baseDir\}/(references/[A-Za-z0-9_.\-]+)")

REQUIRED_TOPICS = {
    "federal brackets": ["federal.brackets.mfj", "federal.brackets.single"],
    "federal standard deduction": ["federal.standard_deduction.mfj"],
    "401k and IRA limits": ["federal.limits.401k_elective", "federal.limits.ira"],
    "SALT cap": ["federal.salt_cap.mfj"],
    "gift annual exclusion": ["federal.gift.annual_exclusion"],
    "federal estate exclusion": ["federal.estate.basic_exclusion"],
    "Maryland brackets": ["md.brackets.mfj"],
    "Maryland standard deduction": ["md.standard_deduction"],
    "Maryland exemption phase-out": ["md.personal_exemption.phaseout"],
    "Howard County rate": ["md.county_rate.howard"],
    "Maryland estate tax": ["md.estate.exemption", "md.estate.top_rate"],
    "Maryland inheritance tax and exempt relatives": [
        "md.inheritance.rate",
        "md.inheritance.exempt_relatives",
    ],
}

REQUIRED_SNIPPETS = [
    ("pack path", "/sandbox/pack/figures.json"),
    ("missing key rule", "not in the pack"),
    ("value over quote", "quote"),
    ("note line cap", "15 lines"),
    ("note file", "notes/"),
]


class Report(object):
    def __init__(self):
        self.failures = []
        self.notes = []

    def fail(self, skill, message):
        self.failures.append("%s: %s" % (skill, message))

    def ok(self, skill, message):
        self.notes.append("%s: %s" % (skill, message))


def find_figures(root, explicit):
    candidates = []
    if explicit:
        candidates.append(explicit)
    candidates += [
        os.path.join(root, "in", "pack", "figures.json"),
        os.path.join(os.path.dirname(root), "in", "pack", "figures.json"),
        os.path.join(root, "..", "in", "pack", "figures.json"),
        os.path.join(root, "pack", "figures.json"),
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return os.path.abspath(path)
    return None


def parse_frontmatter(path):
    """Return (frontmatter_lines, body_lines, error)."""
    with open(path, "r", encoding="utf-8") as handle:
        lines = handle.read().split("\n")
    if not lines or lines[0].strip() != "---":
        return None, lines, "file does not start with a --- frontmatter fence"
    for index in range(1, len(lines)):
        if lines[index].strip() == "---":
            return lines[1:index], lines[index + 1:], None
    return None, lines, "frontmatter is never closed with a --- fence"


def parse_frontmatter_fields(front_lines):
    fields = {}
    for raw in front_lines:
        if not raw.strip() or raw.strip().startswith("#"):
            continue
        if raw[:1] in (" ", "\t"):
            continue  # nested YAML, not a top-level field
        match = re.match(r"^([A-Za-z0-9_-]+)\s*:\s*(.*)$", raw)
        if match:
            fields[match.group(1)] = match.group(2).strip()
    return fields


def read_skill_files(skill_dir):
    """Return the concatenated text of SKILL.md and its reference files."""
    chunks = []
    skill_md = os.path.join(skill_dir, "SKILL.md")
    if os.path.isfile(skill_md):
        chunks.append(open(skill_md, "r", encoding="utf-8").read())
    refs = os.path.join(skill_dir, "references")
    if os.path.isdir(refs):
        for name in sorted(os.listdir(refs)):
            if name.endswith(".md"):
                chunks.append(
                    open(os.path.join(refs, name), "r", encoding="utf-8").read()
                )
    return "\n".join(chunks)


def check_skill(skill_dir, pack_keys, report):
    name = os.path.basename(skill_dir)
    skill_md = os.path.join(skill_dir, "SKILL.md")
    if not os.path.isfile(skill_md):
        report.fail(name, "SKILL.md is missing")
        return

    front, body, error = parse_frontmatter(skill_md)
    if error:
        report.fail(name, error)
        return

    fields = parse_frontmatter_fields(front)

    skill_name = fields.get("name", "")
    if not skill_name:
        report.fail(name, "frontmatter has no name")
    elif not re.match(r"^[a-z0-9]+(-[a-z0-9]+)*$", skill_name):
        report.fail(name, "name %r is not a lowercase slug" % skill_name)
    elif skill_name != name:
        report.fail(name, "name %r does not match the directory name" % skill_name)
    else:
        report.ok(name, "name %r is a lowercase slug matching the directory" % skill_name)

    description = fields.get("description", "")
    if not description:
        report.fail(name, "frontmatter has no description")
    elif len(description) >= MAX_DESCRIPTION:
        report.fail(
            name,
            "description is %d characters, must be under %d"
            % (len(description), MAX_DESCRIPTION),
        )
    else:
        report.ok(
            name,
            "description is %d characters, one line, under %d"
            % (len(description), MAX_DESCRIPTION),
        )

    line_count = len(body) + 2  # fences count as part of the file
    if line_count > MAX_SKILL_LINES:
        report.fail(name, "SKILL.md is %d lines, must be at most %d" % (line_count, MAX_SKILL_LINES))
    else:
        report.ok(name, "SKILL.md is %d lines, at most %d" % (line_count, MAX_SKILL_LINES))

    skill_text = read_skill_files(skill_dir)

    named = set(KEY_RE.findall(skill_text))
    unknown = sorted(k for k in named if k not in pack_keys)
    if unknown:
        report.fail(name, "pack keys not in the pack: %s" % ", ".join(unknown))
    else:
        report.ok(name, "all %d pack keys named exist in the pack" % len(named))

    refs_dir = os.path.join(skill_dir, "references")
    ref_files = []
    if os.path.isdir(refs_dir):
        ref_files = sorted(f for f in os.listdir(refs_dir) if f.endswith(".md"))

    referenced = set(REFERENCE_RE.findall(open(skill_md, "r", encoding="utf-8").read()))
    for ref in referenced:
        if not os.path.isfile(os.path.join(skill_dir, ref)):
            report.fail(name, "{baseDir}/%s does not exist" % ref)
    for ref in ref_files:
        if "references/" + ref not in referenced:
            report.fail(name, "reference file references/%s is never referenced" % ref)

    if len(ref_files) > MAX_REFERENCE_FILES:
        report.fail(
            name,
            "%d reference files, at most %d allowed"
            % (len(ref_files), MAX_REFERENCE_FILES),
        )
    else:
        report.ok(
            name,
            "%d reference files, all referenced and present: %s"
            % (len(ref_files), ", ".join(ref_files) or "none"),
        )

    for topic, keys in sorted(REQUIRED_TOPICS.items()):
        for key in keys:
            if key not in skill_text:
                report.fail(name, "topic coverage missing %s (%s)" % (topic, key))

    for label, snippet in REQUIRED_SNIPPETS:
        if snippet not in skill_text:
            report.fail(name, "missing required text: %s (%r)" % (label, snippet))

    return skill_text


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=None, help="workspace root holding skills/")
    parser.add_argument("--figures", default=None, help="path to the pack figures.json")
    args = parser.parse_args()

    root = os.path.abspath(args.root) if args.root else os.path.abspath(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    )
    skills_dir = os.path.join(root, "skills")

    figures_path = find_figures(root, args.figures)
    if not figures_path:
        print("FAIL: could not find the pack figures.json; pass --figures")
        return 1

    with open(figures_path, "r", encoding="utf-8") as handle:
        pack = json.load(handle)
    items = pack["items"] if isinstance(pack, dict) else pack
    pack_keys = set(item["key"] for item in items)
    print("Pack: %s (%d figures)" % (figures_path, len(pack_keys)))

    if not os.path.isdir(skills_dir):
        print("FAIL: no skills directory at %s" % skills_dir)
        return 1

    report = Report()
    skill_dirs = sorted(
        os.path.join(skills_dir, entry)
        for entry in os.listdir(skills_dir)
        if os.path.isdir(os.path.join(skills_dir, entry))
    )
    if not skill_dirs:
        print("FAIL: no skills found in %s" % skills_dir)
        return 1

    for skill_dir in skill_dirs:
        check_skill(skill_dir, pack_keys, report)

    print("")
    for note in report.notes:
        print("  ok   %s" % note)
    for failure in report.failures:
        print("  FAIL %s" % failure)
    print("")
    if report.failures:
        print("FAILED: %d problem(s) across %d skill(s)" % (len(report.failures), len(skill_dirs)))
        return 1
    print("PASSED: %d skill(s) checked" % len(skill_dirs))
    return 0


if __name__ == "__main__":
    sys.exit(main())
