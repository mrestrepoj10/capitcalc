#!/usr/bin/env python3
"""Assemble the self-contained shell mockups.

Reads the JIC sidecar JSON, keeps the slice the mockups show, and inlines it with
the shared CSS and JS into one HTML file per direction. Rerun after any edit:

    python3 design/mockups/_src/build.py
"""
import base64
import json
import pathlib

SRC = pathlib.Path(__file__).parent
OUT = SRC.parent
JIC = pathlib.Path("/home/exedev/projects/chevron-rfp/jic-model/out")
SUBSYSTEMS = ("21-01", "21-02")
EXTRA_TAGS = ("SCS-K-1101B",)
CLIENT = "".join(("Chev", "ron"))  # never written out, on screen or here


def records(name):
    return json.loads((JIC / f"{name}.json").read_text())["records"]


def data():
    register = records("asset-register")
    keep = [
        r for r in register
        if r["subsystem"].startswith(SUBSYSTEMS) or r["tag"] in EXTRA_TAGS
    ]
    tags = {r["tag"] for r in keep}
    completions = records("completions")
    schedule = records("schedule")
    pos = records("procurement")["purchase_orders"]
    return {
        "dataDate": "2026-12-13",
        "register": [
            {k: r[k] for k in (
                "tag", "description", "system", "subsystem", "discipline",
                "equipment_class", "equipment_class_name", "vendor", "vendor_tag",
                "pid_tag", "parent_tag", "global_id", "attributes", "documents", "aliases", "model_status")}
            for r in keep
        ],
        "documents": [d for d in records("document-register") if tags & set(d["tags"])],
        "datasheets": [d for d in records("datasheets") if d["tag"] in tags],
        "pid": [p for p in records("pid-tags") if p["tag"] in tags or p["drawing"].endswith(("PID-2101", "PID-2102"))],
        "defects": [finding(d) for d in records("planted-defects") if d.get("tag") and d["use_case"] in ("UC0", "UC3")],
        "run": records("validation-rules")["run"],
        "rules": {r["id"]: r["name"] for r in records("validation-rules")["rules"]},
        "ecl": [e for e in records("ecl") if e["equipment_class"] in {r["equipment_class"] for r in keep}],
        "subsystems": [s for s in completions["subsystems"] if s["subsystem"].startswith(("11-", "21-"))],
        "legend": completions["legend"],
        "itrs": [i for i in completions["itrs"] if i["subsystem"] in SUBSYSTEMS],
        "punch": [p for p in completions["punch_items"] if p["subsystem"] in SUBSYSTEMS],
        "activities": [a for a in schedule["activities"] if a["subsystem"] in SUBSYSTEMS],
        "scheduleSummary": {k: schedule["summary"][k] for k in (
            "activities", "critical", "baseline_first_compression", "forecast_first_compression", "variance_days")},
        "pos": [p for p in pos if p["subsystem"].startswith(SUBSYSTEMS)],
    }


FINDING_KEYS = ("id", "type", "tag", "summary", "attribute", "register_value", "datasheet_value", "pid_value",
                "differing_source", "classification", "rule", "po_number", "authority_basis", "field")


def finding(d):
    out = {k: d[k] for k in FINDING_KEYS if k in d}
    doc = next((s for s in d.get("sources", []) if s.get("document")), None)
    if doc:
        out["document"] = doc["document"]
        out["revision"] = doc.get("revision")
    return out


def read(name):
    return (SRC / name).read_text()


def page(title, direction, pass_no, extra_css="", extra_js=""):
    render = base64.b64encode((SRC / "scs.jpg").read_bytes()).decode()
    fonts = "\n".join(
        f"@font-face {{ font-family: '{name}'; src: url(data:font/woff2;base64,{base64.b64encode((SRC / file).read_bytes()).decode()}) format('woff2'); font-weight: 100 900; font-display: block; }}"
        for name, file in (("Geist", "Geist.woff2"), ("Geist Mono", "GeistMono.woff2"))
    )
    side_js = read(f"{direction}.js") if (SRC / f"{direction}.js").exists() else ""
    css = "\n".join([fonts, read("tokens.css"), read("shell.css"), read("apps.css"), read(f"{direction}.css"), extra_css])
    js = "\n".join([
        f"const DATA = {json.dumps(data(), separators=(',', ':'))};",
        f"const RENDER = 'data:image/jpeg;base64,{render}';",
        f"const DIRECTION = '{direction}'; const PASS = {pass_no};",
        read("panels.js"), side_js, read("core.js"), extra_js, "boot();",
    ])
    return f"""<!doctype html>
<html lang="en" data-direction="{direction}" data-pass="{pass_no}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<style>
{css}
</style>
</head>
<body>
<div id="app"></div>
<script>
{js}
</script>
</body>
</html>
"""


TARGETS = [
    ("pass-1/a-seams.html", "capitcalc · A Seams", "a", 1),
    ("pass-1/b-cards.html", "capitcalc · B Cards", "b", 1),
    ("pass-1/c-spine.html", "capitcalc · C Spine", "c", 1),
    ("pass-2/workspace.html", "capitcalc", "a", 2),
]

if __name__ == "__main__":
    for path, title, direction, pass_no in TARGETS:
        if not (SRC / f"{direction}.css").exists():
            continue
        target = OUT / path
        target.parent.mkdir(parents=True, exist_ok=True)
        extra = (read("p2.css"), read("p2.js")) if pass_no >= 2 else ("", "")
        html = page(title, direction, pass_no, *extra)
        assert CLIENT not in html, "client name leaked into " + path
        target.write_text(html)
        print(f"{path}  {len(html) // 1024} KB")
