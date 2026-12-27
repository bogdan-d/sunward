# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy"]
# ///
"""Fit and pack the orbits, from JPL Horizons and the Small-Body Database.

    uv run tools/orbits.py

Writes src/data/orbits.json, src/data/craft.json and public/data/smallbodies.bin. JPL's answers are kept
in $SOLAR_RAW/jpl, so only the first run takes a few minutes. Requests go out one at a time, as JPL asks.
"""
import json
import math
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

CACHE = Path(os.environ.get("SOLAR_RAW", Path.home() / ".cache/solar-system-assets/raw")) / "jpl"
ROOT = Path(__file__).resolve().parent.parent
AU = 149597870.7
J2000 = 2451545.0
NOW = 2461400.5  # the epoch every fit is centred on, 26 December 2026
GAUSS = 0.9856076686  # degrees per day at 1 AU
D = math.pi / 180
# columns of an elements table
JD, EC, IN, OM, W, N, MA, A = 0, 1, 3, 4, 5, 7, 8, 10


def ask(name, url, query):
    CACHE.mkdir(parents=True, exist_ok=True)
    file = CACHE / name
    if not file.exists():
        request = urllib.request.Request(f"{url}?{urllib.parse.urlencode(query)}", headers={"User-Agent": "sunward/1.0"})
        for wait in (3, 6, 12, 0):
            try:
                file.write_bytes(urllib.request.urlopen(request, timeout=90).read())
                break
            except urllib.error.HTTPError as e:  # JPL's gateway drops a request now and then
                if e.code < 500 or not wait:
                    raise
                time.sleep(wait)
        print("  fetched", name, flush=True)
    return file.read_text()


def horizons(body, center, start, stop, step, kind="ELEMENTS", units="KM-D"):
    q = {"format": "text", "COMMAND": body, "CENTER": center, "START_TIME": start, "STOP_TIME": stop, "STEP_SIZE": step, "EPHEM_TYPE": kind,
         "OBJ_DATA": "NO", "MAKE_EPHEM": "YES", "REF_PLANE": "ECLIPTIC", "OUT_UNITS": units, "CSV_FORMAT": "YES", "VEC_TABLE": "2"}
    q = {k: v if k == "format" else f"'{v}'" for k, v in q.items() if k != "VEC_TABLE" or kind == "VECTORS"}
    name = "_".join((body, center, start, stop, step, kind)).replace(" ", "").replace("/", "").replace(";", "") + ".txt"
    text = ask(name, "https://ssd.jpl.nasa.gov/api/horizons.api", q)
    if "$$SOE" not in text:
        (CACHE / name).unlink()
        raise SystemExit(f"{body}: {text[-600:]}")
    lines = text.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()
    return np.array([[float(x) for i, x in enumerate(l.split(",")) if i != 1 and x.strip()] for l in lines])


def way(rows):
    """1 for moons that go round with the planets, -1 for the few that go against them: for those the node counts backwards."""
    return np.sign(np.cos(rows[:, IN] * D).mean())


def longitude(rows):
    return way(rows) * rows[:, OM] + rows[:, W] + rows[:, MA]


