import { BODIES, body, isBodyId, type Body, type BodyId } from '../data/bodies.ts'
import { EARLIEST, LATEST, TOP_GEAR, utToDate } from './clock.ts'
import { MAX_FRAMES, Recording, type Frame, type Layout, type Run } from './history.ts'
import { alignment, epoch, SCENARIOS, YEAR } from './scenarios.ts'
import type { Sandbox } from './sandbox.ts'
import { STREAM_LIMIT } from './debris.ts'
import { canHostRing } from './rings.ts'
import { END, massive, PEAK, RATES, retainedMass, type StellarTrack } from './stellar.ts'
import { SOLAR_GM } from './experiment.ts'
import { environmentFor } from './environment.ts'
import { isMade, WONDERS } from './creation.ts'
import { GRAVITY } from './relativity.ts'

/** One shared table of physical properties per configuration, even in a JSON file. */
export function archive(sim: Sandbox, gear: number, focus?: BodyId) {
  const history = sim.recording!
  const layouts: Layout[] = [], indices = new Map<Layout, number>()
  // Playback between sparse samples is an estimate. Only solver states
  // belong in a recording that can be resumed or branched.
  const { cursor } = history
  const encode = (frames: Frame[]) => frames.map(({ layout, ...f }) => {
    if (!indices.has(layout)) indices.set(layout, layouts.push(layout) - 1)
    return { ...f, layout: indices.get(layout)! }
  })
  const frames = encode(history.frames)
  const branches = Array.from(history.branches, ([id, other]) => ({ id, cursor: other.cursor, recipe: other.recipe, frames: encode(other.frames) }))
  return { version: 1, gear, focus, cursor, layouts, frames, recipe: history.recipe, run: history.run, branches }
}

type Archive = ReturnType<typeof archive>
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid experiment file.')
}
const bounded = (x: number, max: number) => Number.isFinite(x) && Math.abs(x) <= max
const date = (x: number) => x >= EARLIEST && x <= LATEST && Number.isFinite(x)
const vector = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every((v) => bounded(v, 1.001))
const known = (id: BodyId) => typeof id === 'string' && isBodyId(id)
const short = (s: string) => typeof s === 'string' && s.length > 0 && s.length <= 160

