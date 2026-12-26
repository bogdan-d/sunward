# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy"]
# ///
"""Pack stars, constellations, Saturn's ring profile and small-body shapes into public/data.

    uv run tools/catalogs.py
"""
import csv
import json
import os
from pathlib import Path

import numpy as np

RAW = Path(os.environ.get("SOLAR_RAW", Path.home() / ".cache/solar-system-assets/raw"))
OUT = Path(__file__).resolve().parent.parent / "public/data"
OUT.mkdir(parents=True, exist_ok=True)


def scene(ra, dec):
    """J2000 equatorial degrees to a unit vector on the scene axes (+Y is ecliptic north)."""
    ra, dec, e = np.radians(ra), np.radians(dec), np.radians(23.43929111)
    x, y, z = np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)
    return np.stack([x, z * np.cos(e) - y * np.sin(e), -(y * np.cos(e) + z * np.sin(e))], -1)


def stars():
    """8 bytes per star: direction as 3 x int16, magnitude and B-V colour as uint8."""
    rows = list(csv.DictReader(open(RAW / "stars/stars.csv")))
    pos = scene(np.array([float(r["ra_deg"]) for r in rows]), np.array([float(r["dec_deg"]) for r in rows]))
    mag = np.array([float(r["vmag"]) for r in rows])
    bv = np.array([float(r["bv"] or 0.6) for r in rows])
    out = np.zeros(len(rows), dtype=[("p", "<i2", 3), ("m", "u1"), ("c", "u1")])
    out["p"] = np.round(pos * 32767)
    out["m"] = np.clip(np.round((mag + 1.5) * 25), 0, 255)
    out["c"] = np.clip(np.round((bv + 0.4) * 100), 0, 255)
    out.tofile(OUT / "stars.bin")
    named = [[r["name"], *(round(float(v), 4) for v in p)] for r, p, m in zip(rows, pos, mag) if r["name"] and m < 2.3]
    print("stars", len(rows), "named", len(named))
    return named


def constellations(named):
    lines = json.load(open(RAW / "constellations/lines.json"))
    names = json.load(open(RAW / "constellations/names.json"))
    r = lambda p: [round(float(v), 4) for v in p]
    segments = [r(np.concatenate([scene(*a), scene(*b)])) for figure in lines.values() for line in figure for a, b in zip(line, line[1:])]
    labels = [[n["name"], *r(scene(n["ra"], n["dec"]))] for n in names]
    json.dump({"segments": segments, "names": labels, "stars": named}, open(OUT / "sky.json", "w"), separators=(",", ":"), ensure_ascii=False)
    print("constellation segments", len(segments), "names", len(labels))


def rings():
    """Saturn's rings from 66,900 to 141,000 km: sunlit natural colour (sRGB) in rgb, face-on opacity in alpha."""
    tau = np.genfromtxt(RAW / "saturn-ring-tau/tau.csv", delimiter=",", names=True)
    rgb = np.genfromtxt(RAW / "saturn-rings-pia11142/PIA11142_radial_profile.csv", delimiter=",", names=True)
    r = np.linspace(66900, 141000, 8192)
    t = np.interp(r, tau["radius_km"], tau["tau"])
    d_ring = 0.012 * np.exp(-((r - 71700) / 900) ** 2) + 0.006 * ((r > 66900) & (r < 74658))
    t = np.maximum(t, d_ring)
    t[r > 139900] = np.maximum(t[r > 139900], 0.10 * np.exp(-((r[r > 139900] - 140180) / 90) ** 2))  # the F ring, a little fuller than life
    c = np.stack([np.interp(r, rgb["radius_km"], rgb[k]) for k in "rgb"], -1)
    # the D ring is lost in the photo's black margin
    c = np.maximum(c, np.array([0.16, 0.15, 0.14]) * (r < 76000)[:, None])
    out = np.concatenate([np.clip(c / np.percentile(c, 99.5), 0, 1), (1 - np.exp(-t))[:, None]], -1)
    np.round(out * 255).astype("u1").tofile(OUT / "saturn-rings.bin")
    print("rings: mean opacity B", round(float((1 - np.exp(-t))[(r > 95000) & (r < 117000)].mean()), 2), "Cassini Division", round(float((1 - np.exp(-t))[(r > 118000) & (r < 121800)].mean()), 2))


