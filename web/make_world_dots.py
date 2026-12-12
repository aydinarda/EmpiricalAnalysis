"""Builds web/pages/assets/world_dots.json, the dot-matrix world map used by the page background.

Every cell of a regular lon/lat grid whose centre lies on land becomes one dot, tagged with the ISO-3 code of the
country it falls in. Countries too small to catch a grid cell (Singapore, Malta, Mauritius, ...) get one extra dot
at a representative point, so every country in the data can be coloured.

Usage:  pip install shapely numpy
        python3 web/make_world_dots.py [path/to/ne_50m_admin_0_countries.geojson]
Without an argument the Natural Earth file is downloaded (public domain).
"""
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import shape

URL = ("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
       "ne_50m_admin_0_countries.geojson")
OUT = Path(__file__).parent / "pages" / "assets" / "world_dots.json"
STEP = 2.0                          # grid spacing in degrees
LON0, LON1, LAT0, LAT1 = -180, 180, -58, 84


def main():
    if len(sys.argv) > 1:
        data = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    else:
        data = json.loads(urllib.request.urlopen(URL).read().decode("utf-8"))

    lons = np.arange(LON0 + STEP / 2, LON1, STEP)
    lats = np.arange(LAT0 + STEP / 2, LAT1, STEP)
    X, Y = np.meshgrid(lons, lats)
    X, Y = X.ravel(), Y.ravel()
    owner = np.full(X.shape, -1, dtype=int)

    iso, geoms = [], []
    for f in data["features"]:
        p = f["properties"]
        code = p.get("ISO_A3_EH")
        if code in (None, "", "-99"):
            code = p.get("ADM0_A3")
        if code in iso:                                   # same code twice: keep the first
            continue
        iso.append(code)
        geoms.append(shape(f["geometry"]))

    for i, g in enumerate(geoms):
        free = owner < 0
        hit = np.zeros(X.shape, dtype=bool)
        hit[free] = shapely.contains_xy(g, X[free], Y[free])
        owner[hit] = i

    pts = []
    for x, y, o in zip(X, Y, owner):
        if o >= 0:
            pts += [round(float(x), 1), round(float(y), 1), int(o)]
    have = set(owner[owner >= 0].tolist())
    extra = 0
    for i, g in enumerate(geoms):
        if i in have or g.is_empty:
            continue
        c = g.representative_point()
        if LAT0 <= c.y <= LAT1:
            pts += [round(c.x, 1), round(c.y, 1), i]
            extra += 1

    # keep only the countries that own a dot, and renumber
    used = sorted(set(pts[2::3]))
    remap = {old: new for new, old in enumerate(used)}
    pts[2::3] = [remap[v] for v in pts[2::3]]
    out = {"step": STEP, "iso": [iso[i] for i in used], "pts": pts}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"{len(pts) // 3} dots ({extra} single-dot small countries), {len(used)} countries, "
          f"{OUT.stat().st_size / 1024:.0f} KB -> {OUT}")


if __name__ == "__main__":
    main()