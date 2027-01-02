import { chance, type Creation, type Wonder, type WorldKind } from './creation.ts'

/** What an invented or unseen planet needs to come from. Sizes in Earths, distances in AU, temperatures in kelvin. */
export interface Parent { name: string; seed: number; kind: 'dwarf' | 'giant' | 'white' | 'brown' | 'neutron'; mass: number; size: number; kelvin: number; second?: { a: number; e: number } }
export interface Invented {
  name: string
  a: number
  days: number
  e: number
  mass: number
  size: number
  /** without air, and as it is on the ground or at the cloud tops */
  kelvin: number
  ground: number
  about: string
  world: Creation
  /** the planet that it circles, by its place in the list */
  around?: number
}

const SUN = 695700 / 149597870.7, EARTH = 6371 / 149597870.7, EARTHS = 332946
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'], LETTERS = 'abcdefgh'
const between = (r: number, a: number, b: number) => a + r * (b - a)
type Random = () => number
const pick = <T>(random: Random, ...from: readonly T[]) => from[Math.floor(random() * from.length)]!

/** What a world of this size and warmth might be like. `locked` is for one that always shows its star the same face. */
export function faceOf(size: number, kelvin: number, locked: boolean, random: Random): WorldKind {
  if (size > 5.5) return kelvin > 850 ? 'hot' : 'giant'
  if (size > 1.95) return kelvin > 800 ? 'hot' : kelvin > 340 ? random() < 0.5 ? 'clouded' : 'hot' : kelvin > 280 && random() < 0.4 ? 'clouded' : 'ice'
  const r = random()
  if (kelvin > 1150) return 'lava'
  if (kelvin > 700) return size > 0.8 && r < 0.25 ? 'clouded' : r < 0.45 ? 'lava' : 'scorched'
  if (kelvin > 315) return size > 0.65 && r < 0.35 ? 'clouded' : r < 0.65 ? 'desert' : 'scorched'
  if (kelvin > 205) {
    if (size < 0.58) return r < 0.5 ? 'barren' : 'desert'
    if (locked) return r < 0.5 ? 'eyeball' : r < 0.68 ? 'living' : r < 0.85 ? 'ocean' : 'desert'
    return r < 0.34 ? 'living' : r < 0.68 ? 'ocean' : r < 0.9 ? 'desert' : 'clouded'
  }
  if (kelvin > 140) return r < 0.5 ? 'frozen' : r < 0.75 ? 'desert' : 'barren'
  return size > 0.3 && kelvin > 60 && r < 0.28 ? 'haze' : r < 0.8 ? 'frozen' : 'barren'
}

/** Air keeps the ground warmer than the light alone would. */
export function groundOf(kind: WorldKind, kelvin: number, random: Random) {
  switch (kind) {
    case 'ocean': case 'living': return Math.min(312, Math.max(276, kelvin + between(random(), 28, 44)))
    case 'eyeball': return Math.min(285, Math.max(262, kelvin + 26))
    case 'clouded': return Math.max(kelvin + 120, Math.min(820, kelvin * 1.9 + 140))
    case 'haze': return kelvin + 10
    case 'desert': return kelvin + between(random(), 4, 22)
    default: return kelvin
  }
}

const TEXT: Record<WorldKind, readonly string[]> = {
  lava: ['Its crust cracks and heals, and cracks again. Rock runs like water in the gaps.', 'The ground here is young: most of it was liquid not long ago.'],
  scorched: ['Bare rock, baked for billions of years.', 'Nothing has moved here since the last large stone fell.'],
  barren: ['Craters on craters, and not a breath of air.', 'A quiet ball of rock under a black sky.'],
  desert: ['Thin air drives dunes across a dry world.', 'Canyons show that something once flowed here.', 'Sand gathers in the plains and leaves the high ground bare.'],
  ocean: ['Open sea with scattered land, and weather all over it.', 'Most of it is water. Nobody has sounded the depths.'],
  living: ['Something grows here. Its colour suits the light of this star.', 'The land is covered in growth wherever it is warm and wet enough.'],
  eyeball: ['It keeps one face to its star. There the ice has melted, and the far side never thaws.'],
  frozen: ['Ice as hard as rock, split by long cracks.', 'Under the ice there may be water.'],
  clouded: ['Clouds from pole to pole. The air below would crush a submarine.', 'Radar sees mountains. Eyes see only cloud.'],
  haze: ['A thick orange twilight lies over fields of dark sand.'],
  giant: ['All weather and no ground.', 'Its storms are wider than most planets.'],
  hot: ['Hot gas all the way down. Its clouds may be salt, or rock.'],
  ice: ['A deep, cold sky over an ocean of pressed gas.', 'Methane gives it its colour.'],
}

