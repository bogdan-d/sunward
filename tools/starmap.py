# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy"]
# ///
"""Merge the census of everything within 100 light years, the naked-eye stars and all stars with known planets into public/data/starmap.*

    uv run tools/starmap.py

Temperatures, sizes and masses come from the planet archive where somebody has worked them out, and otherwise from colour and
brightness through the dwarf sequence of Pecaut and Mamajek. Nearest first.
"""
import csv
import gzip
import json
import math
import os
import re
import zlib
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from catalogs import scene

RAW = Path(os.environ.get("SOLAR_RAW", Path.home() / ".cache/solar-system-assets/raw"))
OUT = Path(__file__).resolve().parent.parent / "public/data"
LIGHT_YEAR = 3.26156
NEAR = 100 / LIGHT_YEAR
EARTHS = 332946  # in the Sun
PAIR = 500  # AU: closer stars make one system
DWARF, GIANT, WHITE, BROWN, NEUTRON = range(5)

GREEK = dict(zip("Alp Bet Gam Del Eps Zet Eta The Iot Kap Lam Mu Nu Xi Omi Pi Rho Sig Tau Ups Phi Chi Psi Ome".split(),
                 "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho Sigma Tau Upsilon Phi Chi Psi Omega".split()))
OF = dict(line.split(" ", 1) for line in """And Andromedae
Ant Antliae
Aps Apodis
Aqr Aquarii
Aql Aquilae
Ara Arae
Ari Arietis
Aur Aurigae
Boo Boötis
Cae Caeli
Cam Camelopardalis
Cnc Cancri
CVn Canum Venaticorum
CMa Canis Majoris
CMi Canis Minoris
Cap Capricorni
Car Carinae
Cas Cassiopeiae
Cen Centauri
Cep Cephei
Cet Ceti
Cha Chamaeleontis
Cir Circini
Col Columbae
Com Comae Berenices
CrA Coronae Australis
CrB Coronae Borealis
Crv Corvi
Crt Crateris
Cru Crucis
Cyg Cygni
Del Delphini
Dor Doradus
Dra Draconis
Equ Equulei
Eri Eridani
For Fornacis
Gem Geminorum
Gru Gruis
Her Herculis
Hor Horologii
Hya Hydrae
Hyi Hydri
Ind Indi
Lac Lacertae
Leo Leonis
LMi Leonis Minoris
Lep Leporis
Lib Librae
Lup Lupi
Lyn Lyncis
Lyr Lyrae
Men Mensae
Mic Microscopii
Mon Monocerotis
Mus Muscae
Nor Normae
Oct Octantis
Oph Ophiuchi
Ori Orionis
Pav Pavonis
Peg Pegasi
Per Persei
Phe Phoenicis
Pic Pictoris
Psc Piscium
PsA Piscis Austrini
Pup Puppis
Pyx Pyxidis
Ret Reticuli
Sge Sagittae
Sgr Sagittarii
Sco Scorpii
Scl Sculptoris
Sct Scuti
Ser Serpentis
Sex Sextantis
Tau Tauri
Tel Telescopii
Tri Trianguli
TrA Trianguli Australis
Tuc Tucanae
UMa Ursae Majoris
UMi Ursae Minoris
Vel Velorum
Vir Virginis
Vol Volantis
Vul Vulpeculae""".split("\n"))
# Names that astronomers use for near and faint stars, by Gliese number.
CALLED = {"411": "Lalande 21185", "65": "Luyten 726-8", "729": "Ross 154", "905": "Ross 248", "866": "EZ Aquarii", "725": "Struve 2398", "15": "Groombridge 34",
          "1111": "DX Cancri", "54.1": "YZ Ceti", "273": "Luyten’s Star", "825": "Lacaille 8760", "860": "Kruger 60", "234": "Ross 614", "628": "Wolf 1061",
          "35": "Van Maanen’s Star", "473": "Wolf 424", "406": "Wolf 359", "551": "Proxima Centauri", "699": "Barnard’s Star", "191": "Kapteyn’s Star", "388": "AD Leonis", "873": "EV Lacertae"}
