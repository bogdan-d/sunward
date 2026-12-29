import { dateToUt } from './clock.ts'

// Perseverance, Jezero, sol 397, site 18 drive 0 (18.46737° N, 77.44595° E). Sun at azimuth 117.85°, elevation 37.62°.
// https://pds-geosciences.wustl.edu/missions/mars2020/places.htm
// Mastcam-Z left ZCAM01517, SCLK 702168500.6–535.4. The silhouette overlaps the Sun for ~35 s of the 47 s sequence.
// https://planetarydata.jpl.nasa.gov/img/data/mars2020/mars2020_mastcamz_ops_raw/data/sol/00397/ids/edr/zcam/
// https://naif.jpl.nasa.gov/pub/naif/MARS2020/kernels/sclk/M2020_168_SCLKSCET.00009.tsc
const peak = dateToUt(Date.UTC(2022, 3, 2, 10, 54, 46))
export const PHOBOS_TRANSIT = { start: peak - 17.3 / 86400, peak, end: peak + 17.2 / 86400 } as const

// NASA/JPL-Caltech/ASU. Median of seven outlines near closest approach, in solar radii counterclockwise from the right.
// https://mars.nasa.gov/mars2020/multimedia/raw-images/ZL7_0397_0702168518_000ECV_N0180000ZCAM01517_1100LMJ
export const PHOBOS_LIMB = [
  0.449, 0.454, 0.467, 0.490, 0.504, 0.521, 0.527, 0.526, 0.533, 0.528, 0.524, 0.498,
  0.484, 0.472, 0.450, 0.444, 0.435, 0.442, 0.438, 0.432, 0.442, 0.438, 0.440, 0.432,
  0.430, 0.435, 0.446, 0.469, 0.480, 0.506, 0.529, 0.546, 0.535, 0.509, 0.506, 0.508,
  0.512, 0.501, 0.490, 0.464, 0.446, 0.421, 0.417, 0.407, 0.392, 0.392, 0.405, 0.431,
].map((r, i, radii) => {
  const angle = 2 * Math.PI * i / radii.length
  return [r * Math.cos(angle), r * Math.sin(angle)] as const
})

/** Straight fit to the same frames, relative to the solar centre in solar radii. Only valid for this pass. */
export function phobosAt(ut: number) {
  const seconds = (ut - peak) * 86400
  return { right: 0.272 - 0.0471 * seconds, up: -0.174 - 0.0731 * seconds }
}