def read_obj(path):
    rows = (l.split() for l in open(path))
    return np.array([[float(x) for x in r[1:4]] for r in rows if r and r[0].lower() == "v"])


def shape(name, radius_km, points=None, ellipsoid=None, lumps=0.0, seed=0, grid=False):
    """A 256 x 129 grid of surface radii (uint16, 32768 = the body's nominal radius), rows from north to south.
    grid: the points are listed by latitude and longitude, so they crowd together towards the poles."""
    lat = np.radians(np.linspace(90, -90, 129))[:, None]
    lon = np.radians(np.linspace(-180, 180, 256, endpoint=False))[None]
    d = np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.broadcast_to(np.sin(lat), (129, 256))], -1).reshape(-1, 3)
    if points is not None:
        points = np.unique(np.round(points, 6), axis=0) if grid else points
        rr = np.linalg.norm(points, axis=1)
        u = points / rr[:, None]
        across = np.hypot(u[:, 0], u[:, 1])
        area = np.where(across < 1e-6, np.pi / 4, across) if grid else np.ones(len(u))  # what each point stands for
        near = 300 if grid else 16
        r = np.empty(len(d))
        spread = 0.75 * np.sqrt(4 * np.pi / len(u))   # smooth over about one facet, so coarse models show no ridges
        for i in range(0, len(d), 2048):
            cosine = d[i:i + 2048] @ u.T
            k = np.argpartition(-cosine, near, axis=1)[:, :near]
            away2 = 2 - 2 * np.take_along_axis(cosine, k, 1)
            w = np.exp(-(away2 - away2.min(1, keepdims=True)) / (2 * spread ** 2)) * area[k]
            r[i:i + 2048] = (rr[k] * w).sum(1) / w.sum(1)
    else:
        r = 1 / np.sqrt(((d / np.array(ellipsoid)) ** 2).sum(1))
        rng = np.random.default_rng(seed)
        for _ in range(70):  # dents and bumps
            c = rng.normal(size=3); c /= np.linalg.norm(c)
            size = rng.uniform(0.12, 0.7)
            r *= 1 - lumps * size * rng.uniform(-0.45, 1) * np.exp(-((np.arccos(np.clip(d @ c, -1, 1)) / size) ** 2) * 2)
    out = np.clip(np.round(r / radius_km * 32768), 0, 65535).astype("<u2")
    (OUT / "shapes").mkdir(exist_ok=True)
    out.tofile(OUT / f"shapes/{name}.bin")
    print("shape", name, "radius range", round(r.min(), 3), round(r.max(), 3), "km")


if __name__ == "__main__":
    constellations(stars())
    rings()
    obj = lambda p: read_obj(RAW / p)
    shape("phobos", 11.08, obj("shape-phobos-gaskell/phobos_ver64q.tab.obj"))
    shape("deimos", 6.2, obj("shape-deimos-thomas/DEIMOS_K005_THO_V01.OBJ"), grid=True)
    shape("amalthea", 83.5, obj("amalthea-shape/Amalthea.obj"))
    shape("mimas", 198.2, obj("mimas-shape/mimas_ver64q.tab.obj"))
    shape("hyperion", 135, obj("hyperion-shape/hyperion_30k_plt.tab.obj"))
    shape("phoebe", 106.5, obj("phoebe-shape/phoebe_ver64q.tab.obj"))
    shape("vesta", 283.6, ellipsoid=(286.3, 278.6, 223.2), lumps=0.035, seed=4)
    shape("haumea", 774, ellipsoid=(1061, 844, 518))
    shape("proteus", 210, ellipsoid=(218, 208, 201), lumps=0.09, seed=8)
    shape("nereid", 170, ellipsoid=(178, 172, 160), lumps=0.05, seed=2)
    shape("nix", 19, ellipsoid=(24.8, 16.6, 15.6), lumps=0.10, seed=3)
    shape("hydra", 19, ellipsoid=(25.4, 18.0, 15.5), lumps=0.12, seed=6)
    shape("nucleus", 1, ellipsoid=(1.45, 0.82, 0.78), lumps=0.22, seed=12)
