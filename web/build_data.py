"""Build the data of the website from the repository's outputs.

Reads the replication output (output/), the extension results (results/) and the shared texts and settings
(web/shared/), and writes the same files into the data/ folder of both apps:

    web/pages/data/          GitHub Pages (static)
    web/streamlit_app/data/  Streamlit

and the files of the background dot map into the Streamlit component web/streamlit_app/bgmap/ (bgmap.js, bgmap.css and
world_dots.json copied from web/pages/assets/, plus data.json with the few columns the map needs).

All parsing happens here, so the apps only read small, ready-to-use files.
Run from anywhere:  python3 web/build_data.py
"""
import csv
import html
import itertools
import json
import re
import shutil
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent
ROOT = WEB.parent
SHARED = WEB / "shared"
TARGETS = [WEB / "pages" / "data", WEB / "streamlit_app" / "data"]
BGMAP = WEB / "streamlit_app" / "bgmap"           # Streamlit component that shows the background map of the static site
BGMAP_FILES = ["bgmap.js", "bgmap.css", "world_dots.json"]
EXPECTED = WEB / "tests" / "expected_live.json"   # Python results the JavaScript estimator must reproduce

sys.path.insert(0, str(WEB / "streamlit_app"))
import estimator  # noqa: E402  (the live regressions of both apps; checked below against the notebook)

FIG1_EXCLUDED = {"FRA", "GBR", "CHN", "KOR", "THA", "SUR"}   # as in replication.R: Figure 1 shows 75 countries
PANEL_OPTS = {"A. Base sample": {"sample": "base", "oil": False},
              "B. Base + Middle East": {"sample": "extended", "oil": False},
              "C. Base + Middle East + oil dummy": {"sample": "extended", "oil": True}}

# AJR (2001), Table 4, Panel A: published 2SLS coefficients, columns 1-9 (shown next to our replication).
AJR_PUBLISHED = ["0.94", "1.00", "1.28", "1.21", "0.58", "0.58", "0.98", "1.10", "0.98"]
TABLE1_GROUPS = [("Base sample", 2), ("No Neo-Europes", 2), ("No Africa", 2), ("Continents", 2), ("Output/worker", 1)]
PANELS = {"A": "Panel A: Two-stage least squares",
          "B": "Panel B: First stage for protection against expropriation",
          "C": "Panel C: Ordinary least squares"}
COEF = re.compile(r"^(-?\d+\.\d+)(\**)\s*\((-?\d+\.\d+)\)$")      # e.g. "0.94*** (0.16)"
TTEST = re.compile(r"^(-?\d+\.\d+)\s*\(p\s*[=<]\s*([\d.]+)\)$")    # e.g. "-2.09 (p = 0.04)"
CRIT = 2.00                                                      # two-sided 5% critical value used in the report


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.reader(f))


def esc(s):
    return html.escape(str(s))


def num(s):
    return f"{float(s):.2f}".replace("-", "−")


def minus(s):
    return str(s).replace("-", "−")


def split_coef(cell):
    """'0.94 (0.16)' -> ('0.94', '(0.16)'); '' -> ('', '')."""
    cell = cell.strip()
    if not cell:
        return "", ""
    m = re.match(r"^(-?\d+\.\d+)\s*\((-?\d+\.\d+)\)$", cell)
    return (minus(m.group(1)), f"({m.group(2)})") if m else (minus(cell), "")


def row(label, cells, cls=""):
    cls_attr = f' class="{cls}"' if cls else ""
    return f"<tr{cls_attr}><th scope=\"row\">{label}</th>" + "".join(f"<td>{c}</td>" for c in cells) + "</tr>"