function readLayout(raw: Layout): Layout {
  const { centre, bodies, spin, north, disk, disks, streams, rings, gravity } = raw
  check(gravity === undefined || GRAVITY.includes(gravity))
  const { formation, baseline, bombardment } = raw
  if (bombardment !== undefined) {
    const preset = SCENARIOS.find(s => s.study === 'bombardment')!
    const fields = [YEAR, ...preset.parameters]
    check(Array.isArray(bombardment) && bombardment.length === fields.length && fields.every((p, i) => p.options.includes(bombardment[i]!)))
  }
  if (baseline !== undefined) {
    check(baseline && !formation && date(baseline.ut) && bounded(baseline.energy, 1e28) && baseline.energy < 0)
    const h = baseline.angular
    check(Array.isArray(h) && h.length === 3 && h.every(x => bounded(x, 1e28)) && Math.hypot(...h) > 0)
  }
  if (formation !== undefined) {
    check(formation && date(formation.ut) && Number.isInteger(formation.count) && formation.count >= 4 && formation.count <= 12 &&
      formation.count % 2 === 0 && bounded(formation.stirring, 200) && formation.stirring >= 0)
  }
  check(Array.isArray(bodies) && bodies.length <= BODIES.length && known(centre) && vector(north))
  check(Array.isArray(spin) && spin.length === bodies.length && spin.every((t) => t === null || date(t)))
  const ids = new Set<BodyId>()
  const clean = bodies.map((b): Body => {
    const { id, name, template, gm, radius, day, material, temperature, tilt, remnant } = b
    check(known(id) && !ids.has(id) && short(name))
    ids.add(id)
    const original = body(id)
    if (original.kind === 'guest') check(template && known(template) && !template.startsWith('guest'))
    else check(!template)
    check(gm != null && bounded(gm, 1e17) && gm >= 0 && bounded(radius, 1e11) && radius > 0)
    check(day == null || (bounded(day, 1e10) && (day === 0 || Math.abs(day) > 1e-20)))
    check((tilt == null || bounded(tilt, 180)) && (temperature == null || (temperature >= 0 && bounded(temperature, 1e9))))
    check(material == null || short(material))
    check(remnant == null || remnant === 'core' || remnant === 'fragment')
    const { stellar } = b
    if (stellar !== undefined) {
      check(['sun', 'reddwarf'].includes(template ?? id) && !remnant)
      check(bounded(stellar.gm, 120 * SOLAR_GM) && stellar.gm >= 0.08 * SOLAR_GM && bounded(stellar.gained, 1e17) && stellar.gained >= 0)
      if (stellar.wind !== undefined) check(bounded(stellar.wind, 1e17) && stellar.wind >= 0)
      if (stellar.exchange !== undefined) check(validExchange(stellar.exchange, stellar))
      check(bounded(stellar.radius, 1e9) && stellar.radius >= 1000 && bounded(stellar.kelvin, 1e9) && stellar.kelvin >= 0)
      check(bounded(stellar.age, massive(stellar) ? PEAK : END) && stellar.age >= 0 && RATES.some((r) => stellar.rate === r))
    }
    const { blast } = b
    if (blast !== undefined) {
      check(!stellar && (template === 'sun' || template === 'blackhole') && date(blast.ut))
      check(bounded(blast.radius, 1e11) && blast.radius > 0 && bounded(blast.ejecta, 1e17) && blast.ejecta > 0)
      check(bounded(blast.speed, 30000) && blast.speed > 0)
      if (blast.launch !== undefined) {
        const launch = blast.launch
        check(launch && bounded(launch.kick, 3000))
        for (const a of [launch.p, launch.v]) check(Array.isArray(a) && a.length === 3 && a.every(x => bounded(x, 1e28)))
      }
      const ids = blast.reached
      if (ids !== undefined) check(Array.isArray(ids) && ids.length <= BODIES.length && ids.every(known) && new Set(ids).size === ids.length)
    }
    const { scar, spinAxis } = b
    if (spinAxis !== undefined) check(vector(spinAxis) && Math.abs(Math.hypot(...spinAxis) - 1) < 1e-6)
    if (scar !== undefined) check(scar && vector(scar.site) && bounded(scar.radius, 1) && scar.radius > 0
      && (scar.ut === undefined || date(scar.ut)))
    if (b.parent !== undefined) check(known(b.parent) && b.parent !== id)
    check(b.system === undefined || typeof b.system === 'string' && b.system.length < 24)
    const { world } = b
    if (world !== undefined) check(world && isMade(world.kind) && bounded(world.seed, 4294967296) && bounded(world.rise, 0.05) && [world.noon, world.star].every((v) => v === undefined || bounded(v, 1e6)) && (world.ringed === undefined || typeof world.ringed === 'boolean') && (world.warm === undefined || bounded(world.warm.kelvin, 1e5) && bounded(world.warm.flux, 1e12)) && (world.wonder === undefined || world.wonder in WONDERS))
    return { ...original, parent: b.parent, name, template, system: b.system, world: world && { seed: world.seed, kind: world.kind, rise: world.rise, noon: world.noon, star: world.star, ringed: world.ringed, warm: world.warm && { kelvin: world.warm.kelvin, flux: world.warm.flux }, wonder: world.wonder }, gm, radius, day, material, temperature, tilt, spinAxis, remnant, stellar, blast, scar }
  })
  check(centre === 'sun' || (ids.has(centre) && !ids.has('sun')))
  if (disk) {
    check(clean.find((b) => b.id === centre)?.template === 'blackhole' && date(disk.ut))
    check(Math.abs(disk.direction) === 1 && vector(disk.pole) && vector(disk.radial) && bounded(disk.spin, 1) && bounded(disk.pull, 1))
  }
  if (streams !== undefined) {
    check(Array.isArray(streams) && streams.length <= STREAM_LIMIT)
    for (const s of streams) {
      check(ids.has(s.host) && date(s.ut) && (s.direction === 1 || s.direction === -1) && typeof s.hot === 'boolean')
      check(s.plume === undefined || (bounded(s.plume, 1) && s.plume >= 0))
      check(s.site === undefined || vector(s.site))
      check(s.mu > 0 && bounded(s.mu, 1e17) && s.radius > 0 && bounded(s.radius, 1e11) && bounded(s.speed, 1e14))
      for (const a of [s.position, s.velocity]) check(Array.isArray(a) && a.length === 3 && a.every((v) => bounded(v, 1e28)))
    }
  }
  if (disks !== undefined) {
    check(Array.isArray(disks) && disks.length <= clean.length)
    const hosts = new Set<BodyId>()
    for (const d of disks) {
      const host = clean.find((b) => b.id === d.host)
      check(host && (host.template ?? host.id) === 'blackhole' && !hosts.has(d.host) && date(d.ut) && (d.direction === -1 || d.direction === 1))
      hosts.add(d.host)
      check(d.radius === undefined || (d.radius > 0 && bounded(d.radius, 1e28)))
      check(bounded(d.gm, host.gm!) && d.gm > 0 && vector(d.pole) && vector(d.radial) && d.spin >= 0 && bounded(d.spin, 1))
    }
  }
  if (rings !== undefined) {
    check(Array.isArray(rings) && rings.length <= clean.length)
    const hosts = new Set<BodyId>()
    for (const r of rings) {
      const host = clean.find((b) => b.id === r.host)
      check(host && canHostRing(host) && !hosts.has(r.host) && date(r.ut) && (r.direction === -1 || r.direction === 1))
      hosts.add(r.host)
      check(r.gm > 0 && bounded(r.gm, host.gm!) && r.gm < host.gm! && typeof r.ice === 'boolean')
      check(bounded(r.radius, 1e12) && r.radius > 1.003 * host.radius && bounded(r.width, r.radius * 0.25) && r.width > 0)
      check(vector(r.pole) && vector(r.radial) && Math.abs(Math.hypot(...r.pole) - 1) < 0.001 && Math.abs(Math.hypot(...r.radial) - 1) < 0.001)
      check(Math.abs(r.pole.reduce((sum, v, i) => sum + v * r.radial[i]!, 0)) < 0.001)
      check(r.spread === undefined || (bounded(r.spread, 1e24) && r.spread >= 0))
      check(r.spawned === undefined || typeof r.spawned === 'boolean')
      if (r.disturbedBy !== undefined) check(Array.isArray(r.disturbedBy) && r.disturbedBy.length <= clean.length && r.disturbedBy.every((id) => ids.has(id)))
      if (r.gap !== undefined) check(date(r.gap.ut) && bounded(r.gap.radius, 1e13) && r.gap.radius > 0 && bounded(r.gap.width, 1e13) && r.gap.width > 0)
    }
  }
  return { centre, bodies: clean, spin, north, disk, disks, streams, rings, gravity, formation, bombardment, baseline }
}

