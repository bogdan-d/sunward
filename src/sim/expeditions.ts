import { Matrix4, Quaternion, Vector3 } from 'three'
import { body, type BodyId } from '../data/bodies.ts'
import { landable, type Heights } from './elevation.ts'
import type { GalleryKind } from './gallery.ts'
import type { Ship } from './ship.ts'
import { coordinates, landmarks, LocalFrame } from './surface-nav.ts'

export interface FieldSite {
  readonly key: string
  readonly name: string
  readonly kind: 'lander' | 'probe' | GalleryKind | 'rover'
  readonly local: Vector3
  readonly note: string
}

function apollo(n: number, note: string): FieldSite {
  const name = 'Apollo ' + n
  const [, lat, lon] = landmarks('moon').find(p => p[0] === name)!
  return { key: 'apollo' + n, name, local: coordinates(lat, lon), kind: 'lander', note }
}

// The pit and outpost are imagined field sites. The hardware at the Apollo sites
// uses the landing coordinates in the catalogue and NASA's Surveyor 3 position.
export const lunarStops = [['Surveyor 3', -3.0162, -23.418], ['Marius Hills', 14.1, -56.7]] as const
const stop = ([, lat, lon]: typeof lunarStops[number]) => coordinates(lat, lon)
const hills = new LocalFrame(stop(lunarStops[1]), body('moon').radius)
const basin = new LocalFrame(coordinates(18.41, 77.69), body('mars').radius)
const landers = [
  apollo(11, 'Eagle · 1969. The crew launched from this platform. Only the descent stage stayed behind.'),
  apollo(12, 'Intrepid · 1969. Follow the bearing to the older lander. The crew walked there and took parts back to Earth.'),
  apollo(15, 'Falcon · 1971. The first crew to drive on the Moon explored Hadley with a foldable electric rover.'),
]
const echo: FieldSite = { key: 'kestrel-probe', name: 'Echo probe', kind: 'probe', local: hills.point(-.012, -.047),
  note: 'Fiction · Echo’s final radar sweep shows a second return below the basalt. Investigate the opening to the north.' }
const moon: FieldSite[] = [
  ...landers, echo,
  { key: 'surveyor', name: lunarStops[0][0], kind: 'probe', local: stop(lunarStops[0]),
    note: '1967 · This robotic lander dug trenches with a scoop. Two years later the Apollo 12 crew recovered its camera.' },
  { key: 'marius', name: 'Marius lava tube', kind: 'tube', local: hills.centre, note: 'Fiction · Descend into the tube. Your suit light works underground.' },
]
const mars: FieldSite[] = [
  { key: 'crawler', name: 'Survey crawler', kind: 'rover', local: basin.point(-.024, -.076),
    note: 'Fiction · The battery is flat. A line of matching wheel prints heads toward the abandoned colony.' },
  { key: 'saffron', name: 'Saffron colony', kind: 'habitat', local: basin.centre, note: 'Fiction · The lock is unpowered. Use the mechanical release.' },
  { key: 'shelter', name: 'Jezero cave', kind: 'cave', local: basin.point(.051, .067), note: 'Fiction · Tracks disappear at the foot of the rock face.' },
]
const none: FieldSite[] = []
export const fieldSites = (id: BodyId): readonly FieldSite[] => id === 'moon' ? moon : id === 'mars' ? mars : none
export const fieldKeys = [...moon, ...mars].map(s => s.key)
export const trips = [
  ...landers.map(site => ({ title: site.name, id: 'moon' as const, site })),
  { title: lunarStops[1][0], id: 'moon' as const, site: echo },
  { title: 'Jezero tracks', id: 'mars' as const, site: mars[0]! },
]
export const jezero = { title: 'The Lost Expedition', id: 'mars', site: mars[0]! } as const
export const polar = { title: 'The Dark Side', id: 'moon', site: { local: coordinates(-89.1, 0) } } as const
export const iceCamp = { title: 'Beneath Europa', id: 'europa', site: { local: coordinates(24, 8) } } as const
export const lagoon = { title: 'Titan lakes', id: 'titan', site: { local: coordinates(78, -70) } } as const
export type Trip = typeof trips[number] | typeof lagoon | typeof iceCamp | typeof polar

export function fieldBlock(ship: Ship) {
  if (ship.mothership) return 'Return to Asteria first.'
  if (ship.moored) return 'Undock first.'
  if (ship.landed && ship.ground?.rover && !ship.lynx.remains) return 'Retrieve Lynx first.'
  if (ship.weapons.drill || ship.missions.active || ship.missions.light.active || ship.holding || ship.approaching) return 'Finish your current assignment or release the hold first.'
  if (ship.rockets) return 'Switch off rocket-only flight for field trips.'
  if (!ship.canJump || ship.planning || ship.surveying) return 'Return to the helm and select a world.'
  return ''
}

export function tripBlock(ship: Ship, trip: Pick<Trip, 'id'>) {
  const block = fieldBlock(ship)
  if (block) return block
  if (trip.id === 'europa' && ship.systems.simulation && !ship.systems.shields) return 'Enable shields before entering Jupiter’s radiation belts.'
  if (!landable(ship.world.get(trip.id))) return 'Terrain unavailable.'
  return ''
}

/** Place Asteria south of the site. Its ramp opens 62 m from the hull,
 * so the pilot arrives on foot facing the first object, clear of the legs. */
export function landTrip(ship: Ship, trip: Trip, heights?: Heights) {
  const g = ship.ground
  if (!g || g.host.body.id !== trip.id) return
  const frame = new LocalFrame(trip.site.local, g.host.body.radius)
  g.heights = heights
  const forward = new Vector3(), zero = new Vector3()
  for (let i = 0; i < 80; i++) {
    const x = Math.sin(i * 2.4) * Math.min(.058, i * .004)
    frame.point(x, -.082 - i * .0007, g.local)
    if (g.slopeAt(g.local) > 10) continue
    forward.copy(g.local).sub(trip.site.local).projectOnPlane(g.normal).normalize().applyAxisAngle(g.normal, -Math.atan2(32, 53))
    g.parked = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(zero, forward, g.normal))
    ship.gear = true
    g.follow(ship, 0)
    g.sample(ship)
    ship.external = ship.prefersChase
    if (forward.subVectors(ship.world.get('sun').position, g.host.position).normalize().dot(g.up) < .05) ship.suit.lamp = true
    return
  }
  g.sample(ship)
}

const clearance = { lander: 5, probe: 2.2, rover: 2.6, tube: 9, cave: 9.5, habitat: 7.3 }
export const reach = (site: FieldSite) => clearance[site.kind] + 3.5
const away = new Vector3()

export function occupied(id: BodyId, point: Vector3, radius: number) {
  return fieldSites(id).some(site => site.local.distanceTo(point) * radius < .035)
}

export function fieldClear(sites: readonly FieldSite[], point: Vector3, radius: number, extra: number) {
  return sites.every(site => point.distanceTo(site.local) * radius * 1000 > clearance[site.kind] + extra)
}

/** Allow movement out of a footprint even when a manual landing put us inside. */
export function slidePast(sites: readonly FieldSite[], up: Vector3, next: Vector3, radius: number, velocity: Vector3, extra = 0) {
  for (const site of sites) {
    const d = next.distanceToSquared(site.local)
    if (d * radius * radius >= ((clearance[site.kind] + extra) * .001) ** 2 || d >= up.distanceToSquared(site.local)) continue
    away.subVectors(up, site.local).projectOnPlane(up).normalize()
    velocity.addScaledVector(away, -Math.min(0, velocity.dot(away)))
    return true
  }
  return false
}
