#!/usr/bin/env python3
"""Bar charts of a suite's benchmark results. Run by bench/report.sh <suite>:

  python3 bench/charts.py RESULTS_DIR OUT_DIR --scenarios S [S ...] --latency-scenarios S [S ...]
                          --throughput-subtitle TEXT

Reads the k6 summaries (<app>/<scenario>.json) and resource samples (<app>/<scenario>.resources.csv)
under RESULTS_DIR (bench/results/<suite>) and writes, to OUT_DIR (suites/<suite>/charts), one light
and one dark SVG per chart:

  throughput-{light,dark}.svg  requests/s per scenario of --scenarios
  latency-{light,dark}.svg     p50/p95/p99, one panel per scenario of --latency-scenarios
  resources-{light,dark}.svg   peak memory and mean CPU per scenario of --scenarios

The throughput subtitle is the suite's text followed by what the data says about errors.
The numbers use the same definitions as bench/report.sh. Standard library only; the output depends
on the input files and arguments alone (no timestamps), so the same results give byte-identical SVGs.
"""
import argparse
import csv
import json
import math
import os
import sys
from xml.sax.saxutils import escape

APPS = [
    ("php", "Laravel PHP (Octane, FrankenPHP)"),
    ("go", "Laravel for Go"),
    ("rust", "Laravel for Rust"),
]

# One fixed color per app in every chart. Blue, aqua and orange: validated as a set for
# color-vision deficiencies (all pairs), stepped separately for the light and dark surfaces.
THEMES = {
    "light": {
        "surface": "#ffffff",
        "ink": "#1f2328",
        "ink2": "#59636e",
        "grid": "#e7e7e7",
        "axis": "#c2c2c2",
        "series": {"php": "#257de0", "go": "#00b894", "rust": "#f47230"},
    },
    "dark": {
        "surface": "#0d1117",
        "ink": "#e6edf3",
        "ink2": "#9198a1",
        "grid": "#262c36",
        "axis": "#474f5a",
        "series": {"php": "#338ced", "go": "#00a888", "rust": "#e76624"},
    },
}

FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
WIDTH = 900
PAD = 24
BAR = 14  # bar thickness
BAR_GAP = 2  # surface gap between the bars of one group
GROUP_GAP = 20  # space between groups
CAT_W = 64  # width of the category label column
VALUE_FS = 12


# --------------------------------------------------------------------------------------------
# Data
# --------------------------------------------------------------------------------------------

def k6_values(path):
    """-> dict(rps, p50, p95, p99, errors) or None."""
    try:
        with open(path, encoding="utf-8") as f:
            m = json.load(f)["metrics"]
    except (OSError, ValueError, KeyError):
        return None
    d = (m.get("http_req_duration{expected_response:true}") or m.get("http_req_duration") or {}).get("values", {})
    # Same as bench/report.sh: load.js's `errors` rate, else http_req_failed.
    errors = m.get("errors", {}).get("values", {}).get("rate")
    if errors is None:
        errors = m.get("http_req_failed", {}).get("values", {}).get("rate")
    return {
        "rps": m.get("http_reqs", {}).get("values", {}).get("rate"),
        "p50": d.get("med"),
        "p95": d.get("p(95)"),
        "p99": d.get("p(99)"),
        "errors": errors,
    }


