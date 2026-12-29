import { Body, Equator, Horizon, KM_PER_AU, MakeTime, Observer } from 'astronomy-engine'
import { body } from '../data/bodies.ts'
import { dateToUt } from './clock.ts'

/** Degrees north and east, metres above sea level. Contacts use the same UT days since J2000 as Clock. */
export interface EclipseObserver {
  name: string
  latitude: number
  longitude: number
  height: number
  landscape?: 'nile'
  firstContact: number
  totalityStart: number
  peak: number
  sunlightReturn: number
  lastContact: number
}

const egypt = (utc: string) => dateToUt(Date.parse(`2027-08-02T${utc}Z`))

// Local contacts from the GSFC elements below, rounded to the second. Greatest eclipse worldwide is later, at 10:06:38 UT.
// https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2027Aug02Tpath.html
export const LUXOR: EclipseObserver = {
  name: 'Luxor', latitude: 25.7, longitude: 32.64, height: 80, landscape: 'nile',
  firstContact: egypt('08:40:12'), totalityStart: egypt('10:02:02'), peak: egypt('10:05:12'),
  sunlightReturn: egypt('10:08:23'), lastContact: egypt('11:26:29'),
}

const DEG = Math.PI / 180
const { sin, cos, tan, atan, atan2, asin, hypot, sqrt } = Math
const T0 = egypt('10:00:00'), DELTA_T = 71.7
type Site = Pick<EclipseObserver, 'latitude' | 'longitude' | 'height'>

// Eclipse predictions by Fred Espenak, NASA's GSFC. The polynomials cover 07–13 TT on 2 August 2027, in hours from 10 TT.
// https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2027Aug02Tbeselm.html
function egyptShadow(t: number, site: Site) {
  const x = -0.019645 + t * (0.5447105 + t * (-0.0000444 - t * 0.0000091))
  const y = 0.160063 + t * (-0.2111569 + t * (-0.0001217 + t * 0.0000037))
  const dec = (17.76247 + t * (-0.010181 - t * 0.000004)) * DEG
  const hour = (328.42249 + t * 15.002093 + site.longitude - DELTA_T / 239.346) * DEG // sidereal seconds per degree
  const lat = site.latitude * DEG, reduced = atan(0.99664719 * tan(lat)), height = site.height / 6378137
  const polar = 0.99664719 * sin(reduced) + height * sin(lat), radial = cos(reduced) + height * cos(lat)
  // Project the observer onto the plane normal to the shadow axis, in equatorial Earth radii.
  const east = x - radial * sin(hour)
  const north = y - polar * cos(dec) + radial * cos(hour) * sin(dec)
  const depth = polar * sin(dec) + radial * cos(hour) * cos(dec)
  const outer = 0.530596 + t * (0.0000138 - t * 0.0000128) - depth * 0.0046064
  const inner = -0.015464 + t * (0.0000137 - t * 0.0000128) - depth * 0.0045834
  const radius = (outer + inner) / 2
  // The field turns rapidly near the zenith. Rotate celestial east/north into the viewer's right/up.
  const q = atan2(sin(hour), tan(lat) * cos(dec) - sin(dec) * cos(hour))
  return {
    parallacticAngle: q,
    right: (north * sin(q) - east * cos(q)) / radius, up: (east * sin(q) + north * cos(q)) / radius,
    moonRatio: (outer - inner) / (2 * radius), sunRadius: 945.5 / 3600 * DEG, // tabulated 15′45.5″ at maximum
    altitude: asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(hour)) / DEG,
    azimuth: 180 + atan2(sin(hour), cos(hour) * sin(lat) - tan(dec) * cos(lat)) / DEG,
  }
}

/** Outside the published interval, follow the same ephemeris as the rest of the sky. */
function apparentDiscs(ut: number, site: Site) {
  const observer = new Observer(site.latitude, site.longitude, site.height), time = MakeTime(ut)
  const sun = Equator(Body.Sun, time, observer, true, true), moon = Equator(Body.Moon, time, observer, true, true)
  const { altitude, azimuth } = Horizon(time, observer, sun.ra, sun.dec)
  const m = Horizon(time, observer, moon.ra, moon.dec)
  const sunRadius = asin(body('sun').radius / (sun.dist * KM_PER_AU))
  const moonRatio = asin(body('moon').radius / (moon.dist * KM_PER_AU)) / sunRadius
  const a = altitude * DEG, b = m.altitude * DEG, turn = (m.azimuth - azimuth) * DEG
  const x = cos(b) * sin(turn), y = sin(b) * cos(a) - cos(b) * sin(a) * cos(turn)
  const z = sin(a) * sin(b) + cos(a) * cos(b) * cos(turn), r = hypot(x, y)
  const scale = atan2(r, z) / Math.max(r, 1e-15) / sunRadius
  const parallacticAngle = atan2(-sin(azimuth * DEG), tan(site.latitude * DEG) * cos(a) - sin(a) * cos(azimuth * DEG))
  return { altitude, azimuth, parallacticAngle, sunRadius, moonRatio, right: x * scale, up: y * scale }
}

/** Area of the intersection of two discs, as a fraction of the Sun's area. */
function covered(radius: number, distance: number) {
  if (distance >= 1 + radius) return 0
  if (distance <= Math.abs(1 - radius)) return Math.min(1, radius * radius)
  const x = (distance * distance + 1 - radius * radius) / (2 * distance)
  const y = sqrt(Math.max(0, 1 - x * x))
  const area = atan2(y, x) + radius * radius * atan2(y, distance - x) - distance * y
  return Math.max(0, Math.min(1, area / Math.PI))
}

/** Sun altitude/azimuth in degrees, angular radius and field rotation in radians. Moon offsets and radius in apparent solar radii. */
export function solarEclipseAt(ut: number, observer: Site = LUXOR) {
  const t = (ut - T0) * 24 + DELTA_T / 3600
  const sky = Math.abs(t) <= 3 ? egyptShadow(t, observer) : apparentDiscs(ut, observer)
  const distance = hypot(sky.right, sky.up)
  return { ...sky, obscuration: covered(sky.moonRatio, distance), total: distance <= sky.moonRatio - 1 }
}