def mean_orbit(*arcs):
    """Average many momentary orbits into one with a steady motion. Arcs run from fine to coarse, so each pins the
    motion down well enough to count whole turns across the next."""
    first = arcs[0]
    k = np.argmin(abs(first[:, JD] - NOW))
    l0, n = longitude(first)[k] - np.median(first[:, N]) * (first[k, JD] - NOW), np.median(first[:, N])
    reach = 5 * (first[1, JD] - first[0, JD])
    for rows in arcs:
        t, l = rows[:, JD] - NOW, longitude(rows)
        ts, ls = [], []
        for k in np.argsort(abs(t)):
            ts.append(t[k])
            ls.append(l[k] + 360 * round((l0 + n * t[k] - l[k]) / 360))
            if abs(t[k]) > reach and len(ts) % 5 == 0:
                n, l0 = np.polyfit(ts, ls, 1)
        n, l0 = np.polyfit(ts, ls, 1)
        reach = abs(t).max()
    rows = arcs[-1]
    i, om = rows[:, IN] * D, rows[:, OM] * D
    pole = np.stack([np.sin(i) * np.sin(om), -np.sin(i) * np.cos(om), np.cos(i)], 1).mean(0)
    pole /= np.linalg.norm(pole)
    ecc = (rows[:, EC] * np.exp(1j * (way(rows) * rows[:, OM] + rows[:, W]) * D)).mean()
    node, periapsis = math.degrees(math.atan2(pole[0], -pole[1])) % 360, math.degrees(np.angle(ecc)) % 360
    return dict(a=round(float(rows[:, A].mean()), 3), e=round(float(abs(ecc)), 5), i=round(math.degrees(math.acos(pole[2])), 5), om=round(node, 5),
                w=round((periapsis - way(rows) * node) % 360, 5), ma=round(float(l0 - periapsis) % 360, 5), n=round(float(n), 10), epoch=NOW - J2000)


def near(rows, days):
    return rows[abs(rows[:, JD] - NOW) < days]


def add_libration(el, rows, amplitude, years):
    """Mimas swings back and forth around its mean place over 71 years, because of Tethys."""
    t, l = rows[:, JD] - NOW, longitude(rows)
    wave = lambda period: 2 * np.pi * t / period
    best = (9,)
    for n in np.arange(el["n"] - 0.004, el["n"] + 0.004, 0.0001):
        for phase in np.linspace(0, 2 * np.pi, 24, endpoint=False):
            z = np.exp(1j * D * (l - n * t - amplitude * np.sin(wave(years * 365.25) + phase))).mean()
            best = min(best, (1 - abs(z), n, phase, math.degrees(np.angle(z))))
    _, n, phase, start = best
    guess = start + n * t + amplitude * np.sin(wave(years * 365.25) + phase)
    y = guess + (l - guess + 180) % 360 - 180
    fits = []
    for period in np.linspace(years - 2, years + 2, 161) * 365.25:
        m = np.stack([np.ones_like(t), t, np.sin(wave(period)), np.cos(wave(period))], 1)
        c = np.linalg.lstsq(m, y, rcond=None)[0]
        fits.append((np.std(m @ c - y), period, *c))
    _, period, l0, n, s, c = min(fits)
    el.update(ma=round(float(l0 - el["om"] - el["w"]) % 360, 5), n=round(float(n), 10),
              lib=[round(float(np.hypot(s, c)), 3), round(float(period), 1), round(math.degrees(math.atan2(c, s)), 3)])


def moons():
    ids = dict(phobos=401, deimos=402, io=501, europa=502, ganymede=503, callisto=504, amalthea=505, mimas=601, enceladus=602, tethys=603, dione=604,
               rhea=605, titan=606, hyperion=607, iapetus=608, phoebe=609, ariel=701, umbriel=702, titania=703, oberon=704, miranda=705, triton=801,
               nereid=802, proteus=808, charon=901, nix=902, hydra=903)
    out = {}
    for name, number in ids.items():
        # Pluto's small moons circle the point between Pluto and Charon, not Pluto
        center = "500@9" if name in ("nix", "hydra") else f"500@{number // 100}99"
        long = horizons(str(number), center, "1950-01-01", "2100-01-01", "73 d")
        out[name] = mean_orbit(horizons(str(number), center, "2026-12-01", "2027-01-20", "3 h" if name == "phobos" else "1 d"),
                               horizons(str(number), center, "2024-01-01", "2030-01-01", "7 d"), near(long, 12000))
        if name == "mimas":
            add_libration(out[name], long, 43.6, 70.6)
    return out