const massOf = (size: number, icy: boolean) => size < 1.6 ? size ** 3.5 * (icy ? 0.6 : 1) : size < 5.5 ? 2.2 * size ** 1.35 : 0
/** A few worlds in a hundred have something that the others do not. */
function wonderOf(kind: WorldKind, size: number, random: Random): Wonder | undefined {
  const r = random()
  if (kind === 'giant') return r < 0.1 ? 'veil' : undefined
  if (kind === 'living' && r < 0.12 || kind === 'ocean' && r < 0.05) return 'glow'
  if (kind === 'frozen' && r < 0.08) return 'plumes'
  if (kind === 'hot' || kind === 'ice') return undefined
  return r > 0.972 ? 'marker' : size > 0.4 && r > 0.945 && kind !== 'haze' && kind !== 'clouded' ? 'crown' : undefined
}

/** Mountains stand lower where the pull is stronger. */
export const riseOf = (size: number, mass: number, random: Random) => {
  const km = between(random(), 6, 13) / Math.max(0.12, Math.sqrt(mass / size ** 2))
  return Math.min(0.02, km / (size * 6371))
}

/** Planets and moons for a star where none are known. The same star always gets the same ones. */
export function invent(star: Parent, room: number): Invented[] {
  const random = chance(star.seed ^ 0x2545f491), { kind, mass, size } = star, light = size ** 2 * (star.kelvin / 5772) ** 4, list: Invented[] = []
  const warmth = (a: number) => 255 * light ** 0.25 / Math.sqrt(a)
  const r = random()
  const count = kind === 'dwarf' ? mass > 1.6 ? 1 + Math.floor(r * 4) : mass > 0.6 ? 3 + Math.floor(r * 5) : 2 + Math.floor(r * 5) : kind === 'giant' ? Math.floor(r * 3.4) : kind === 'white' ? Math.floor(r * 2.6) : kind === 'brown' ? Math.floor(r * 4) : Math.floor(r * 1.8)
  // Clear of the star and of where its pull would take a planet apart
  const nearest = Math.max(size * SUN * (kind === 'giant' ? 2.2 : 2.6), 0.0095 * Math.cbrt(mass))
  let a = kind === 'dwarf' ? Math.max(nearest, between(random(), 0.018, 0.06) * (mass > 0.6 ? between(random(), 2, 9) : 1) * Math.max(0.5, Math.sqrt(mass)) * (mass > 1.6 ? 6 : 1))
    : kind === 'white' ? between(random(), 2.5, 9) : kind === 'brown' ? between(random(), 0.006, 0.02) : kind === 'neutron' ? between(random(), 0.2, 0.6) : nearest * between(random(), 1, 2.2)
  // A second star leaves room close to the first, or else far outside both.
  const near = star.second && star.second.a * (1 - star.second.e) * 0.2, outside = star.second && near! < nearest * 1.5
  if (outside) a = Math.max(a, star.second!.a * (1 + star.second!.e) * 3.6)
  // Every second system of a calm star gets a world where water could run.
  if (kind === 'dwarf' && random() < 0.55 && count > 1) {
    const mild = (255 / between(random(), 222, 268)) ** 2 * Math.sqrt(light), steps = Math.max(1, Math.min(count - 1, Math.round(Math.log(Math.max(1.01, mild / a)) / 0.55)))
    if (mild > nearest * 1.3 && !outside) a = Math.max(nearest, mild / between(random(), 1.5, 1.95) ** steps)
  }
  let planets = 0
  for (let i = 0; i < count && list.length < room; i++) {
    if (near && !outside && a > near) break
    const kelvin = warmth(a), snow = kelvin < 165, p = random()
    let wide = mass > 0.6 && snow && p < 0.42 ? between(random(), 8.5, 13) : mass <= 0.6 && p < 0.05 ? between(random(), 7, 11.5) : snow ? p < 0.75 && mass > 0.35 ? between(random(), 2.6, 4.6) : between(random(), 0.25, 1.1)
      : p > 0.76 ? between(random(), 2, 3.4) : between(random(), 0.38, 1.65)
    if (kind === 'brown') wide = between(random(), 0.2, 0.9)
    // Too close to a hot star, a small giant loses its gas.
    if (kelvin > 1000 && wide > 1.9 && wide < 6) wide = between(random(), 0.8, 1.6)
    const weight = wide > 5.5 ? between(random() ** 2, 45, 1400) : massOf(wide, snow), locked = a < 0.25 * Math.cbrt(mass), face = faceOf(wide, kelvin, locked, random)
    const e = random() ** 3 * 0.22, name = star.name.replace(/ A$/, '') + ' ' + ROMAN[planets++]
    const place = list.length
    list.push({ name, a, e, size: wide, mass: weight, kelvin, ground: groundOf(face, kelvin, random), days: 365.25 * Math.sqrt(a ** 3 / (mass + weight / EARTHS)), about: pick(random, ...TEXT[face]), world: { seed: Math.floor(random() * 4294967296), kind: face, rise: riseOf(wide, weight, random), star: star.kelvin, ringed: wide > 5.5 ? random() < 0.5 : wide > 2.4 && random() < 0.25 || undefined, wonder: wonderOf(face, wide, chance(star.seed + place * 7919)) } })
    // Once in a while two worlds grow side by side.
    const other = chance(star.seed ^ place * 104729)
    let beside: Invented | undefined
    if (wide > 0.5 && wide < 1.7 && !locked && list.length < room - 1 && other() < 0.06) {
      const pair = wide * between(other(), 0.82, 0.97), m = massOf(pair, snow), far = (wide + pair) * EARTH * between(other(), 7, 12), twin = faceOf(pair, kelvin, false, other)
      if (far < 0.15 * a * Math.cbrt(weight / EARTHS / mass / 3)) {
        list[place]!.world.wonder = 'twins'
        beside = { name: name + ' a', a: far, e: 0.002, size: pair, mass: m, kelvin, ground: groundOf(twin, kelvin, other), days: 365.25 * Math.sqrt(far ** 3 / ((weight + m) / EARTHS)), about: pick(other, ...TEXT[twin]), around: place, world: { seed: Math.floor(other() * 4294967296), kind: twin, rise: riseOf(pair, m, other), star: star.kelvin, wonder: 'twins' } }
      }
    }
    // Moons stay well inside the reach of their planet, and clear of where it would break them up.
    const reach = 0.2 * a * (1 - e) * Math.cbrt(weight / EARTHS / mass / 3), most = wide > 5.5 ? 1 + Math.floor(random() * 3.2) : wide > 1.9 ? Math.floor(random() * 2.2) : wide > 0.55 && random() < 0.35 ? 1 : 0
    let orbit = wide * EARTH * between(random(), wide > 1.9 ? 5 : 14, wide > 1.9 ? 8 : 40), moons = 0
    while (moons < most && orbit < reach && list.length < room - Math.min(1, count - 1 - i)) {
      const small = Math.min(wide * 0.35, wide > 5.5 ? between(random(), 0.16, 0.62) : between(random(), 0.12, 0.34)), m = massOf(small, snow)
      // Tides knead the innermost one, as Jupiter does Io.
      const moon = moons === 0 && wide > 5.5 && random() < 0.4 ? 'lava' : faceOf(small, kelvin, false, random), air = small > 0.42 && moon !== 'lava' ? faceOf(0.7, kelvin, false, random) : moon
      list.push({ name: name + ' ' + LETTERS[moons], a: orbit, e: 0.002 + random() * 0.01, size: small, mass: m, kelvin, ground: air === 'lava' ? Math.max(kelvin, 1180) : groundOf(air, kelvin, random), days: 365.25 * Math.sqrt(orbit ** 3 / ((weight + m) / EARTHS)), about: pick(random, ...TEXT[air]), around: place,
        world: { seed: Math.floor(random() * 4294967296), kind: air, rise: riseOf(small, m, random), star: star.kelvin, wonder: wonderOf(air, small, chance(star.seed + list.length * 7919)) } })
      orbit *= between(random(), 1.55, 2.1)
      moons++
    }
    // A twin leaves no room for moons. They are made up all the same, so that the other planets do not depend on it.
    if (beside) list.splice(place + 1, moons, beside)
    a *= between(random(), mass > 0.6 ? 1.5 : 1.35, mass > 0.6 ? 2.35 : 1.95)
  }
  return list
}
