# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pyvips", "rasterio", "openexr"]
# ///
"""Turn raw mission maps into the textures in public/textures.

    uv run tools/textures.py                 build everything
    uv run tools/textures.py mars jupiter    build some

Raw files are expected in $SOLAR_RAW. tools/sources.tsv lists where each one comes from.
Every output is equirectangular, 0 degrees longitude at the centre, east to the right, north up.
Relief maps hold the surface normal in red and green (east, north) and a second value in blue.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pyvips

RAW = Path(os.environ.get("SOLAR_RAW", Path.home() / ".cache/solar-system-assets/raw"))
OUT = Path(__file__).resolve().parent.parent / "public/textures"
recipes = {}


def recipe(fn):
    recipes[fn.__name__] = fn
    return fn


# --- reading and writing -------------------------------------------------------------------------

def to_np(v):
    a = v.numpy().astype(np.float32)
    return a[..., None] if a.ndim == 2 else a


def to_vips(a):
    return pyvips.Image.new_from_array(np.ascontiguousarray(a.astype(np.float32)))


def scale(a, w, kernel="lanczos3"):
    """Resize an array to w by w/2."""
    if a.shape[1] == w:
        return a
    v = to_vips(a)
    out = to_np(v.resize(w / v.width, vscale=(w // 2) / v.height, kernel=kernel))
    return out[: w // 2, :w]


def load(path, w, center=0, bands=3, nodata=None, crop=None):
    """Read a map as float32 0..1, resized to w by w/2 and rolled so 0 degrees is in the middle.
    With nodata set, also returns a validity mask."""
    path = RAW / path
    if path.suffix == ".tif":  # several of these are band-interleaved, which vips misreads
        import rasterio
        with rasterio.open(path) as src:
            count = min(src.count, bands)
            shape = (count, src.height, src.width)
            factor = max(1, src.width // w // 2)
            a = src.read(list(range(1, count + 1)), out_shape=(count, shape[1] // factor, shape[2] // factor),
                         resampling=rasterio.enums.Resampling.average if factor > 1 and nodata is None else rasterio.enums.Resampling.nearest)
        a = np.moveaxis(a, 0, -1)
    else:
        a = pyvips.Image.new_from_file(str(path)).numpy()
        a = a[..., None] if a.ndim == 2 else a[..., :bands]
    top = {np.dtype("uint8"): 255.0, np.dtype("uint16"): 65535.0}.get(a.dtype, 1.0)
    if crop:
        x0, y0, x1, y1 = crop
        a = a[y0:y1, x0:x1]
    mask = None
    if nodata is not None:
        mask = np.all(a != nodata, axis=-1, keepdims=True).astype(np.float32)
        a = a.astype(np.float32) / top
        soft = scale(mask, w, "linear")
        a = scale(a * mask, w, "linear") / np.maximum(soft, 1e-3)
        mask = (soft > 0.6).astype(np.float32)
    else:
        a = scale(a.astype(np.float32) / top, w)
    if center == 180:
        a = np.roll(a, w // 2, axis=1)
        mask = None if mask is None else np.roll(mask, w // 2, axis=1)
    if a.shape[-1] == 1 and bands == 3:
        a = np.repeat(a, 3, axis=-1)
    return (a, mask) if nodata is not None else a


def save(name, a, q=64, lo=1024):
    """Write the full map plus a small one that loads with the page."""
    for folder, img, quality in ((OUT, a, q), (OUT / "lo", scale(a, min(lo, a.shape[1])), min(q, 70))):
        folder.mkdir(parents=True, exist_ok=True)
        v = to_vips(np.clip(img, 0, 1) * 255 + 0.5).cast("uchar")
        v = v.copy(interpretation="srgb" if v.bands == 3 else "b-w")
        v.write_to_file(str(folder / f"{name}.avif"), Q=quality, effort=5, subsample_mode="off", strip=True)
    print(f"  {name}: {a.shape[1]}px, {(OUT / f'{name}.avif').stat().st_size / 1e6:.2f} MB", flush=True)


# --- image helpers -------------------------------------------------------------------------------

def blur(a, sigma):
    """Gaussian blur that wraps around in longitude."""
    pad = min(int(sigma * 3) + 1, a.shape[1] // 2)
    w = np.concatenate([a[:, -pad:], a, a[:, :pad]], axis=1)
    return to_np(to_vips(w).gaussblur(sigma, precision="approximate"))[:, pad:-pad]


def even(detail, sigma):
    """Give patches photographed at different resolutions the same contrast."""
    spread = np.sqrt(np.maximum(blur(detail * detail, sigma), 1e-7))
    return detail / (spread * 0.75 + spread.mean() * 0.25)


def lum(a):
    return (a[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]


def saturate(a, k):
    y = lum(a)
    return y + (a - y) * k


def smooth(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def lat(h):
    return (90 - (np.arange(h, dtype=np.float32) + 0.5) / h * 180)[:, None, None]


def lon(w):
    return ((np.arange(w, dtype=np.float32) + 0.5) / w * 360 - 180)[None, :, None]


def ramp(x, *stops):
    """Map a grey value through colour stops (position, r, g, b), colours 0..255."""
    s = np.array(stops, np.float32)
    return np.concatenate([np.interp(x, s[:, 0], s[:, c] / 255).astype(np.float32) for c in (1, 2, 3)], axis=-1)


def fill(a, mask):
    """Fill unmapped areas: a smooth extension of the surroundings, plus relief borrowed from the
    opposite hemisphere so the gap does not read as a blurred patch."""
    levels, h, m = [], a * mask, mask
    while min(h.shape[:2]) > 4:
        levels.append((h, m))
        half = lambda x: (x[0::2, 0::2] + x[1::2, 0::2] + x[0::2, 1::2] + x[1::2, 1::2]) / 4
        h, m = half(h), half(m)
    mean = h.sum((0, 1)) / m.sum()
    out = (h + mean * 0.08) / (m + 0.08)
    for h, m in reversed(levels):
        up = scale(out, h.shape[1], "linear")
        out = np.where(m > 0.999, h, h + up * (1 - m))
    high = (a - blur(a, a.shape[1] / 100)) * mask
    known, ok = blur(mask, a.shape[1] / 1024), smooth(0.9, 1.0, blur(mask, a.shape[1] / 128))
    rows = a.shape[0]
    shift = int(rows * 0.36) * (-1 if mask[: rows // 2].mean() < mask[rows // 2:].mean() else 1)
    near, near_ok = np.roll(high, (shift, a.shape[1] // 3), (0, 1)), np.roll(ok, (shift, a.shape[1] // 3), (0, 1))
    far, far_ok = high[::-1], ok[::-1]
    out = out + (far * far_ok + near * near_ok * (1 - far_ok)) * (1 - known)
    return a * known * mask + out * (1 - known * mask)


def relief(height_m, radius_km, exaggerate, blue=None):
    """Normals from elevation in metres, with a second channel in blue (height by default)."""
    h, w = height_m.shape[:2]
    z = height_m[..., 0]
    step = 2 * np.pi * radius_km * 1000 / w
    cos = np.maximum(np.cos(np.radians(lat(h)[..., 0])), 0.06)
    de = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) / (2 * step * cos)
    dn = np.empty_like(z)
    dn[1:-1] = (z[:-2] - z[2:]) / (2 * step)
    dn[0], dn[-1] = dn[1], dn[-2]
    fade = smooth(90, 86, np.abs(lat(h)[..., 0]))
    nx, ny = -de * exaggerate * fade, -dn * exaggerate * fade
    inv = 1 / np.sqrt(nx * nx + ny * ny + 1)
    if blue is None:
        lo, hi = np.percentile(z, [0.02, 99.98])
        blue = ((z - lo) / (hi - lo))[..., None]
    return np.concatenate([(nx * inv)[..., None] * 0.5 + 0.5, (ny * inv)[..., None] * 0.5 + 0.5, blue], -1)


def heal_seam(a, x, reach=360):
    """Fade out a vertical step in brightness or colour between two mosaics."""
    step = blur(a[:, x + 6:x + 60].mean(axis=1, keepdims=True).repeat(8, 1), 14)[:, :1] - blur(a[:, x - 60:x - 6].mean(axis=1, keepdims=True).repeat(8, 1), 14)[:, :1]
    d = (np.arange(a.shape[1]) - x)[None, :, None]
    ease = np.clip(1 - np.abs(d) / reach, 0, 1) ** 2 * 0.5
    return a + step * np.where(d < 0, ease, -ease).astype(np.float32)


def close_ring(a, ragged=6):
    """Make the left and right edges of a map meet: ease out any step, then replace the outermost columns, which are often ragged."""
    x = a.shape[1] // 2
    a = heal_seam(np.roll(a, x, axis=1), x)
    t = np.linspace(0, 1, 2 * ragged + 2, dtype=np.float32)[None, 1:-1, None]
    a[:, x - ragged:x + ragged] = a[:, x - ragged - 1:x - ragged] * (1 - t) + a[:, x + ragged:x + ragged + 1] * t
    return np.roll(a, -x, axis=1)


def calm_poles(a, start=60):
    """Towards the poles a map is squeezed sideways, which turns details into spokes. Blur every row by as much as it is squeezed."""
    h, w = a.shape[:2]
    f = np.fft.rfftfreq(w)[:, None]
    squeeze = 1 / np.maximum(np.cos(np.radians(lat(h)[:, 0, 0])), 1e-3) - 1 / np.cos(np.radians(start))
    for y in np.flatnonzero(squeeze > 0):
        a[y] = np.fft.irfft(np.fft.rfft(a[y], axis=0) * np.exp(-2 * (np.pi * 4 * squeeze[y] * f) ** 2), n=w, axis=0)
    return a


def parametric_rows(a, ratio, kind):
    """Planet maps list rows by planetographic or planetocentric latitude. A flattened sphere needs
    parametric latitude, so resample the rows. ratio is equatorial over polar radius."""
    h = a.shape[0]
    beta = np.radians(lat(h)[:, 0, 0])
    src = np.arctan(np.tan(beta) * (ratio if kind == "graphic" else 1 / ratio))
    y = np.clip((90 - np.degrees(src)) / 180 * h - 0.5, 0, h - 1)
    i = np.floor(y).astype(int)
    f = (y - i)[:, None, None].astype(np.float32)
    return a[i] * (1 - f) + a[np.minimum(i + 1, h - 1)] * f


def noise(w, octaves, seed, stretch=1.0):
    """Tileable value noise, 0..1, optionally stretched east-west."""
    rng = np.random.default_rng(seed)
    out, amp, total = np.zeros((w // 2, w, 1), np.float32), 1.0, 0.0
    for o in range(octaves):
        cells = 4 * 2 ** o
        g = rng.random((cells, max(4, int(2 * cells / stretch)), 1)).astype(np.float32)
        g = np.concatenate([g[:, -2:], g, g[:, :2]], axis=1)
        v = to_np(to_vips(g).resize(w / (g.shape[1] - 4), vscale=(w / 2) / cells, kernel="cubic"))
        x0 = (v.shape[1] - w) // 2
        out += amp * v[: w // 2, x0: x0 + w]
        total += amp
        amp *= 0.55
    return out / total


# --- the inner planets ---------------------------------------------------------------------------

@recipe
def mercury():
    base = load("mercury-sss/8k_mercury.jpg", 8192)
    loi, ok = load("mercury-loi/Mercury_MESSENGER_MDIS_Basemap_LOI_Mosaic_Global_166m.tif", 8192, bands=1, nodata=0)
    b = lum(base)
    sel = ok[..., 0] > 0
    l = (loi - loi[sel].mean()) / loi[sel].std() * b.std() * 1.35 + b.mean()
    y = np.where(ok > 0, b * 0.35 + l * 0.65, b)
    save("mercury", y * np.array([1.04, 1.0, 0.95], np.float32), lo=2048)
    dem = load_dem("mercury-dem/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif", 8192, center=180) * 0.5
    save("mercury-relief", relief(dem, 2439.4, 2.2), q=68)


def load_dem(path, w, center=0, nodata=-32768):
    import rasterio
    with rasterio.open(RAW / path) as src:
        a = src.read(1).astype(np.float32)[..., None]
    ok = (a != nodata).astype(np.float32)
    lo, hi = a[ok > 0].min(), a[ok > 0].max()
    m = scale(ok, w, "linear")
    a = scale((a - lo) / (hi - lo) * ok, w, "linear") / np.maximum(m, 1e-3)
    if m.min() < 0.999:
        a = fill(a, (m > 0.6).astype(np.float32))
    a = a * (hi - lo) + lo
    return np.roll(a, w // 2, axis=1) if center == 180 else a


@recipe
def venus():
    art = load("venus-clouds-sss/4k_venus_atmosphere.jpg", 4096)
    uv = load("venus-akatsuki-composite/venus_uvi365_composite_201605_2880x1440.png", 4096, bands=1) * 65535 / 40000
    uv = np.clip(uv, 0.5, 1.6)
    edge = smooth(60, 74, np.abs(lat(2048)))
    uv = uv * (1 - edge) + 1.02 * edge
    streaks = lum(art) / blur(lum(art), 40)
    y = 0.80 * uv ** 0.62 * streaks ** 0.8
    # the violet absorber makes dark areas yellower as well as darker
    col = ramp(y, (0.35, 158, 122, 74), (0.6, 205, 170, 112), (0.8, 236, 211, 160), (1.0, 252, 238, 208))
    save("venus", col, lo=2048)
    radar = load("venus-surface-sss/8k_venus_surface.jpg", 8192)[::-1, ::-1]
    save("venus-surface", radar)


@recipe
def earth():
    save("earth", load("earth-day-topo/world.topo.200408.3x21600x10800.jpg", 8192), q=76, lo=2048)
    night = load("earth-night-gray/BlackMarble_2016_3km_gray_geo.tif", 8192, bands=1)
    save("earth-night", np.clip((night - 0.018) / 0.982, 0, 1), q=72, lo=2048)
    clouds = load("earth-clouds-nasa/cloud_combined_8192.tif", 8192, bands=1)
    # the composite smears near the poles and leaves a bright haze over Antarctica
    l = lat(4096)
    polar = smooth(80, 88, np.abs(l))
    clouds = clouds * (1 - polar) + blur(clouds, 24) * polar * 0.8
    clouds = clouds * (1 - 0.55 * smooth(-66, -80, l))
    save("earth-clouds", clouds, q=62, lo=2048)
    elev = load("earth-elev/gebco_08_rev_elev_21600x10800.tif", 8192, bands=1) * 6400
    water = load("earth-water-sss/8k_earth_specular_map.tif", 8192, bands=1)
    save("earth-relief", relief(blur(elev, 1.1), 6371.0, 9, blue=water), q=68, lo=2048)


@recipe
def moon():
    a = load("moon-color-2025/lroc_color_16bit_srgb_8k.tif", 8192)
    a = saturate(a, 0.62)
    a = np.clip((a - 0.10) / 0.86, 0, 1) ** 1.18
    save("moon", a, lo=2048)
    import rasterio
    with rasterio.open(RAW / "moon-elevation-64/ldem_64_uint.tif") as src:
        h = src.read(1, out_shape=(4096, 8192), resampling=rasterio.enums.Resampling.average).astype(np.float32)[..., None]
    save("moon-relief", relief(h * 0.5, 1737.4, 1.9), q=68, lo=2048)


@recipe
def mars():
    a = load("mars-color-sss/8k_mars.jpg", 8192)
    # that map is crisp but far too orange; rebuild the colour from what orbiters see in natural light
    natural = ramp(lum(a), (0.08, 52, 41, 37), (0.24, 102, 75, 60), (0.40, 163, 112, 77), (0.58, 206, 154, 109),
                   (0.80, 232, 200, 166), (0.95, 246, 241, 236))
    save("mars", natural * 0.74 + saturate(a, 0.6) * np.array([0.94, 1.05, 1.04], np.float32) * 0.26, lo=2048)
    dem = np.fromfile(RAW / "mars-elevation-mola32/megt90n000fb.img", ">i2").reshape(5760, 11520, 1).astype(np.float32)
    dem = np.roll(scale(dem, 8192), 4096, axis=1)
    save("mars-relief", relief(dem, 3389.5, 3.4), q=68, lo=2048)


@recipe
def pluto_charon_triton():
    enc = lambda x: np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-6) ** (1 / 2.4) - 0.055).astype(np.float32)

    import rasterio
    with rasterio.open(RAW / "pluto-color-pds/nh_pluto_color_mosaic_half.tif") as src:
        red, blue = src.read(3), src.read(4)
    finish_new_horizons("pluto", red, blue, "pluto-mosaic/Pluto_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif", 180, enc, 1.05, 4096)
    raw = np.fromfile(RAW / "charon-color-pds/nh_charon_color_mosaic.img", "<f4").reshape(4, 1904, 3808)
    finish_new_horizons("charon", raw[2], raw[3], "charon-mosaic/Charon_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif", 0, enc, 1.45, 4096)

    a, m = load("triton-color/Triton_Voyager2_ClrMosaic_GlobalFill_600m.tif", 4096, nodata=0)
    a = fill(a, m)
    save("triton", saturate(a, 0.2) * np.array([1.10, 0.99, 0.95], np.float32) * 1.15)


@recipe
def ceres_vesta():
    g, m = load("ceres-mosaic/Ceres_Dawn_FC_DLR_global_20ppd_Oct2015.tif", 4096, center=180, bands=1, nodata=0)
    m = m * (g > 0.10) * (np.abs(lat(2048)) < 80)
    save("ceres", fill(g, m.astype(np.float32)) * np.array([0.93, 0.90, 0.86], np.float32) * 0.95)
    dem = load_dem("ceres-dem/Ceres_Dawn_FC_HAMO_DTM_DLR_Global_60ppd_Oct2016.tif", 4096, center=180)
    save("ceres-relief", relief(dem - blur(dem, 400), 470, 1.8), q=70)

    g, m = load("vesta-mosaic/Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd.tif", 4096, bands=1, nodata=0)
    m = m * (lat(2048) < 66)                                          # it was winter there when Dawn arrived
    save("vesta", fill(g, m) * np.array([1.05, 1.0, 0.93], np.float32) * 1.05)


@recipe
def martian_and_uranian_moons():
    save("phobos", load("phobos-mosaic-viking/Phobos_Viking_Mosaic_40ppd_DLRcontrol.tif", 4096, bands=1) * np.array([0.80, 0.74, 0.69], np.float32))
    d = load("nasa3d-deimos/Mars - Deimos.tif", 2048, bands=1)
    flat = blur(np.abs(d - blur(d, 2)), 9)
    d = fill(d, (blur((flat > 0.0035).astype(np.float32), 6) > 0.8).astype(np.float32))
    # this one was scanned in sheets: mend the joins at 50 degrees and the poles
    d = close_ring(d, 8)
    for y in (227, 796):
        d = heal_seam(d.transpose(1, 0, 2), y, 130).transpose(1, 0, 2)
        t = np.linspace(0, 1, 6, dtype=np.float32)[1:-1, None, None]
        d[y - 2:y + 2] = d[y - 3] * (1 - t) + d[y + 2] * t
    for rows in (d, d[::-1]):
        cap = smooth(83, 87, lat(1024))[:60]
        rows[:60] = rows[:60] * (1 - cap) + rows[30:50].mean() * cap
    save("deimos", d * np.array([0.86, 0.78, 0.71], np.float32))

    # Voyager 2 only saw the sunlit southern halves
    for name, tint, gain in (("Miranda", (1.0, 1.0, 0.99), 1.05), ("Ariel", (1.02, 1.0, 0.97), 1.12), ("Umbriel", (0.98, 0.98, 1.0), 0.62),
                             ("Titania", (1.05, 0.99, 0.94), 0.95), ("Oberon", (1.07, 0.98, 0.93), 0.85)):
        g, m = load(f"nasa3d-{name.lower()}/Uranus - {name}.tif", 2048, bands=1, nodata=0)
        solid = (blur(m, 3) > 0.97).astype(np.float32)
        save(name.lower(), close_ring(fill(g, solid)) * np.array(tint, np.float32) * gain, q=76)


def finish_new_horizons(name, red, blue, grey, center, enc, gain, w):
    ok = (red > 0) & (blue > 0) & (red < 5) & (blue < 5)
    rgb = np.stack([red, red * 0.45 + blue * 0.55, blue], -1)
    rgb = np.where(ok[..., None], rgb, 0).astype(np.float32)
    m = scale(ok[..., None].astype(np.float32), w, "linear")
    c = scale(rgb, w, "linear") / np.maximum(m, 1e-3)
    m = (m > 0.9).astype(np.float32)
    if center == 180:
        c, m = np.roll(c, w // 2, 1), np.roll(m, w // 2, 1)
    g, gm = load(grey, w, center=center, bands=1, nodata=0)
    both = m * gm
    sharp = g / np.maximum(blur(g * gm, 4) / np.maximum(blur(gm, 4), 1e-3), 0.02)
    y = np.where(both > 0, c * np.clip(sharp, 0.6, 1.5), c)
    # where only the grey map has data, give it the colour ratio of its surroundings
    base = fill(np.clip(enc(y * gain), 0, 1), m)
    grey_only = gm * (1 - m)
    level = blur(lum(base), 60)
    est = base * (1 - grey_only) + blur(base, 40) / np.maximum(blur(lum(base), 40), 1e-3) * np.clip(level + (g - blur(g, 60)) * 0.55, 0, 1) * grey_only
    save(name, saturate(fill(est, np.maximum(m, gm)), 1.7 if name == "pluto" else 1.25), q=70)


@recipe
def imagined():
    """Surfaces for worlds nobody has photographed up close."""
    w, h = 2048, 1024
    grid_lat, grid_lon = np.radians(lat(h)[:, 0]), np.radians(lon(w)[0])
    dirs = np.stack([np.cos(grid_lat) * np.cos(grid_lon).T, np.cos(grid_lat) * np.sin(grid_lon).T, np.repeat(np.sin(grid_lat), w, 1)], -1).astype(np.float32)

    def craters(count, seed, biggest, slope, floor):
        rng = np.random.default_rng(seed)
        height, dark = np.zeros((h, w), np.float32), np.zeros((h, w), np.float32)
        size = biggest * (1 - rng.random(count) * (1 - (0.012 / biggest) ** (-slope))) ** (-1 / slope) if slope > 0 else np.full(count, biggest)
        size = np.sort(np.clip(0.012 * (1 - rng.random(count)) ** (-1 / slope), 0.012, biggest))[::-1]
        for a in size:
            z = rng.uniform(-1, 1); t = rng.uniform(0, 2 * np.pi); r = np.sqrt(1 - z * z)
            c = np.array([r * np.cos(t), r * np.sin(t), z], np.float32)
            y0 = np.arcsin(z); reach = 2.2 * a
            i0, i1 = int(max(0, (np.pi / 2 - y0 - reach) / np.pi * h)), int(min(h, (np.pi / 2 - y0 + reach) / np.pi * h) + 1)
            x = np.arccos(np.clip(dirs[i0:i1] @ c, -1, 1)) / a
            bowl = np.where(x < 1, (x * x - 1) * 0.55, 0) + 0.28 * np.exp(-(((x - 1.02) / 0.2) ** 2)) + np.where(x >= 1, 0.05 * np.exp(-(x - 1) * 3), 0)
            inside = np.clip(1.15 - x, 0, 1)
            height[i0:i1] = height[i0:i1] * (1 - 0.8 * np.clip(inside * 3, 0, 1)) + bowl * a
            dark[i0:i1] = np.maximum(dark[i0:i1] * (1 - np.clip(inside * 2, 0, 1)), np.exp(-((x / floor) ** 4)))
        return height[..., None], dark[..., None]

    def solid(freq, octaves, seed):
        rng = np.random.default_rng(seed)
        out, amp, total = np.zeros((h, w), np.float32), 1.0, 0.0
        for _ in range(octaves):
            n = 64
            lattice = rng.random((n, n, n)).astype(np.float32)
            p = dirs * freq + 100.5
            i = np.floor(p).astype(int)
            f = p - i
            f = f * f * (3 - 2 * f)
            for dx in (0, 1):
                for dy in (0, 1):
                    for dz in (0, 1):
                        weight = np.abs(1 - dx - f[..., 0]) * np.abs(1 - dy - f[..., 1]) * np.abs(1 - dz - f[..., 2])
                        out += amp * weight * lattice[(i[..., 0] + dx) % n, (i[..., 1] + dy) % n, (i[..., 2] + dz) % n]
            total += amp
            amp *= 0.55
            freq *= 2.03
        return (out / total)[..., None]

    n1, n2 = solid(1.7, 7, 31), solid(5.0, 7, 32)
    ht, dark = craters(2600, 5, 0.30, 1.9, 0.55)
    tone = 0.55 + 0.09 * (n1 - 0.5) * 2 + 0.16 * (n2 - 0.5) * 2 - 0.07 * dark
    save("cratered", np.repeat(tone, 3, -1).astype(np.float32), q=78)
    save("cratered-relief", relief(((ht + 0.010 * n2) * 1e6).astype(np.float32), 1000, 1.0), q=80)
    ht, dark = craters(5200, 9, 0.26, 1.7, 0.5)
    tone = 0.66 + 0.16 * (n1 - 0.5) * 2 - 0.38 * dark
    save("sponge", np.repeat(tone, 3, -1).astype(np.float32), q=78)
    save("sponge-relief", relief(((ht * 0.95 + 0.006 * n2) * 1e6).astype(np.float32), 1000, 1.0), q=80)
    ht, dark = craters(420, 14, 0.09, 2.4, 0.6)
    plains = 0.80 + 0.13 * (n1 - 0.5) * 2 + 0.07 * (solid(4.0, 7, 44) - 0.5) * 2
    save("frosted", np.repeat(plains, 3, -1).astype(np.float32), q=80)
    save("frosted-relief", relief(((ht * 0.35 + 0.030 * solid(6.0, 7, 45)) * 1e6).astype(np.float32), 1000, 1.0), q=80)


# --- the giants ----------------------------------------------------------------------------------

@recipe
def jupiter():
    merge = load("jupiter-cassini-juno-bj/jupiter_map_css_plus_juno_bj.png", 8192, center=180)
    vivid = load("cassini-jupiter-pia07782/PIA07782.tif", 4096)
    vivid = scale(vivid, 8192)
    # take each latitude's palette from the richer Cassini map, detail and poles from the merge
    def stats(a):
        m = a.mean(axis=1, keepdims=True)
        s = a.std(axis=1, keepdims=True)
        k = np.hanning(41); k /= k.sum()
        f = lambda x: np.stack([np.convolve(np.pad(x[:, 0, c], 20, "edge"), k, "valid") for c in range(3)], -1)[:, None]
        return f(m), f(s)
    (mm, ms), (vm, vs) = stats(merge), stats(vivid)
    graded = (merge - mm) * np.clip(vs / ms, 0.8, 1.9) + vm
    w = smooth(68, 48, np.abs(lat(4096)))
    out = graded * w + saturate(merge, 0.72) * (1 - w)
    # the Great Red Spot was pale in 2000; bring it towards its present brick colour
    y, x = lat(4096), (lon(8192) - (-51.1) + 180) % 360 - 180
    d = np.sqrt((x / 9.2) ** 2 + ((y + 19.8) / 6.0) ** 2)
    spot = smooth(1.05, 0.55, d)
    out = out * (1 - spot) + out * np.array([1.0, 0.78, 0.62], np.float32) * spot
    out = saturate(out, 1.12)
    out = parametric_rows(out, 71492 / 66854, "centric")
    save("jupiter", out, q=70, lo=2048)


@recipe
def saturn():
    a = load("sss-saturn/8k_saturn.jpg", 4096)
    h, w = a.shape[:2]
    y, x = lat(h), lon(w)
    # that map paints storms over the north pole; replace the cap with the real hexagon at 78 N
    row = a[int((90 - 66) / 180 * h)].mean(axis=0)
    r = 90 - y
    hexagon = 12.0 / np.cos(np.radians((x + 180) % 60 - 30)) * np.cos(np.radians(30)) * 1.07
    n = noise(w, 7, 11, stretch=10)
    e = r - hexagon + (n - 0.5) * 0.7
    cap = row[None, None] * (0.93 + 0.12 * n)
    inside = smooth(0.5, -0.5, e)
    cap = cap * (1 - inside) + row * np.array([0.80, 0.83, 0.86], np.float32) * (0.90 + 0.2 * n) * inside
    cap = cap * (1 - 0.35 * np.exp(-((e / 0.55) ** 2)))              # the jet along the hexagon's edge
    cap = cap * (1 - 0.55 * smooth(2.6, 0.8, r))                     # the polar vortex
    t = smooth(66, 71, y)
    a = a * (1 - t) + cap.astype(np.float32) * t
    a = saturate(a, 1.1) * (0.985 + 0.03 * noise(w, 8, 5, stretch=24))
    save("saturn", a, q=82, lo=2048)


@recipe
def uranus():
    w, h = 2048, 1024
    y = lat(h)
    n = noise(w, 6, 3, stretch=30)
    base = np.array([155, 196, 205], np.float32) / 255
    cap = smooth(38, 62, y)                                          # bright methane-poor northern cap
    bands = 1 + 0.018 * np.sin(np.radians(y * 9)) + 0.012 * np.sin(np.radians(y * 23 + 40))
    a = base * bands * (0.985 + 0.03 * n)
    a = a * (1 - cap * 0.55) + np.array([196, 219, 218], np.float32) / 255 * cap * 0.55
    a = a * (1 - 0.05 * np.exp(-(((y - 45) / 6) ** 2)))
    save("uranus", np.broadcast_to(a, (h, w, 3)).astype(np.float32), q=88)


@recipe
def neptune():
    w, h = 4096, 2048
    y, x = lat(h), lon(w)
    n = noise(w, 8, 21, stretch=22)
    fine, streak = noise(w, 9, 22, stretch=9), noise(w, 10, 23, stretch=5)
    base = np.array([104, 157, 206], np.float32) / 255               # between true colour and Voyager's
    bands = 1 + 0.045 * np.sin(np.radians(y * 7 + 30)) + 0.03 * np.sin(np.radians(y * 17))
    a = base * bands * (0.95 + 0.10 * n)
    a = a * (1 - 0.16 * smooth(-55, -80, y) + 0.0)
    wx = x + 9 * (n - 0.5)
    y = y + 3.2 * (noise(w, 7, 24, stretch=6) - 0.5)
    def spot(px, py, sx, sy):
        return np.exp(-((((wx - px + 180) % 360 - 180) / sx) ** 2 + ((y - py) / sy) ** 2) ** 1.4)
    dark = spot(-40, 23, 13, 5.5)                                    # a northern dark spot, as Hubble has tracked since 2018
    a = a * (1 - 0.34 * dark * np.array([1.1, 1.0, 0.75], np.float32))
    wind = noise(w, 6, 25, stretch=16)
    torn = np.clip(0.55 * fine + 0.45 * streak + 0.5 * (wind - 0.5), 0, 1)
    wisps = np.zeros((h, w, 1), np.float32)
    for py, sy, px, sx, k in ((17, 2.6, -36, 34, 1.0), (31, 2.2, -128, 40, 0.8), (-42, 3.4, 62, 48, 0.9), (-36, 2.4, 128, 30, 0.8), (-46, 2.2, -72, 36, 0.8), (-70, 2.5, 20, 60, 0.5)):
        near = np.exp(-(((y - py) / sy) ** 2)) * np.exp(-((((x - px + 180) % 360 - 180) / sx) ** 2))
        wisps += k * near * smooth(0.50, 0.66, torn)
    a = a + np.array([0.50, 0.40, 0.27], np.float32) * np.clip(wisps * 1.25, 0, 1)
    save("neptune", a.astype(np.float32), q=84)


# --- moons of Jupiter ----------------------------------------------------------------------------

@recipe
def io():
    a = load("io-usgs-color/Io_Galileo_SSI_Global_Mosaic_ClrMerge_1km.tif", 8192)
    # the mosaic is browner than Io looks; pull it towards the natural-colour Galileo disc
    a = heal_seam(a, 4203)
    a = a * np.array([1.03, 1.09, 0.93], np.float32) * 1.13
    y = lum(a)
    save("io", saturate(a, 0.80) + 0.05 * smooth(0.55, 0.9, y))


@recipe
def europa():
    g, m = load("europa-usgs-grey/Europa_Voyager_GalileoSSI_global_mosaic_500m.tif", 8192, center=180, bands=1, nodata=0)
    g = fill(g, m)
    level = blur(g, 160)
    y = np.clip(0.64 + even(g - level, 120) * 0.085 + (level - level.mean()) * 0.9, 0, 1)
    dark = ramp(y, (0.18, 98, 70, 54), (0.42, 164, 134, 110), (0.6, 212, 200, 184), (0.75, 234, 231, 224), (1.0, 251, 251, 251))
    ice = smooth(35, 75, np.abs(lat(4096)))
    save("europa", dark * (1 - ice * np.array([0.05, 0.015, -0.02], np.float32)))


@recipe
def ganymede():
    c, m = load("ganymede-usgs-color/Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif", 8192, center=180, nodata=0)
    c = fill(c, m)
    g, gm = load("ganymede-usgs-grey/Ganymede_Voyager_GalileoSSI_global_mosaic_1km.tif", 8192, center=180, bands=1, nodata=0)
    detail = np.where(gm > 0, g / np.maximum(blur(g * gm, 6) / np.maximum(blur(gm, 6), 1e-3), 0.02), 1)
    c = c * (1 + (np.clip(detail, 0.6, 1.5) - 1) * 0.55)
    save("ganymede", saturate(c * np.array([1.06, 0.975, 0.93], np.float32), 0.8) * 1.12)


@recipe
def callisto():
    g, m = load("callisto-usgs-grey/Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif", 8192, center=180, bands=1, nodata=0)
    g = fill(g, m)
    level = blur(g, 220)
    y = np.clip(even(g - level, 160) * 0.075 + level * 0.4 + 0.19, 0, 1)
    save("callisto", ramp(y, (0.08, 36, 30, 26), (0.25, 82, 70, 58), (0.45, 142, 126, 108), (0.7, 208, 198, 184), (1.0, 250, 247, 240)))


# --- moons of Saturn -----------------------------------------------------------------------------

def icy(path, w, chroma, tint, gain, detail=None, contrast=1.0):
    """LPI maps show infrared, green and ultraviolet. Keep their brightness and a trace of their colour."""
    a = load(path, w, center=180)
    y = lum(a)
    if detail:
        d = load(detail, w, bands=1)
        y = blur(y, 5) * np.clip(d / np.maximum(blur(d, 5), 0.02), 0.5, 1.7) * 0.5 + y * 0.5
    y = np.clip((y - 0.5) * contrast + 0.5, 0.01, 1)
    return (y + (a - lum(a)) * chroma) * np.array(tint, np.float32) * gain


@recipe
def saturn_moons():
    save("mimas", load("mimas-pia17214/PIA17214.tif", 4096, bands=1) * np.array([1.0, 0.985, 0.96], np.float32) * 1.15)
    save("enceladus", 0.42 + 0.62 * icy("enceladus-lpi-color/PIA18435.tif", 8192, 0.20, (0.985, 1.0, 1.02), 1.05,
                                       "enceladus-usgs-grey/Enceladus_Cassini_mosaic_global_110m.tif", 1.15))
    save("tethys", icy("tethys-lpi-color/PIA18439.jpg", 4096, 0.16, (1.02, 1.0, 0.97), 1.28))
    save("dione", icy("dione-lpi-color/PIA18434.tif", 4096, 0.16, (1.02, 1.0, 0.97), 1.22))
    save("rhea", icy("rhea-lpi-color/PIA18438.tif", 4096, 0.14, (1.02, 1.0, 0.97), 1.2))
    save("iapetus", icy("iapetus-lpi-color/PIA18436.tif", 4096, 0.75, (1.03, 1.0, 0.95), 1.12))
    save("titan-surface", ramp(load("titan-pia22770/PIA22770.tif", 4096, center=180, bands=1),
                               (0.05, 38, 26, 16), (0.35, 96, 66, 38), (0.7, 176, 130, 78), (1.0, 236, 200, 140)))
    a, m = load("phoebe-map-pia07775/PIA07775.tif", 2048, bands=1, nodata=0, crop=(191, 186, 3067, 1622))
    m = m * (np.abs(lat(1024)) < 72)
    save("phoebe", calm_poles(close_ring(fill(a, m))) * np.array([0.86, 0.81, 0.76], np.float32))


# --- the sky -------------------------------------------------------------------------------------

@recipe
def milkyway():
    import OpenEXR
    a = np.asarray(OpenEXR.File(str(RAW / "milkyway-2020-8k/milkyway_2020_8k.exr")).channels()["RGB"].pixels, np.float32)
    a = np.maximum(a - 0.0011, 0) * 4.2                               # take out the uniform star haze
    save("milkyway", saturate(np.clip(a, 0, 1) ** (1 / 2.4), 1.15), q=48, lo=2048)


def run(name):
    print(name, flush=True)
    recipes[name]()


if __name__ == "__main__":
    names = sys.argv[1:] or list(recipes)
    with ProcessPoolExecutor(max_workers=min(6, len(names))) as pool:
        for f in [pool.submit(run, n) for n in names]:
            f.result()