/** Unknown or retired scenario settings do not prevent replay of a valid physical recording. */
function readRecipe(recipe: Run['recipe'], start: number) {
  if (!recipe || !Array.isArray(recipe.values)) return
  const preset = SCENARIOS.find((s) => s.name === recipe.name)
  if (!preset || recipe.values.length !== preset.parameters.length + 1) return
  if (preset === alignment && recipe.values[0] === utToDate(start).getUTCFullYear())
    return { name: preset.name, values: recipe.values.slice() }
  if ([YEAR, ...preset.parameters].every((p, i) => p.options.includes(recipe.values[i]!)) && epoch(recipe.values[0]!) === start)
    return { name: preset.name, values: recipe.values.slice() }
}

/** Flight saves keep an isolated physical snapshot without the replay timeline. */
export function readFrame({ layout, ...frame }: Frame) {
  return decode([{ ...frame, layout: 0 }], 0, [readLayout(layout)])[0]!
}

/** Validate the entire file before replacing a running experiment. */
export function unpack(value: unknown) {
  const { version, gear, focus, cursor, frames, layouts, recipe, run = 1, branches = [] } = value as Archive
  check(version === 1 && Number.isInteger(gear) && Math.abs(gear) <= TOP_GEAR && (focus == null || known(focus)))
  check(Array.isArray(branches) && Array.isArray(frames))
  const validId = (id: number) => Number.isInteger(id) && id > 0 && id <= branches.length + 1
  check(validId(run))
  let count = frames.length
  for (const other of branches) {
    check(Array.isArray(other.frames) && validId(other.id) && other.id !== run)
    count += other.frames.length
  }
  check(Array.isArray(layouts) && layouts.length <= count)
  const scenes = layouts.map(readLayout)
  const history = new Recording(decode(frames, cursor, scenes))
  history.run = run
  history.recipe = readRecipe(recipe, history.start)
  history.select(cursor)
  for (const other of branches) {
    check(!history.branches.has(other.id))
    const samples = decode(other.frames, other.cursor, scenes)
    check(samples[0]!.ut === history.start)
    history.branches.set(other.id, { frames: samples, cursor: other.cursor, recipe: readRecipe(other.recipe, history.start) })
  }
  return { history, gear, focus }
}