# The nine with their own page in src/sim/neighbours.ts
OWN = {"HIP 71683": "alpha", "HIP 70890": "proxima", "HIP 87937": "barnard", "HIP 16537": "epsilon", "HIP 114046": "lacaille", "HIP 57548": "ross", "Teegarden's Star": "teegarden", "HIP 113020": "gliese", "TRAPPIST-1": "trappist"}
# Companions that no survey in this mix lists: name, kelvin, size, mass, AU, eccentricity
BESIDE = {"HIP 32349": ("Sirius B", 25000, 0.0084, 1.018, 19.8, 0.591), "HIP 37279": ("Procyon B", 7740, 0.0123, 0.602, 15.1, 0.41),
          "HIP 24608": ("Capella B", 5730, 8.83, 2.48, 0.74, 0), "Kepler-16": ("Kepler-16 B", 3311, 0.2262, 0.2026, 0.2243, 0.159), "Kepler-34": ("Kepler-34 B", 5867, 1.0927, 1.0208, 0.2288, 0.521)}


def number(text):
    try:
        return float(text)
    except (TypeError, ValueError):
        return math.nan


rows = [r for r in (line.split() for line in open(RAW / "starmap/mamajek.txt") if re.match(r"^[OBAFGKML][\d.]+V ", line)) if len(r) > 30]
table = {k: np.array([number(r[i]) for r in rows]) for k, i in dict(T=1, BC=3, R=6, MV=7, BV=8, C=11, MG=13, M=30).items()}


def sequence(x, y):
    """Interpolate one column of the dwarf sequence against another."""
    a, b = table[x], table[y]
    ok = np.isfinite(a) & np.isfinite(b)
    order = np.argsort(a[ok], kind="stable")
    return lambda v: float(np.interp(v, a[ok][order], b[ok][order]))


bright_to_kelvin, bright_to_size, bright_to_mass = sequence("MG", "T"), sequence("MG", "R"), sequence("MG", "M")
colour_to_bright, colour_to_kelvin, kelvin_to_bc = sequence("C", "MG"), sequence("C", "T"), sequence("T", "BC")
bv_to_kelvin, kelvin_to_size, kelvin_to_mass, mass_to_kelvin, mass_to_size = sequence("BV", "T"), sequence("T", "R"), sequence("T", "M"), sequence("M", "T"), sequence("M", "R")


def evolved(kelvin, absolute):
    """Size from brightness and temperature. The mass of a star that has left the main sequence is a guess."""
    light = 10 ** (-0.4 * (absolute + kelvin_to_bc(kelvin) - 4.74))
    size = math.sqrt(light) / (kelvin / 5772) ** 2
    return size, min(25, max(0.9, 0.9 + 0.22 * light ** 0.27)), light


def gaia():
    for r in csv.DictReader(open(RAW / "starmap/gcns.csv")):
        plx, g, c = float(r["parallax"]), number(r["phot_g_mean_mag"]), number(r["phot_bp_mean_mag"]) - number(r["phot_rp_mean_mag"])
        if plx < 1000 / NEAR or not math.isfinite(g):
            continue
        absolute = g + 5 * math.log10(plx / 100)
        v = g + 0.02704 - 0.01424 * c + 0.2156 * c * c - 0.01426 * c ** 3 if math.isfinite(c) and c < 5 else g + 3.5
        # Back to where it stood in 2000, as in the other catalogues.
        dec = float(r["dec"]) - float(r["pmdec"]) * 16 / 3.6e6
        ra = float(r["ra"]) - float(r["pmra"]) * 16 / 3.6e6 / math.cos(math.radians(dec))
        s = dict(key="Gaia DR3 " + r["source_id"], ra=ra, dec=dec, pc=1000 / plx, v=v, names=[], move=math.hypot(float(r["pmra"]), float(r["pmdec"])) / 1000)
        # The census is unsure of the hottest ones, but nothing else so faint is so blue.
        if number(r["wd_prob"]) > 0.5 or c < 1.2 and absolute > 9.3 + 3.2 * c:
            s.update(kind=WHITE, kelvin=float(np.interp(c if math.isfinite(c) else 0.5, [-0.5, -0.3, -0.1, 0, 0.2, 0.5, 0.8, 1.1, 1.5, 2], [60000, 20000, 13000, 11000, 9000, 7500, 6300, 5400, 4600, 4000])), size=0.0127, mass=0.6)
        elif math.isfinite(c) and absolute < colour_to_bright(c) - 1.5 and absolute < 6:
            kelvin = colour_to_kelvin(c)
            size, mass, _ = evolved(kelvin, absolute + v - g)
            s.update(kind=GIANT if size > 4 else DWARF, kelvin=kelvin, size=size, mass=mass)
        else:
            s.update(kind=BROWN if absolute > 16.5 else DWARF, kelvin=bright_to_kelvin(absolute), size=bright_to_size(absolute), mass=bright_to_mass(absolute))
            if absolute > 16.5:
                s["mass"] = round(float(np.interp(absolute, [16.5, 18.5, 22], [0.075, 0.06, 0.035])), 3)
        yield s


