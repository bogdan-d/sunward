import { Body, Equator, Horizon, KM_PER_AU, MakeTime, Observer } from 'astronomy-engine'
import { body } from '../data/bodies.ts'
import { dateToUt } from './clock.ts'
import type { World } from './world.ts'

/** Surface normal where the shadow axis first meets the globe. This keeps a sunset eclipse clear of the limb. */
export function shadowAxis(world: World) {
  const earth = world.get('earth'), moon = world.get('moon')
  const ray = moon.position.clone().sub(world.get('sun').position).normalize()
  const offset = moon.position.clone().sub(earth.position)
  const distance = -offset.dot(ray)
  if (distance <= 0) return
  offset.addScaledVector(ray, distance)
  const halfChord2 = earth.body.radius ** 2 - offset.lengthSq()
  if (halfChord2 >= 0) return offset.addScaledVector(ray, -Math.sqrt(halfChord2)).normalize()
}

/** Degrees north and east, metres above sea level. Contacts use the same UT days since J2000 as Clock. */
export interface EclipseObserver {
  name: string
  latitude: number
  longitude: number
  height: number
  landscape?: 'nile' | 'dallas' | 'burgos'
  firstContact: number
  totalityStart: number
  peak: number
  sunlightReturn: number
  lastContact: number
}

const on = (date: string) => (utc: string) => dateToUt(Date.parse(`${date}T${utc}Z`))
const texas = on('2024-04-08'), spain = on('2026-08-12'), egypt = on('2027-08-02')

// Local contacts from the GSFC elements below, rounded to the second. Heights are metres above sea level.
// Dallas, National Weather Service point forecast (505 ft). https://forecast.weather.gov/MapClick.php?lat=32.8&lon=-96.78
export const TEXAS: EclipseObserver = {
  name: 'Dallas', latitude: 32.8, longitude: -96.78, height: 154, landscape: 'dallas',
  firstContact: texas('17:23:20'), totalityStart: texas('18:40:46'), peak: texas('18:42:40'),
  sunlightReturn: texas('18:44:35'), lastContact: texas('20:02:42'),
}

// Burgos–Villafría, AEMET station 2331. Geometric last contact is below the horizon, after sunset.
// https://www.aemet.es/documentos/es/noticias/2017/03/semanasanta2017.pdf#page=2
export const SPAIN: EclipseObserver = {
  name: 'Burgos', latitude: 42.35611, longitude: -3.62139, height: 891, landscape: 'burgos',
  firstContact: spain('17:33:20'), totalityStart: spain('18:28:22'), peak: spain('18:29:14'),
  sunlightReturn: spain('18:30:05'), lastContact: spain('19:21:39'),
}

// Greatest eclipse worldwide is later, at 10:06:38 UT.
// https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2027Aug02Tpath.html
export const LUXOR: EclipseObserver = {
  name: 'Luxor', latitude: 25.7, longitude: 32.64, height: 80, landscape: 'nile',
  firstContact: egypt('08:40:12'), totalityStart: egypt('10:02:02'), peak: egypt('10:05:12'),
  sunlightReturn: egypt('10:08:23'), lastContact: egypt('11:26:29'),
}

const DEG = Math.PI / 180
const { sin, cos, tan, atan, atan2, asin, hypot, sqrt } = Math
type Site = Pick<EclipseObserver, 'latitude' | 'longitude' | 'height'>

// Eclipse Predictions by Fred Espenak, NASA's GSFC. Coefficients in ascending powers of hours from t0 TT, valid for ±3 h.
const elements = [
  { // https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2024Apr08Tbeselm.html
    t0: texas('18:00:00'), deltaT: 70.6, sunArcsec: 958.2,
    x: [-0.318157, 0.5117105, 0.0000326, -0.0000085], y: [0.219747, 0.2709586, -0.0000594, -0.0000047],
    d: [7.58620, 0.014844, -0.000002], mu: [89.59122, 15.004084],
    l1: [0.535813, 0.0000618, -0.0000128], l2: [-0.010274, 0.0000615, -0.0000127],
    tanF1: 0.0046683, tanF2: 0.0046450,
  },
  { // https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2026Aug12Tbeselm.html
    t0: spain('18:00:00'), deltaT: 71.4, sunArcsec: 947,
    x: [0.475593, 0.5189288, -0.0000773, -0.0000088], y: [0.771161, -0.2301664, -0.0001245, 0.0000037],
    d: [14.79667, -0.012065, -0.000003], mu: [88.74776, 15.003093],
    l1: [0.537954, 0.0000940, -0.0000121], l2: [-0.008142, 0.0000935, -0.0000121],
    tanF1: 0.0046141, tanF2: 0.0045911,
  },
  { // https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2027Aug02Tbeselm.html
    t0: egypt('10:00:00'), deltaT: 71.7, sunArcsec: 945.5,
    x: [-0.019645, 0.5447105, -0.0000444, -0.0000091], y: [0.160063, -0.2111569, -0.0001217, 0.0000037],
    d: [17.76247, -0.010181, -0.000004], mu: [328.42249, 15.002093],
    l1: [0.530596, 0.0000138, -0.0000128], l2: [-0.015464, 0.0000137, -0.0000128],
    tanF1: 0.0046064, tanF2: 0.0045834,
  },
] as const

function shadow(t: number, site: Site, e: typeof elements[number]) {
  const at = ([a, b, c = 0, d = 0]: readonly [number, number, number?, number?]) => a + t * (b + t * (c + t * d))
  const x = at(e.x), y = at(e.y), dec = at(e.d) * DEG
  const hour = (at(e.mu) + site.longitude - e.deltaT / 239.346) * DEG // sidereal seconds per degree
  const lat = site.latitude * DEG, reduced = atan(0.99664719 * tan(lat)), height = site.height / 6378137
  const polar = 0.99664719 * sin(reduced) + height * sin(lat), radial = cos(reduced) + height * cos(lat)
  // Project the observer onto the plane normal to the shadow axis, in equatorial Earth radii.
  const east = x - radial * sin(hour)
  const north = y - polar * cos(dec) + radial * cos(hour) * sin(dec)
  const depth = polar * sin(dec) + radial * cos(hour) * cos(dec)
  const outer = at(e.l1) - depth * e.tanF1
  const inner = at(e.l2) - depth * e.tanF2
  const radius = (outer + inner) / 2
  // The field turns rapidly near the zenith. Rotate celestial east/north into the viewer's right/up.
  const q = atan2(sin(hour), tan(lat) * cos(dec) - sin(dec) * cos(hour))
  return {
    parallacticAngle: q,
    right: (north * sin(q) - east * cos(q)) / radius, up: (east * sin(q) + north * cos(q)) / radius,
    moonRatio: (outer - inner) / (2 * radius), sunRadius: e.sunArcsec / 3600 * DEG,
    altitude: asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(hour)) / DEG,
    azimuth: 180 + atan2(sin(hour), cos(hour) * sin(lat) - tan(dec) * cos(lat)) / DEG,
  }
}

/** Outside the published intervals, follow the same ephemeris as the rest of the sky. */
function apparentDiscs(ut: number, site: Site) {
  for (const e of elements) {
    const t = (ut - e.t0) * 24 + e.deltaT / 3600
    if (Math.abs(t) <= 3) return shadow(t, site, e)
  }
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
  const sky = apparentDiscs(ut, observer)
  const distance = hypot(sky.right, sky.up)
  return { ...sky, obscuration: covered(sky.moonRatio, distance), total: distance <= sky.moonRatio - 1 }
}