def resource_values(path):
    """-> dict(rss_mb, cpu) or None. Peak RSS of the tree in MB (1 MB = 1024 KiB), mean CPU %."""
    try:
        with open(path, encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
    except OSError:
        return None
    if not rows:
        return None
    peak = max((float(r["rss_kb"]) for r in rows if r.get("rss_kb")), default=0.0)
    cpu = [float(r["cpu_pct"]) for r in rows if r.get("cpu_pct")]
    return {"rss_mb": peak / 1024, "cpu": (sum(cpu) / len(cpu)) if cpu else None}


def load(results, scenarios):
    data = {}
    for app, _ in APPS:
        for s in scenarios:
            v = k6_values(os.path.join(results, app, s + ".json")) or {}
            v.update(resource_values(os.path.join(results, app, s + ".resources.csv")) or {})
            data[(app, s)] = v
    return data


# --------------------------------------------------------------------------------------------
# Drawing helpers
# --------------------------------------------------------------------------------------------

def text_w(s, size):
    """Rough width of a string in the sans stack (digits and lowercase average ~0.58 em)."""
    return len(s) * size * 0.6


def nice_ticks(vmax, target=5):
    raw = vmax / target
    mag = 10 ** math.floor(math.log10(raw))
    for m in (1, 2, 2.5, 5, 10):
        step = m * mag
        if vmax / step <= target:
            break
    top = math.ceil(vmax / step - 1e-9) * step
    n = int(round(top / step))
    return [i * step for i in range(n + 1)]


def fmt_tick(v, compact):
    if compact and v >= 1000:
        k = v / 1000
        return ("%d" % k if k == int(k) else "%.1f" % k) + "K"
    return "%d" % v if v == int(v) else "%g" % v


def f(x):
    """Coordinates with at most two decimals and no trailing zeros, for stable output."""
    s = "%.2f" % x
    s = s.rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


class Svg:
    def __init__(self, theme):
        self.t = THEMES[theme]
        self.parts = []

    def add(self, s):
        self.parts.append(s)

    def text(self, x, y, s, size=12, fill=None, anchor="start", weight=None, halo=False):
        w = ' font-weight="%s"' % weight if weight else ""
        if halo:  # surface-colored outline so gridlines never cut through a value label
            w += ' stroke="%s" stroke-width="3" stroke-linejoin="round" paint-order="stroke"' % self.t["surface"]
        self.add('<text x="%s" y="%s" font-size="%s" fill="%s" text-anchor="%s"%s>%s</text>'
                 % (f(x), f(y), size, fill or self.t["ink"], anchor, w, escape(s)))

    def hbar(self, x0, y, length, color):
        """Horizontal bar from the baseline x0: square at the baseline, 4px rounded data end."""
        if length <= 0:
            return
        r = min(4, length, BAR / 2)
        x1 = x0 + length
        self.add('<path d="M%s %sH%sQ%s %s %s %sV%sQ%s %s %s %sH%sZ" fill="%s"/>' % (
            f(x0), f(y), f(x1 - r), f(x1), f(y), f(x1), f(y + r), f(y + BAR - r),
            f(x1), f(y + BAR), f(x1 - r), f(y + BAR), f(x0), color))


def header(svg, title, subtitle):
    t = svg.t
    svg.text(PAD, PAD + 16, title, size=17, weight="600")
    svg.text(PAD, PAD + 38, subtitle, size=13, fill=t["ink2"])
    # Legend, in bar order (top to bottom within each group).
    x = PAD
    y = PAD + 64
    for app, label in APPS:
        svg.add('<rect x="%s" y="%s" width="12" height="12" rx="2" fill="%s"/>' % (f(x), f(y - 10), t["series"][app]))
        svg.text(x + 18, y, label, size=13)
        x += 18 + len(label) * 13 * 0.52 + 24
    return PAD + 84  # top of the plot area


def panel(svg, x, y, width, title, groups, key, vmax, fmt, axis_label, compact):
    """One horizontal grouped bar panel.

    groups: list of (category label, scenario-or-row id, values dict app -> value or None).
    Returns the bottom y of the panel.
    """
    t = svg.t
    if title:
        svg.text(x, y + 13, title, size=14, weight="600")
        y += 26
    ticks = nice_ticks(vmax)
    # Leave room after the plot for the value label of the longest bar.
    longest = max((text_w(fmt(v), VALUE_FS) for _, _, vals in groups for v in vals.values() if v is not None), default=0)
    px0 = x + CAT_W
    pw = width - CAT_W - longest - 10
    scale = pw / ticks[-1]
    group_h = len(APPS) * BAR + (len(APPS) - 1) * BAR_GAP
    plot_h = len(groups) * group_h + (len(groups) - 1) * GROUP_GAP + 16
    # Gridlines and tick labels.
    for tv in ticks:
        gx = px0 + tv * scale
        color = t["axis"] if tv == 0 else t["grid"]
        svg.add('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="1"/>'
                % (f(gx), f(y), f(gx), f(y + plot_h), color))
        svg.text(gx, y + plot_h + 16, fmt_tick(tv, compact), size=11, fill=t["ink2"], anchor="middle")
    svg.text(px0 + pw / 2, y + plot_h + 36, axis_label, size=12, fill=t["ink2"], anchor="middle")
    gy = y + 8
    for label, _, vals in groups:
        svg.text(x, gy + group_h / 2 + 5, label, size=13)
        by = gy
        for app, _ in APPS:
            v = vals.get(app)
            if v is None:
                svg.text(px0 + 6, by + BAR - 3, "n/a", size=VALUE_FS, fill=t["ink2"])
            else:
                length = v * scale
                svg.hbar(px0, by, length, t["series"][app])
                svg.text(px0 + length + 5, by + BAR - 2.5, fmt(v), size=VALUE_FS, halo=True)
            by += BAR + BAR_GAP
        gy += group_h + GROUP_GAP
    return y + plot_h + 44


def document(svg, height, title, desc):
    t = svg.t
    head = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" role="img" '
        'aria-labelledby="title desc" font-family="%s">' % (WIDTH, height, WIDTH, height, escape(FONT, {'"': "&quot;"})),
        '<title id="title">%s</title>' % escape(title),
        '<desc id="desc">%s</desc>' % escape(desc),
        '<rect width="%d" height="%d" rx="6" fill="%s"/>' % (WIDTH, height, t["surface"]),
    ]
    return "\n".join(head + svg.parts + ["</svg>", ""])