def hyg():
    for r in csv.DictReader(gzip.open(RAW / "starmap/hyg.csv.gz", "rt", encoding="utf-8")):
        if r["proper"] == "Sol":
            continue
        names = []
        gliese = re.sub(r"^(Gl|GJ|NN|Wo) ", "", r["gl"])
        base = re.sub(r"(?<=\d)[A-C]+$", "", gliese)
        if r["proper"]:
            names.append(r["proper"].replace("'", "’"))
        elif base in CALLED:
            names.append(CALLED[base] + gliese[len(base):].replace("A", "").rjust(0) if gliese == base or gliese.endswith("A") else CALLED[base] + " " + gliese[len(base):])
        greek, _, index = r["bayer"].partition("-")
        if greek in GREEK and r["con"] in OF:
            names.append(GREEK[greek] + index.translate(str.maketrans("123456789", "¹²³⁴⁵⁶⁷⁸⁹")) + " " + OF[r["con"]])
        elif r["flam"] and r["con"] in OF:
            names.append(r["flam"] + " " + OF[r["con"]])
        if gliese:
            names.append("Gliese " + re.sub(r"(?<=\d)(?=[A-C])", " ", gliese))
        if r["hd"]:
            names.append("HD " + r["hd"])
        elif r["hip"]:
            names.append("HIP " + r["hip"])
        yield dict(hip=r["hip"], ra=float(r["ra"]) * 15, dec=float(r["dec"]), pc=float(r["dist"]), v=float(r["mag"]), bv=number(r["ci"]), spect=r["spect"], names=names, proper=bool(r["proper"]),
                   key="HIP " + r["hip"] if r["hip"] else "GL " + gliese if gliese else "HD " + r["hd"], move=math.hypot(number(r["pmra"]) or 0, number(r["pmdec"]) or 0) / 1000)


def guess_distance(o):
    """Parsecs to a bright star too far for a parallax, from how bright its class is. Dust between is taken from its colour."""
    kind, spect = o["spect"][:1], o["spect"]
    lit = -7.5 if "Ia" in spect else -5.3 if "Iab" in spect else -4.6 if "Ib" in spect else -2.6 if "II" in spect and "III" not in spect else None
    plain = {"O": -0.3, "B": -0.18, "A": 0.05, "F": 0.35, "G": 0.85, "K": 1.3, "M": 1.65}.get(kind, 0.3)
    if lit is None:
        lit = {"O": -5, "B": -2.2, "A": 0.6, "F": 2.2}.get(kind, 0.3) - (0.9 if "III" in spect or "IV" in spect else 0)
    red = max(0, min(1.6, (o["bv"] if math.isfinite(o["bv"]) else plain) - plain))
    return min(3000, 10 ** ((o["v"] - lit - 3.1 * red) / 5 + 1))