def dwarfs():
    ids = dict(ceres=("1;", "500@10"), vesta=("4;", "500@10"), haumea=("136108;", "500@0"), makemake=("136472;", "500@0"), eris=("136199;", "500@0"))
    return {k: mean_orbit(near(horizons(body, center, "1950-01-01", "2100-01-01", "1 y"), 9200)) for k, (body, center) in ids.items()}


def comet(row):
    """An orbit counted from its closest approach to the Sun."""
    e, a = row[EC], row[2] / (1 - row[EC])
    return dict(a=round(a), e=round(e, 7), i=round(row[IN], 4), om=round(row[OM], 4), w=round(row[W], 4), ma=0,
                n=round(GAUSS / abs(a / AU) ** 1.5, 10), epoch=round(row[6] - J2000, 3))


def comets():
    at = lambda des, a, b: [comet(horizons(f"DES={des};CAP;NOFRAG", "500@10", a, b, "1 d")[0])]
    returns = {}
    for row in horizons("DES=1P;CAP;NOFRAG", "500@10", "1680-01-01", "2140-01-01", "180 d"):
        visit = round(row[6] / 9000)  # rows of one visit share a perihelion date; keep the row closest to it
        if visit not in returns or abs(row[JD] - row[6]) < abs(returns[visit][JD] - returns[visit][6]):
            returns[visit] = row
    return dict(halley=[comet(r) for r in returns.values()], encke=at("2P", "2027-02-10", "2027-02-11"),
                halebopp=at("C/1995 O1", "1997-04-01", "1997-04-02"), atlas=at("C/2025 N1", "2025-10-29", "2025-10-30"))


def thin_out(rows, allowed):
    """Keep the fewest state vectors that a cubic curve can join without straying more than allowed."""
    t, p, v = rows[:, 0], rows[:, 1:4], rows[:, 4:7]

    def close(a, b):
        h, m = t[b] - t[a], slice(a, b + 1)
        s = ((t[m] - t[a]) / h)[:, None]
        curve = (2 * s**3 - 3 * s**2 + 1) * p[a] + (s**3 - 2 * s**2 + s) * h * v[a] + (3 * s**2 - 2 * s**3) * p[b] + (s**3 - s**2) * h * v[b]
        return (np.linalg.norm(curve - p[m], axis=1) < allowed(p[m])).all()

    keep = [0]
    while keep[-1] < len(t) - 1:
        lo, hi = keep[-1] + 1, min(len(t) - 1, keep[-1] + 600)
        while lo < hi:
            mid = (lo + hi + 1) // 2
            lo, hi = (mid, hi) if close(keep[-1], mid) else (lo, mid - 1)
        keep.append(lo)
    return rows[keep]