# ---------------------------------------------------------------- Table 1: replication of AJR Table 4 (R output)
def build_table1():
    panels = {}
    for p in PANELS:
        rows = read_csv(ROOT / "output" / f"table4_panel_{p}_R.csv")
        assert rows[0][1:] == [str(i) for i in range(1, 10)], rows[0]
        panels[p] = {r[0]: r[1:] for r in rows[1:]}
    a = panels["A"]["Protection against expropriation"]
    assert a[0] == "0.94 (0.16)", a[0]
    assert panels["B"]["Log settler mortality"][0] == "-0.61 (0.13)"
    assert panels["C"]["Protection against expropriation"][0] == "0.52 (0.06)"

    head = ["<thead><tr><th></th>" + "".join(f'<th class="group" colspan="{n}">{g}</th>' for g, n in TABLE1_GROUPS) + "</tr>",
            "<tr><th></th>" + "".join(f"<th>({i})</th>" for i in range(1, 10)) + "</tr></thead>"]
    body = []
    for p, title in PANELS.items():
        rows = [f'<tr class="panel-title"><td colspan="10">{title}</td></tr>']
        for label, cells in panels[p].items():
            if label == "Observations" or not any(c.strip() for c in cells):
                continue
            if label == "R-squared":
                rows.append(row("R²", [num(c) for c in cells], "test"))
                continue
            coef, se = zip(*(split_coef(c) for c in cells))
            rows += [row(esc(label), coef), row("", se, "se")]
            if p == "A" and label == "Protection against expropriation":
                rows.append(row("AJR (2001) published", AJR_PUBLISHED, "published"))
        body.append("<tbody>" + "".join(rows) + "</tbody>")
    body.append("<tbody>" + row("Observations", panels["A"]["Observations"], "foot") + "</tbody>")
    return '<div class="rt-wrap"><table class="rt">' + "".join(head) + "".join(body) + "</table></div>"


# ---------------------------------------------------------------- Tables 2-3: the effect by income year
def parse_table2():
    rows = read_csv(ROOT / "results" / "table2.csv")
    header = rows[0]
    cols = header[2:]
    assert cols[0] == "AJR data, 1995", cols
    years = [int(c.replace("†", "").strip()) for c in cols[1:]]
    post = [int(c.replace("†", "").strip()) for c in cols[1:] if "†" in c]
    out = {}
    for r in rows[1:]:
        panel, label, cells = r[0], r[1], r[2:]
        d = out.setdefault(panel, {})
        if label in ("2SLS: avexpr", "Oil dummy", "First stage: log mortality", "OLS: avexpr"):
            parsed = [COEF.match(c.strip()) for c in cells]
            assert all(parsed), (label, cells)
            d[label] = [{"b": float(m.group(1)), "stars": m.group(2), "se": float(m.group(3))} for m in parsed]
        elif label.startswith("t-test"):
            parsed = [TTEST.match(c.strip()) for c in cells]
            assert all(parsed), (label, cells)
            d["t094"] = [float(m.group(1)) for m in parsed]
        elif label == "First-stage F":
            d["F"] = [float(c) for c in cells]
        elif label == "N":
            d["N"] = [int(float(c)) for c in cells]
    a = out["A. Base sample"]["2SLS: avexpr"][0]
    assert (a["b"], a["se"]) == (0.94, 0.16), a
    return years, post, out