def from_colour(s):
    """A star that only the older catalogues know."""
    bv, absolute = s["bv"] if math.isfinite(s["bv"]) else 0.6, s["v"] - 5 * math.log10(s["pc"] / 10)
    kelvin = bv_to_kelvin(bv) if bv < 0.05 else 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
    if s["spect"].startswith("D"):
        return dict(kind=WHITE, kelvin=kelvin, size=0.0127, mass=0.6)
    size, mass, light = evolved(kelvin, absolute)
    plain = kelvin_to_size(kelvin)
    # A red star so large is an unresolved colour error when it is faint.
    if size < plain * 2.2:
        return dict(kind=DWARF, kelvin=kelvin, size=max(size, plain * 0.7), mass=kelvin_to_mass(kelvin) * (max(size, plain * 0.7) / plain) ** 0.5)
    return dict(kind=GIANT if size > 4 else DWARF, kelvin=kelvin, size=size, mass=mass)


def unit(stars):
    return scene(np.array([s["ra"] for s in stars]), np.array([s["dec"] for s in stars]))


def match(stars, old):
    """Give the census its names. Both positions are for 2000, but the older lists are rough for some fast stars."""
    near = [o for o in old if o["pc"] < NEAR * 1.6 or "gl" in o["key"].lower() or o["v"] < 9]
    tree, where = cKDTree(unit(near)), unit(stars)
    offers = []
    for i, s in enumerate(stars):
        for j in tree.query_ball_point(where[i], math.radians((8 + 6 * s["move"]) / 3600 if s["v"] < 99 else 0)):
            o = near[j]
            if abs(o["v"] - s["v"]) < 1.6 and (o["pc"] > 9e4 or 0.6 < o["pc"] / s["pc"] < 1.7):
                offers.append((math.dist(where[i], tree.data[j]) * 2e5 + 4 * abs(o["v"] - s["v"]), i, j))
    given, taken = set(), set()
    for _, i, j in sorted(offers):
        if i in given or j in taken:
            continue
        given.add(i), taken.add(j)
        s, o = stars[i], near[j]
        s.update(names=o["names"], proper=o["proper"], hip=o["hip"], v=o["v"])
        o["used"] = True
    print("census", len(stars), "named from HYG", len(given))


def full(host):
    """The archive's name for a star, written out: eps Ind A is Epsilon Indi."""
    name = re.sub("^(GJ|Gl) ", "Gliese ", host).replace("'", "’").replace("star", "Star")
    m = re.match(r"^(\S+?)(0?[1-9])? (\w{3})( [A-C]+)?$", name)
    if m and m[3] in OF:
        first = {"alf": "Alpha", "tet": "Theta", "ksi": "Xi"}.get(m[1]) or GREEK.get(m[1].capitalize()[:3]) if m[1].islower() else m[1]
        if first:
            return first + (m[2] or "").strip("0").translate(str.maketrans("123456789", "¹²³⁴⁵⁶⁷⁸⁹") if m[1].islower() else {}) + " " + OF[m[3]] + (m[4] or "")
    return name


def planets():
    hosts = defaultdict(list)
    for r in csv.DictReader(open(RAW / "starmap/planets.csv")):
        if r["sy_dist"]:
            hosts[r["hostname"]].append(r)
    return hosts


def three(x):
    return float(f"{x:.4g}")


