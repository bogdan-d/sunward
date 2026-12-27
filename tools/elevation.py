# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "rasterio"]
# ///
"""uv run tools/elevation.py — pack the numeric height grids for flight, from tools/sources.tsv."""

import gzip
import os
import warnings
from pathlib import Path

import numpy as np
import rasterio

RAW = Path(os.environ.get("SOLAR_RAW", Path.home() / ".cache/solar-system-assets/raw"))
OUT = Path(__file__).resolve().parents[1] / "public/data"


def grid(name, width):
    # The CGI Moon Kit has no embedded geotransform. All four grids span the whole globe, north up.
    with warnings.catch_warnings():
        if name.startswith("moon-"):
            warnings.simplefilter("ignore", rasterio.errors.NotGeoreferencedWarning)
        with rasterio.open(RAW / name) as src:
            return src.read(1, out_shape=(width // 2, width), out_dtype="float32",
                            resampling=rasterio.enums.Resampling.average)


def save(name, metres, rotate=False):
    if rotate:  # place the prime meridian at the centre, as in the colour maps
        metres = np.roll(metres, metres.shape[1] // 2, axis=1)
    heights = np.round(metres / 2).astype("<i2")
    packed = gzip.compress(heights.tobytes(), compresslevel=6, mtime=0)
    (OUT / f"{name}-heights.bin").write_bytes(packed)
    print(name, heights.shape, int(heights.min()) * 2, int(heights.max()) * 2, "m", len(packed), "bytes")


# https://svs.gsfc.nasa.gov/4720 — half metres biased by 10 km, measured from a 1737.4 km sphere.
save("moon", grid("moon-elevation-64/ldem_64_uint.tif", 2880) * 0.5 - 10000)
# MOLA elevations relative to the areoid. Use the same ellipsoid approximation as the orbital globe.
mola = np.fromfile(RAW / "mars-elevation-mola32/megt90n000fb.img", ">i2")
save("mars", mola.reshape(1440, 4, 2880, 4).mean(axis=(1, 3)), rotate=True)
# MESSENGER elevations relative to a sphere of radius 2439.4 km.
save("mercury", grid("mercury-dem/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif", 1440) * 0.5, rotate=True)
# Approximate land heights from the same GEBCO relief scale used in textures.py. Sea level is zero.
save("earth", grid("earth-elev/gebco_08_rev_elev_21600x10800.tif", 1440) * (6400 / 255))