def build_tables23(years, post, t2):
    keys = list(t2)
    assert len(keys) == 3, keys
    year_heads = "".join(f"<th>{y}{'<sup>†</sup>' if y in post else ''}</th>" for y in years)
    head = ("<thead><tr><th></th><th>AJR data</th>"
            f'<th class="group" colspan="{len(years)}">Log GDP per capita (Maddison), year</th></tr>'
            f"<tr><th></th><th>1995</th>{year_heads}</tr>"
            "<tr><th></th>" + "".join(f"<th>({i})</th>" for i in range(1, len(years) + 2)) + "</tr></thead>")
    ncol = len(years) + 2

    def coef_rows(label, cells):
        b = [f"{num(c['b'])}<sup>{c['stars']}</sup>" if c["stars"] else num(c["b"]) for c in cells]
        return [row(label, b), row("", [f"({c['se']:.2f})" for c in cells], "se")]

    def panel(title, key, oil=False):
        d = t2[key]
        rows = [f'<tr class="panel-title"><td colspan="{ncol}">{title}</td></tr>']
        rows += coef_rows("Expropriation protection", d["2SLS: avexpr"])
        rows.append(row("<i>t</i> for H₀: β = 0.94", [num(t) for t in d["t094"]], "test"))
        if oil:
            rows += coef_rows("Oil-rich indicator", d["Oil dummy"])
        return "<tbody>" + "".join(rows) + "</tbody>"

    a, b, c = keys
    table2 = head + panel("Panel A: AJR base sample", a) + panel("Panel B: + 7 Middle Eastern countries and oil-rich indicator", c)
    table3 = (head + panel("Panel A: AJR base sample", a) + panel("Panel B: Base sample + 7 Middle Eastern countries", b)
              + panel("Panel C: Panel B + oil-rich indicator", c, oil=True))
    wrap = lambda t: '<div class="rt-wrap"><table class="rt">' + t + "</table></div>"
    return wrap(table2), wrap(table3)