function validExchange(gm: number, track: StellarTrack) {
  return bounded(gm, 1e17) && gm >= retainedMass(track) - track.gm * (1 + 1e-12)
}

function decode(frames: Archive['frames'], cursor: number, scenes: Layout[]) {
  check(Array.isArray(frames) && frames.length && frames.length <= MAX_FRAMES + 1)
  check(Number.isInteger(cursor) && cursor >= 0 && cursor < frames.length)
  const sign = Math.sign(frames.at(-1)!.ut - frames[0]!.ut)
  return frames.map(({ ut, layout, state, temperatures, environments, ringRadii, ages, winds, exchanges, events }, i): Frame => {
    const scene = scenes[layout]
    check(Number.isInteger(layout) && scene && date(ut))
    if (i) {
      const dt = ut - frames[i - 1]!.ut
      check(!dt || Math.sign(dt) === sign)
    }
    check(Array.isArray(state) && state.length === 6 * (scene.bodies.length + 1) && state.every((x) => bounded(x, 1e28)))
    check(Array.isArray(events) && events.length <= 3 * BODIES.length + 1)
    for (const e of events) {
      check(['change', 'impact', 'orbit', 'tide', 'climate'].includes(e.kind) && known(e.focus) && short(e.text))
      if (e.outcome !== undefined) check(e.outcome === 'capture' || e.outcome === 'escape')
      if (e.contact !== undefined) check(e.kind === 'impact' && Array.isArray(e.contact) && e.contact.length === 2
        && e.contact.every(known) && e.contact[0] !== e.contact[1])
      if (e.graze !== undefined) check(e.contact && e.graze === true)
      if (e.plan !== undefined) check(e.kind === 'change' && e.plan && known(e.plan.target) && e.plan.target !== e.focus
        && bounded(e.plan.speed, 1000) && e.plan.speed > 0 && bounded(e.plan.offset, 1e12))
    }
    if (temperatures !== undefined) check(Array.isArray(temperatures) && temperatures.length === scene.bodies.length
      && temperatures.every((t) => t === null || (bounded(t, 1e9) && t >= 0)))
    if (ringRadii !== undefined) check(Array.isArray(ringRadii) && ringRadii.length === scene.rings?.length
      && ringRadii.every((r, i) => bounded(r, 1e11) && r > 0 && r < scene.rings![i]!.radius))
    const stars = scene.bodies.filter((m) => m.stellar)
    if (stars.length || ages !== undefined) check(Array.isArray(ages) && ages.length === stars.length &&
      ages.every((age, k) => bounded(age, massive(stars[k]!.stellar!) ? PEAK : END) && age >= stars[k]!.stellar!.age))
    if (winds !== undefined) check(Array.isArray(winds) && winds.length === stars.length &&
      winds.every((gm, k) => bounded(gm, 1e17) && gm >= (stars[k]!.stellar!.wind ?? 0)))
    if (exchanges !== undefined) check(Array.isArray(exchanges) && exchanges.length === stars.length &&
      exchanges.every((gm, k) => validExchange(gm, stars[k]!.stellar!)))
    if (environments !== undefined) {
      check(environments && typeof environments === 'object' && !Array.isArray(environments))
      for (const [id, env] of Object.entries(environments)) {
        const b = scene.bodies.find((b) => b.id === id)
        check(b && environmentFor(b) && env && bounded(env.gas, 1e60) && env.gas >= 0)
        check(bounded(env.water, 1e60) && env.water >= 0 && bounded(env.co2, 1) && env.co2 >= 0)
      }
    }
    return { ut, layout: scene, state, temperatures, environments, ringRadii, ages, winds, exchanges, events }
  })
}