def describe(r, star):
    """One planet as [name, AU, days, eccentricity, mass, size, kelvin, year, flags]. Flags: 1 weighed, 2 weighed from one side only, 4 measured, 8 disputed."""
    days, a = number(r["pl_orbper"]), number(r["pl_orbsmax"])
    if not math.isfinite(a):
        a = (star["mass"] * (days / 365.25) ** 2) ** (1 / 3)
    if not math.isfinite(days):
        days = 365.25 * math.sqrt(a ** 3 / star["mass"])
    # A limit says nothing about the mass itself.
    mass, size = number(r["pl_bmasse"]) if r["pl_bmasselim"] == "0" or "PSR" in r["pl_name"] else math.nan, number(r["pl_rade"]) if r["pl_radelim"] == "0" else math.nan
    weighed, sized = math.isfinite(mass), math.isfinite(size) and "Calculated" not in r["pl_rade_reflink"]
    if weighed and math.isfinite(size) and mass / size ** 3 * 5.51 > 30 + 0.02 * mass and not r["pl_name"].startswith("PSR"):
        # Denser than iron under its own weight: one of the two is wrong, and the size is what was seen.
        mass, weighed = math.nan, False
    if not (math.isfinite(a) and a > 0) or not (math.isfinite(mass) or math.isfinite(size)):
        return None
    if not math.isfinite(size):
        size = mass ** 0.28 if mass < 2 else 1.0 * mass ** 0.57 if mass < 130 else 13
    if not math.isfinite(mass):
        mass = size ** 3.6 if size < 1.23 else size ** 1.75 if size < 14 else 300
    kelvin = number(r["pl_eqt"])
    if not math.isfinite(kelvin):
        kelvin = star["kelvin"] * math.sqrt(star["size"] * 695700 / (2 * a * 149597870.7))
    # No wider than its star lets it be at this distance
    limit = 0.8 * a * 23455 * (mass / EARTHS / (2.2 * star["mass"])) ** (1 / 3)
    if size > limit and not sized:
        size = limit
    known = (1 if weighed and r["pl_bmassprov"] in ("Mass", "Msin(i)/sin(i)") else 2 if weighed and r["pl_bmassprov"] == "Msini" else 0) + (4 if sized else 0) + (8 if r["pl_controv_flag"] == "1" else 0)
    return [r["pl_name"].replace(r["hostname"], full(r["hostname"])), three(a), three(days), round(min(0.95, number(r["pl_orbeccen"]) if r["pl_orbeccen"] else 0), 3), three(mass), three(size), round(kelvin), int(r["disc_year"]), known]