def vmax_of(values):
    vs = [v for v in values if v is not None]
    return max(vs) if vs else 1


# --------------------------------------------------------------------------------------------
# Charts
# --------------------------------------------------------------------------------------------

def fmt_int(v):
    return "{:,}".format(int(round(v)))


def fmt_1(v):
    return "%.1f" % v


def fmt_pct(v):
    return "%d %%" % int(round(v))


def describe(data, key, fmt, scenarios, unit):
    out = []
    for s in scenarios:
        vals = ", ".join("%s %s" % (app, fmt(data[(app, s)][key]) if data[(app, s)].get(key) is not None else "n/a")
                         for app, _ in APPS)
        out.append("%s: %s" % (s, vals))
    return "; ".join(out) + " (" + unit + ")."


def errors_note(data, scenarios):
    """What the error rates of every app and scenario say, for the throughput subtitle."""
    rates = [(data[(a, s)].get("errors"), a, s) for a, _ in APPS for s in scenarios]
    known = [r for r in rates if r[0] is not None]
    if known and len(known) == len(rates) and all(r == 0 for r, _, _ in known):
        return "every run had 0 % errors"
    if known and max(known)[0] > 0:
        r, a, s = max(known)
        return "highest error rate %.2f %% (%s, %s)" % (r * 100, a, s)
    return None


def chart_throughput(data, theme, scenarios, subtitle):
    svg = Svg(theme)
    title = "Throughput: requests per second (higher is better)"
    note = errors_note(data, scenarios)
    top = header(svg, title, subtitle + ("; " + note if note else ""))
    groups = [(s, s, {a: data[(a, s)].get("rps") for a, _ in APPS}) for s in scenarios]
    vmax = vmax_of(v for _, _, vals in groups for v in vals.values())
    bottom = panel(svg, PAD, top, WIDTH - 2 * PAD, None, groups, "rps", vmax, fmt_int,
                   "Requests per second", True)
    return document(svg, int(bottom + PAD - 8), title, describe(data, "rps", fmt_int, scenarios, "requests/s"))