# ---------------------------------------------------------------- Table 4: tests of change
def build_table4():
    with open(ROOT / "results" / "change_tests.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    windows = list(dict.fromkeys(r["change"] for r in rows))
    panels = list(dict.fromkeys(r["panel"] for r in rows))
    get = {(r["change"], r["panel"]): r for r in rows}
    first = get[(windows[0], panels[0])]
    assert round(float(first["Δβ"]), 3) == 0.344, first

    def short(w):  # "Divergence: 1970–1995" -> "1970–95"; "After AJR: 1995–2025" -> "1995–2025"
        s, t = w.split(": ")[1].split("–")
        return f"{s}–{t[2:]}" if s[:2] == t[:2] else f"{s}–{t}"

    head = ('<thead><tr><th></th><th class="group" colspan="2">Long run</th>'
            f'<th class="group" colspan="{len(windows) - 2}">Crisis windows</th></tr>'
            "<tr><th></th>" + "".join(f"<th>{short(w)}</th>" for w in windows) + "</tr></thead>")
    titles = ["Panel A: AJR base sample", "Panel B: Base sample + 7 Middle Eastern countries",
              "Panel C: Panel B + oil-rich indicator"]
    body = []
    for p, title in zip(panels, titles):
        cells = [get[(w, p)] for w in windows]
        rej = [r["decision (5%)"] == "reject" for r in cells]
        assert rej == [abs(float(r["t"])) > CRIT for r in cells]

        def tds(vals):
            return "".join(f'<td class="reject">{v}</td>' if x else f"<td>{v}</td>" for v, x in zip(vals, rej))

        d_beta = tds([minus(f"{float(r['Δβ']):.3f}") for r in cells])
        se = tds([f"({float(r['se']):.3f})" for r in cells])
        t = tds([num(r["t"]) for r in cells])
        body.append("<tbody>"
                    f'<tr class="panel-title"><td colspan="{len(windows) + 1}">{title}</td></tr>'
                    f'<tr><th scope="row">Δβ</th>{d_beta}</tr>'
                    f'<tr class="se"><th></th>{se}</tr>'
                    f'<tr class="test"><th scope="row"><i>t</i> for H₀: Δβ = 0</th>{t}</tr>'
                    "</tbody>")
    return '<div class="rt-wrap"><table class="rt">' + head + "".join(body) + "</table></div>", rows


# ---------------------------------------------------------------- country data for the map and the raw-data table
def build_countries():
    with open(ROOT / "results" / "countries.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    ints = {"donor_distance_km", "base_sample", "oil_rich", "africa", "neo_europe"}
    floats = {"settler_mortality", "log_settler_mortality", "avexpr", "logpgp95"}
    recs = []
    for r in rows:
        rec = {}
        for k, v in r.items():
            if v == "":
                rec[k] = None
            elif k in ints:
                rec[k] = int(float(v))
            elif k in floats:
                rec[k] = float(v)
            else:
                rec[k] = v
        recs.append(rec)
    for r in recs:  # Figure 1 sample of the replication (AJR countries with income, minus six, as in replication.R)
        r["figure1_sample"] = int(r["mortality_source"] != "Extension (imputed)" and r["logpgp95"] is not None
                                  and r["log_settler_mortality"] is not None and r["ajr_code"] not in FIG1_EXCLUDED)
    assert sum(r["figure1_sample"] for r in recs) == 75
    names = {r["ajr_code"]: r["country"] for r in recs}
    for r in recs:  # donor name for the map hover (donors are AJR countries in the same file)
        r["donor_country"] = names[r["donor"]] if r["donor"] else None
    iso = [r["iso3"] for r in recs]
    assert len(recs) == 94 and len(set(iso)) == 94 and not {"ZAR", "ROM"} & set(iso)
    assert all(re.fullmatch(r"[A-Z]{3}", c) for c in iso)
    assert sum(r["mortality_source"] == "AJR (2001)" for r in recs) == 87
    assert all(r["settler_mortality"] and r["settler_mortality"] > 0 for r in recs)
    return recs


# ---------------------------------------------------------------- live regressions: data and checks
def build_regression():
    """Estimation sample of the notebook (71 countries, log GDP per capita in every year) and t critical values."""
    with open(ROOT / "results" / "estimation_sample.csv", newline="", encoding="utf-8") as f:
        raw = list(csv.DictReader(f))
    ints, strs = {"added", "oil", "africa", "neo_europe", "balanced"}, {"iso3", "ajr_code", "country"}
    rows = [{k: (v if k in strs else None if v == "" else int(v) if k in ints else float(v)) for k, v in r.items()}
            for r in raw]
    years = [int(k[1:]) for k in raw[0] if re.fullmatch(r"y\d{4}", k)]
    with open(ROOT / "results" / "t_critical.csv", newline="", encoding="utf-8") as f:
        t_crit = {r["df"]: float(r["t_crit"]) for r in csv.DictReader(f)}
    assert len(rows) == 71 and sum(r["balanced"] for r in rows) == 68
    return {"rows": rows, "years": years, "t_crit": t_crit}


def check_live(reg, t2, table_years, change_rows, reference):
    """The live estimator must reproduce every number of Table 2 and of the change tests."""
    two = lambda x: f"{x:.2f}"
    for key, o in PANEL_OPTS.items():
        d = t2[key]
        for j, year in enumerate(["ajr"] + table_years):
            m = estimator.run(reg, dict(o, year=year), reference)["main"]
            got = [two(m["beta"]), two(m["se"]), two(m["fs"]), two(m["fs_se"]), two(m["ols"]), two(m["ols_se"]),
                   f"{m['F']:.1f}", m["N"], two(m["test_ref"]["t"])]
            exp = [two(d["2SLS: avexpr"][j]["b"]), two(d["2SLS: avexpr"][j]["se"]),
                   two(d["First stage: log mortality"][j]["b"]), two(d["First stage: log mortality"][j]["se"]),
                   two(d["OLS: avexpr"][j]["b"]), two(d["OLS: avexpr"][j]["se"]), f"{d['F'][j]:.1f}", d["N"][j],
                   two(d["t094"][j])]
            if o["oil"]:
                got += [two(m["oil_coef"]), two(m["oil_se"])]
                exp += [two(d["Oil dummy"][j]["b"]), two(d["Oil dummy"][j]["se"])]
            assert got == exp, (key, year, got, exp)
    for r in change_rows:
        s, t = map(int, re.findall(r"\d{4}", r["change"]))
        c = estimator.run(reg, dict(PANEL_OPTS[r["panel"]], year=t, compare=s), reference)["change"]
        assert c["N"] == int(r["N"]) and c["test0"]["reject"] == (r["decision (5%)"] == "reject"), r
        assert max(abs(c["beta"] - float(r["Δβ"])), abs(c["se"] - float(r["se"])), abs(c["test0"]["t"] - float(r["t"]))) < 1e-8, r


def check_figures(countries, r1):
    """Fitted lines of Figures 1 and 2 (AJR's Figure 3) must match the replication."""
    f1 = estimator.fit_line(estimator.figure_rows(countries, "figure1_sample", {}), "log_settler_mortality", "logpgp95")
    f2 = estimator.fit_line(estimator.figure_rows(countries, "base_sample", {}), "log_settler_mortality", "avexpr")
    assert (f1["N"], f"{f1['b']:.2f}", f"{f1['r2']:.2f}") == (75, "-0.59", "0.48"), f1
    assert (f2["N"], f"{f2['b']:.2f} ({f2['se']:.2f})", f"{f2['r2']:.2f}") == (
        64, r1["B"]["Log settler mortality"][0], r1["B"]["R-squared"][0]), f2


def expected_cases(reg, countries, reference):
    """Results of the Python estimator for many option combinations; web/tests/check_estimator.js compares JS to them."""
    def strip(x):
        return {k: strip(v) for k, v in x.items() if k != "iso3"} if isinstance(x, dict) else x
    live = []
    for sample, oil, neo, afr, year, cmp in itertools.product(["base", "extended"], [False, True], [False, True],
                                                             [False, True], ["ajr", 1970, 1995, 2025], [None, 1970]):
        opts = {"sample": sample, "oil": oil, "exclude_neo": neo, "exclude_africa": afr, "year": year, "compare": cmp}
        try:
            res = estimator.run(reg, opts, reference)
            res = {"main": strip(res["main"]), "change": strip(res["change"]) if res["change"] else None}
        except ValueError:
            res = None
        live.append({"opts": opts, "result": res})
    fits = []
    for flag, ycol in (("figure1_sample", "logpgp95"), ("base_sample", "avexpr")):
        for neo, afr in itertools.product([False, True], [False, True]):
            opts = {"exclude_neo": neo, "exclude_africa": afr}
            rows = estimator.figure_rows(countries, flag, opts)
            fits.append({"flag": flag, "y": ycol, "opts": opts,
                         "result": estimator.fit_line(rows, "log_settler_mortality", ycol)})
    return {"reference": reference, "live": live, "fits": fits}


def main():
    site = json.loads((SHARED / "site.json").read_text(encoding="utf-8"))
    layers = {l["value"] for l in site["map"]["layers"]}

    table1 = build_table1()
    years, post, t2 = parse_table2()
    table2, table3 = build_tables23(years, post, t2)
    table4, change_rows = build_table4()
    countries = build_countries()
    reference = site["beta_chart"]["reference"]
    regression = build_regression()
    check_live(regression, t2, years, change_rows, reference)
    regression["post_crisis"] = post
    assert {r["mortality_source"] for r in countries} <= layers, "every mortality_source needs a map layer in site.json"

    tables = {
        "table1": table1,
        "table2": table2,
        "table3": table3,
        "table4": table4,
    }

    beta = {"years": years, "post_crisis": post, "panels": {}}
    for key, d in t2.items():
        est = d["2SLS: avexpr"]
        beta["panels"][key] = {
            "ajr_data": {"b": est[0]["b"], "se": est[0]["se"], "N": d["N"][0]},
            "b": [e["b"] for e in est[1:]], "se": [e["se"] for e in est[1:]], "stars": [e["stars"] for e in est[1:]],
            "t094": d["t094"][1:], "N": d["N"][1], "F": d["F"][1],
        }

    r1 = {p: {r[0]: r[1:] for r in read_csv(ROOT / "output" / f"table4_panel_{p}_R.csv")[1:]} for p in PANELS}
    chg = {(r["change"], r["panel"]): r for r in change_rows}
    base = beta["panels"]["A. Base sample"]
    headline = {
        "tsls": r1["A"]["Protection against expropriation"][0],
        "ols": r1["C"]["Protection against expropriation"][0],
        "first_stage": r1["B"]["Log settler mortality"][0].replace("-", "−"),
        "n": r1["A"]["Observations"][0],
        "beta_by_year": {str(y): b for y, b in zip(years, base["b"])},
        "change_1970_95": {k: float(chg[("Divergence: 1970–1995", "A. Base sample")][k]) for k in ("Δβ", "t")},
        "change_1995_2025": {k: float(chg[("After AJR: 1995–2025", "A. Base sample")][k]) for k in ("Δβ", "t")},
    }
    c1, c2 = headline["change_1970_95"], headline["change_1995_2025"]
    b70, b95 = headline["beta_by_year"]["1970"], headline["beta_by_year"]["1995"]
    tsls, tsls_se = split_coef(headline["tsls"])
    ols, ols_se = split_coef(headline["ols"])
    headline["tiles"] = [  # stat tiles of the Home tab (identical text in both apps)
        {"value": tsls, "label": "2SLS effect of institutions", "detail": f"se {tsls_se[1:-1]} · AJR Table 4, col. 1 · N = {headline['n']}"},
        {"value": ols, "label": "OLS estimate", "detail": f"se {ols_se[1:-1]} · biased toward zero"},
        {"value": f"{b70:.2f} → {b95:.2f}", "label": "Effect grew, 1970 → 1995",
         "detail": f"Δβ = +{c1['Δβ']:.2f}, t = {c1['t']:.2f}"},
        {"value": minus(f"{c2['Δβ']:.3f}"), "label": "Change, 1995 → 2025",
         "detail": minus(f"t = {c2['t']:.2f}: H₀: Δβ = 0 not rejected")},
    ]

    check_figures(countries, r1)
    EXPECTED.parent.mkdir(exist_ok=True)
    EXPECTED.write_text(json.dumps(expected_cases(regression, countries, reference)), encoding="utf-8")

    for out in TARGETS:
        if out.exists():
            shutil.rmtree(out)
        (out / "figures").mkdir(parents=True)
        (out / "site.json").write_text(json.dumps(site, ensure_ascii=False, indent=1), encoding="utf-8")
        (out / "tables.json").write_text(json.dumps(tables, ensure_ascii=False), encoding="utf-8")
        (out / "beta.json").write_text(json.dumps(beta, ensure_ascii=False, indent=1), encoding="utf-8")
        (out / "headline.json").write_text(json.dumps(headline, ensure_ascii=False, indent=1), encoding="utf-8")
        (out / "countries.json").write_text(json.dumps(countries, ensure_ascii=False), encoding="utf-8")
        (out / "regression.json").write_text(json.dumps(regression, ensure_ascii=False), encoding="utf-8")
        shutil.copy(ROOT / "results" / "countries.csv", out / "countries.csv")
        shutil.copy(SHARED / "tables.css", out / "tables.css")
        for f in ("figure1_R.png", "figure3_R.png"):
            shutil.copy(ROOT / "output" / f, out / "figures" / f)
        print(f"wrote {out.relative_to(ROOT)}: {sorted(p.name for p in out.iterdir())}")

    # background dot map in Streamlit: the same script and dots as the static site, and only the data it reads
    bg = {
        "site": {"palette": site["palette"], "beta_chart": site["beta_chart"]},
        "countries": [{k: r[k] for k in ("iso3", "country", "log_settler_mortality", "avexpr")} for r in countries],
        "regression": {"years": regression["years"], "post_crisis": post,
                       "rows": [{"iso3": r["iso3"], **{f"y{y}": r[f"y{y}"] for y in regression["years"]}}
                                for r in regression["rows"]]},
        "beta": {"years": beta["years"], "panels": {k: {"b": v["b"]} for k, v in beta["panels"].items()}},
    }
    (BGMAP / "data.json").write_text(json.dumps(bg, ensure_ascii=False), encoding="utf-8")
    for f in BGMAP_FILES:
        shutil.copy(WEB / "pages" / "assets" / f, BGMAP / f)
    print(f"wrote {BGMAP.relative_to(ROOT)}: {['data.json', *BGMAP_FILES]}")


if __name__ == "__main__":
    main()