def main():
    old = list(hyg())
    stars = list(gaia())
    match(stars, old)
    for o in old:
        if o["pc"] > 9e4 and (o["v"] < 6.5 or o["proper"]):
            o["pc"], o["rough"] = guess_distance(o), True
        if "used" not in o and 0 < o["pc"] < 9e4 and (o["v"] < 6.5 or o["proper"]):
            stars.append({**o, **from_colour(o)})
    print("with the naked-eye stars", len(stars))

    by_key = {s["key"]: s for s in stars} | {"HIP " + s["hip"]: s for s in stars if s.get("hip")}
    hips = {"HIP " + o["hip"]: o for o in old if o["hip"]}
    heaven, place = cKDTree(unit(stars)), list(stars)

    def nearby(r):
        """The star on the list that stands where the archive has this host, if it is also as bright."""
        v = number(r["sy_vmag"])
        at = scene(float(r["ra"]), float(r["dec"]))
        found = [j for j in heaven.query_ball_point(at, math.radians(25 / 3600)) if abs(place[j]["v"] - v) < 0.8]
        return place[min(found, key=lambda j: abs(place[j]["v"] - v))] if found else None
    for host, found in planets().items():
        r = found[0]
        hip = re.sub(r" [A-C]+$", "", r["hip_name"])
        s = by_key.get(r["gaia_dr3_id"]) or by_key.get(hip) or nearby(r)
        if not s:
            o = hips.get(hip)
            s = dict(key=r["gaia_dr3_id"] or hip or host, ra=float(r["ra"]), dec=float(r["dec"]), pc=float(r["sy_dist"]), names=list(o["names"]) if o else [], proper=bool(o and o["proper"]), hip=o["hip"] if o else "", v=number(r["sy_vmag"]), kind=DWARF)
            mass = number(r["st_mass"])
            mass = mass if mass > 0 else 1
            s.update(mass=mass, kelvin=mass_to_kelvin(mass), size=mass_to_size(mass))
            if not math.isfinite(s["v"]):
                s["v"] = number(r["sy_gaiamag"]) if r["sy_gaiamag"] else 5 * math.log10(s["pc"] / 10) + 4.8 - 2.5 * math.log10(s["size"] ** 2 * (s["kelvin"] / 5772) ** 4)
            stars.append(s)
            by_key[s["key"]] = s
        for k, column, low in (("kelvin", "st_teff", 250), ("size", "st_rad", 0.005), ("mass", "st_mass", 0.01)):
            if number(r[column]) > low:
                s[k] = number(r[column])
        if host.startswith("PSR"):
            s.update(kind=NEUTRON, kelvin=600000, size=12 / 695700)
        elif s["kind"] != WHITE:
            s["kind"] = WHITE if s["size"] < 0.03 else GIANT if s["size"] > 4 else BROWN if s["mass"] < 0.075 else DWARF
        s["host"] = host
        s["names"] = list(dict.fromkeys([n for n in s["names"] if s.get("proper") and n == s["names"][0]] + [full(host)] + s["names"]))
        s["planets"] = [p for p in sorted((describe(p, s) for p in found), key=lambda p: p[1] if p else 0) if p]
    print("with planet hosts", len(stars), "hosts", sum("planets" in s for s in stars), "planets", sum(len(s.get("planets", ())) for s in stars))

    # Two stars that are close together are one place to visit.
    where = unit(stars)
    tree, gone, second = cKDTree(where), set(), {}
    for i in sorted(range(len(stars)), key=lambda i: stars[i]["v"]):
        s = stars[i]
        if i in gone or s["pc"] > 200:
            continue
        for j in sorted(tree.query_ball_point(where[i], PAIR / s["pc"] / 206265), key=lambda j: stars[j]["v"]):
            t = stars[j]
            if j == i or j in gone or j in second or "planets" in t and "planets" in s or abs(t["pc"] / s["pc"] - 1) > 0.08:
                continue
            apart = math.dist(where[i], where[j]) * 206265 * s["pc"]
            # The same star from two lists is not a pair.
            assert not (abs(s["v"] - t["v"]) < 0.05 and abs(s["kelvin"] / t["kelvin"] - 1) < 0.02 and apart < 60 and s["key"][:4] != t["key"][:4]), (s["names"], t["names"], apart)
            if "planets" in t:
                # The fainter one has the planets, so it is the one to stand at.
                if i not in second and apart > 0.5:
                    gone.add(i)
                    second[j] = [s["names"][0] if s["names"] else None, round(s["kelvin"]), three(s["size"]), three(s["mass"]), three(apart), 0]
                    break
                continue
            gone.add(j)
            if i not in second and apart > 0.5:
                second[i] = [None, round(t["kelvin"]), three(t["size"]), three(t["mass"]), three(apart), 0]
    for i, s in enumerate(stars):
        for key in ("HIP " + s.get("hip", ""), s.get("host")):
            if key in BESIDE:
                second[i] = list(BESIDE[key])
    print("pairs", len(second), "folded", len(gone))

    order = sorted((i for i in range(len(stars)) if i not in gone), key=lambda i: stars[i]["pc"])
    used, out = set(), []
    for i in order:
        s = stars[i]
        names = [re.sub(r"(?<=[\d ])A$", "", n).strip() for n in s["names"]]
        if "KOI-351" in names:
            names.insert(0, "Kepler-90")
        if not names:
            h, d = s["ra"] / 15, abs(s["dec"])
            for digits in range(3):
                name = f"Gaia J{int(h):02}{int(h * 60 % 60):02}" + (f"{int(h * 3600 % 60):02}" if digits else "") + ("+" if s["dec"] >= 0 else "−") + f"{int(d):02}{int(d * 60 % 60):02}" + (f"{int(d * 3600 % 60):02}" if digits else "") + ("B" if digits > 1 else "")
                if name not in used:
                    break
            names = [name]
        names = [n for k, n in enumerate(names) if n not in used and n.lower() not in [m.lower() for m in names[:k]]][:3] or [s["names"][0] + " B"]
        used.update(names)
        if i in second and not second[i][0]:
            second[i][0] = names[0] + " B"
        elif i in second and second[i][0] in names:
            second[i][0] += " A"
        out.append((i, names))
    n, pick = len(out), [stars[i] for i, _ in out]
    ids = np.array([zlib.crc32(s["key"].encode()) for s in pick], "<u4")
    assert len(set(ids.tolist())) == n, "two stars share an id"
    place = np.stack([where[i] * stars[i]["pc"] * LIGHT_YEAR for i, _ in out]).astype("<f4")
    log = lambda k: np.clip(np.round(np.log10([s[k] for s in pick]) * 2000), -32767, 32767).astype("<i2")
    kelvin = np.array([min(65535, s["kelvin"] / (10 if s["kind"] == NEUTRON else 1)) for s in pick]).round().astype("<u2")
    seen = np.clip(np.round((np.array([s["v"] for s in pick]) + 2) * 8), 0, 255).astype("u1")

    # The sky of stars.bin gets its depth, so that it can be drawn from another star.
    sky = list(csv.DictReader(open(RAW / "stars/stars.csv")))
    spot, bright = scene(np.array([float(r["ra_deg"]) for r in sky]), np.array([float(r["dec_deg"]) for r in sky])), np.array([float(r["vmag"]) for r in sky])
    far = np.zeros(len(sky), "<f4")
    known = [o for o in old if 0 < o["pc"] < 9e4]
    for source, reach, slack in ((known, 30, 1.0), (pick, 60, 1.3)):
        heaven = cKDTree(unit(source))
        for i, found in enumerate(heaven.query_ball_point(spot, math.radians(reach / 3600))):
            found = [j for j in found if abs(source[j]["v"] - bright[i]) < slack]
            if found:
                far[i] = source[min(found, key=lambda j: math.dist(heaven.data[j], spot[i]) * 2e5 + 5 * abs(source[j]["v"] - bright[i]))]["pc"] * LIGHT_YEAR
    print("sky stars with a distance", int((far > 0).sum()), "of", len(far))
    lines = json.load(open(OUT / "sky.json"))["segments"]
    ends = np.array(lines).reshape(-1, 3)
    visible = bright < 6.5
    heaven, depth = cKDTree(spot[visible]), far[visible]
    apart, nearest = heaven.query(ends)
    figures = [round(float(depth[j]), 2 if depth[j] < 200 else 0) if d < 0.006 else 0 for d, j in zip(apart, nearest)]
    print("figure ends with a distance", sum(f > 0 for f in figures), "of", len(figures))

    with open(OUT / "starmap.bin", "wb") as f:
        for part in (np.array([n, len(far)], "<u4"), place, far, ids, kelvin, log("size"), log("mass"), seen, np.array([s["kind"] for s in pick], "u1")):
            f.write(part.tobytes())
    index = {i: k for k, (i, _) in enumerate(out)}
    own = {}
    for k, (i, _) in enumerate(out):
        for key in ("HIP " + stars[i].get("hip", ""), stars[i].get("host")):
            if key in OWN:
                own[OWN[key]] = k
    assert len(own) == len(OWN), own
    json.dump({"names": "\n".join("|".join(names) for _, names in out), "own": own, "figures": figures,
               "second": {index[i]: v for i, v in second.items() if i in index},
               "planets": {k: stars[i]["planets"] for k, (i, _) in enumerate(out) if stars[i].get("planets")}},
              open(OUT / "starmap.json", "w"), separators=(",", ":"), ensure_ascii=False)
    print("stars", n, {k: int(sum(s["kind"] == v for s in pick)) for k, v in dict(dwarf=0, giant=1, white=2, brown=3, neutron=4).items()}, [(OUT / f"starmap.{e}").stat().st_size for e in ("bin", "json")])
    for name in ("Sirius", "Vega", "Betelgeuse", "Rigel", "Deneb", "Polaris", "Arcturus", "Wolf 359", "Tau Ceti", "Lalande 21185", "61 Cygni", "Capella", "Antares", "Kepler-16", "PSR B1257+12", "Barnard’s Star", "Teegarden’s Star", "Kepler-186", "Helvetios", "Algol"):
        k = next((k for k, (_, names) in enumerate(out) if name in names), None)
        if k is None:
            print("MISSING", name)
        else:
            s = pick[k]
            print(k, out[k][1], round(s["pc"] * LIGHT_YEAR, 1), "ly", round(s["kelvin"]), "K", three(s["size"]), "R", three(s["mass"]), "M", "v", round(s["v"], 1), "second", second.get(out[k][0]), "planets", len(s.get("planets", ())))


if __name__ == "__main__":
    main()