def chart_latency(data, theme, scen):
    svg = Svg(theme)
    title = "Latency of successful requests, p50 / p95 / p99 (lower is better)"
    scale = {1: "", 2: "; same scale in both panels"}.get(len(scen), "; same scale in all panels")
    top = header(svg, title, "Milliseconds over the whole run including ramps" + scale)
    pct = [("p50", "p50"), ("p95", "p95"), ("p99", "p99")]
    vmax = vmax_of(data[(a, s)].get(k) for a, _ in APPS for s in scen for _, k in pct)
    gap = 40
    pw = (WIDTH - 2 * PAD - gap * (len(scen) - 1)) / len(scen)
    bottoms = []
    for i, s in enumerate(scen):
        groups = [(lbl, k, {a: data[(a, s)].get(k) for a, _ in APPS}) for lbl, k in pct]
        bottoms.append(panel(svg, PAD + i * (pw + gap), top, pw, "%s scenario" % s, groups, None, vmax, fmt_1,
                             "Latency (ms)", False))
    desc = "; ".join("%s %s" % (s, describe(data, k, fmt_1, [s], "ms " + k)) for s in scen for _, k in pct)
    return document(svg, int(max(bottoms) + PAD - 8), title, desc)


def chart_resources(data, theme, scenarios):
    svg = Svg(theme)
    title = "Resource use of the app's process tree (lower is better)"
    top = header(svg, title, "Peak resident memory and mean CPU while each scenario ran; 100 % CPU = one core busy")
    gap = 40
    pw = (WIDTH - 2 * PAD - gap) / 2
    specs = [
        ("Peak memory", "rss_mb", fmt_1, "Peak memory (MB)"),
        ("Mean CPU", "cpu", fmt_pct, "Mean CPU (% of one core)"),
    ]
    bottoms = []
    for i, (ptitle, key, fmt, axis) in enumerate(specs):
        groups = [(s, s, {a: data[(a, s)].get(key) for a, _ in APPS}) for s in scenarios]
        vmax = vmax_of(v for _, _, vals in groups for v in vals.values())
        bottoms.append(panel(svg, PAD + i * (pw + gap), top, pw, ptitle, groups, key, vmax, fmt, axis, False))
    desc = "Peak memory: " + describe(data, "rss_mb", fmt_1, scenarios, "MB") + \
        " Mean CPU: " + describe(data, "cpu", fmt_pct, scenarios, "% of one core")
    return document(svg, int(max(bottoms) + PAD - 8), title, desc)


def main():
    parser = argparse.ArgumentParser(description="Bar charts of a suite's benchmark results.")
    parser.add_argument("results", help="results directory of the suite (bench/results/<suite>)")
    parser.add_argument("out", help="output directory (suites/<suite>/charts)")
    parser.add_argument("--scenarios", nargs="+", required=True,
                        help="scenarios of the throughput and resources charts, in order")
    parser.add_argument("--latency-scenarios", nargs="+", required=True,
                        help="scenarios of the latency chart, one panel each")
    parser.add_argument("--throughput-subtitle", required=True,
                        help="subtitle of the throughput chart, before the note on errors")
    args = parser.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    data = load(args.results, sorted(set(args.scenarios) | set(args.latency_scenarios)))
    os.makedirs(args.out, exist_ok=True)
    charts = (
        ("throughput", lambda theme: chart_throughput(data, theme, args.scenarios, args.throughput_subtitle)),
        ("latency", lambda theme: chart_latency(data, theme, args.latency_scenarios)),
        ("resources", lambda theme: chart_resources(data, theme, args.scenarios)),
    )
    for name, fn in charts:
        for theme in ("light", "dark"):
            path = os.path.join(args.out, "%s-%s.svg" % (name, theme))
            with open(path, "w", encoding="utf-8", newline="\n") as fh:
                fh.write(fn(theme))
            print("wrote " + os.path.relpath(path, os.path.dirname(here)), file=sys.stderr)


if __name__ == "__main__":
    main()