def tracks():
    planets = dict(jupiter=599, saturn=699, uranus=799, neptune=899, pluto=999, earth=399)
    # name: Horizons id, daily from/to, then monthly to, and the planets it passed
    craft = dict(
        voyager1=("-31", "1977-09-06", "1981-01-01", "2060-01-01", dict(jupiter=("1979-02-25", "1979-03-15"), saturn=("1980-11-06", "1980-11-19"))),
        voyager2=("-32", "1977-08-21", "1989-12-31", "2060-01-01", dict(jupiter=("1979-07-01", "1979-07-19"), saturn=("1981-08-20", "1981-09-01"),
                                                                         uranus=("1986-01-19", "1986-01-30"), neptune=("1989-08-20", "1989-08-30"))),
        newhorizons=("-98", "2006-01-20", "2016-01-01", "2030-01-01", dict(jupiter=("2007-02-14", "2007-03-15"), pluto=("2015-07-10", "2015-07-18"))),
        pioneer10=("-23", "1972-03-04", "1974-12-31", "2049-01-01", dict(jupiter=("1973-11-27", "1973-12-11"))),
        pioneer11=("-24", "1973-04-07", "1980-01-01", "2049-01-01", dict(jupiter=("1974-11-27", "1974-12-09"), saturn=("1979-08-27", "1979-09-06"))),
        apophis=("99942;", "2024-01-01", "2034-01-01", None, dict(earth=("2029-04-08", "2029-04-19"))))
    out = {}
    for name, (body, start, middle, end, passes) in craft.items():
        path = horizons(body, "500@10", start, middle, "1 d", "VECTORS", "AU-D")
        if end:
            later = horizons(body, "500@10", middle, end, "30 d", "VECTORS", "AU-D")
            path = np.concatenate([path, later[later[:, 0] > path[-1, 0]]])
        path = thin_out(path, lambda p: 0.0006 * np.maximum(1, np.linalg.norm(p, axis=1) / 5) if end else np.full(len(p), 0.0004))
        flybys = []
        for planet, (a, b) in passes.items():
            rows = horizons(body, f"500@{planets[planet]}", a, b, "20 m", "VECTORS", "AU-D")
            rows[:, 1:] *= AU
            rows = thin_out(rows, lambda p: 0.004 * np.linalg.norm(p, axis=1))
            flybys.append(dict(planet=planet, nodes=[[round(r[0] - J2000, 4), *(round(x, 1) for x in r[1:4]), *(round(x) for x in r[4:7])] for r in rows]))
        out[name] = dict(path=[[round(r[0] - J2000, 1), *(round(x, 6) for x in r[1:4]), *(round(x, 8) for x in r[4:7])] for r in path], flybys=flybys)
    return out


def small_bodies():
    """8 x uint16 per object: log2(a), e, i, node, periapsis, mean anomaly, brightness H, group."""
    groups = [("belt", "IMB,MBA,OMB,MCA", 14, 0), ("trojans", "TJN", 14.3, 1), ("near", "AMO,APO,ATE,IEO", 19, 2), ("centaurs", "CEN", None, 3), ("distant", "TNO", None, 4)]
    rows = []
    for name, classes, faintest, group in groups:
        q = {"fields": "epoch,a,e,i,om,w,ma,H", "sb-kind": "a", "sb-class": classes}
        if faintest:
            q["sb-cdata"] = json.dumps({"AND": [f"H|LT|{faintest}"]})
        for r in json.loads(ask(f"sbdb_{name}.json", "https://ssd-api.jpl.nasa.gov/sbdb_query.api", q))["data"]:
            if None in r[:7]:
                continue
            epoch, a, e, i, om, w, ma = map(float, r[:7])
            if e < 0.985 and 0.3 < a < 1500:
                rows.append((math.log2(a), e, i, om % 360, w % 360, (ma + GAUSS / a**1.5 * (NOW - epoch)) % 360, float(r[7] or 12), group))
    rows = np.random.default_rng(7).permutation(np.array(rows))
    lo, hi = np.array([-2, 0, 0, 0, 0, 0, -2, 0.0]), np.array([12, 1, 180, 360, 360, 360, 34, 255.0])
    np.clip(np.round((rows - lo) / (hi - lo) * 65535), 0, 65535).astype("<u2").tofile(ROOT / "public/data/smallbodies.bin")
    return len(rows)


def write(file, value, deep):
    """JSON with one line for each innermost record."""
    def show(v, depth):
        if depth == deep or not isinstance(v, (dict, list)):
            return json.dumps(v)
        pad = "  " * (depth + 1)
        items = [f'{pad}{json.dumps(k)}: {show(x, depth + 1)}' for k, x in v.items()] if isinstance(v, dict) else [pad + show(x, depth + 1) for x in v]
        ends = "{}" if isinstance(v, dict) else "[]"
        return ends[0] + "\n" + ",\n".join(items) + "\n" + "  " * depth + ends[1]
    (ROOT / file).write_text(show(value, 0) + "\n")


if __name__ == "__main__":
    write("src/data/orbits.json", dict(moons=moons(), dwarfs=dwarfs(), comets=comets()), 2)
    write("src/data/craft.json", tracks(), 3)
    print(small_bodies(), "small bodies")
