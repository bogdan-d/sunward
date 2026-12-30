import { expect, test } from 'bun:test'
import { body } from '../src/data/bodies.ts'
import { aftermath, impactSite } from '../src/sim/aftermath.ts'
import { archive, unpack } from '../src/sim/archive.ts'
import { guest, PRESETS } from '../src/sim/experiment.ts'
import { escapeSpeed, impactLaunch, planImpact, previousImpact } from '../src/sim/impact-plan.ts'
import { impactRecord } from '../src/sim/impact-record.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { World } from '../src/sim/world.ts'

const start = 9856.5

function encounter(angle: number, sign: number) {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world), history = sim.record()
  const object = guest(world, PRESETS.find(p => p.name === 'Moon')!)!
  const target = world.get('earth').body, speed = 16
  const offset = (object.radius + target.radius) * (angle === 90 ? 1.12 : Math.sin(angle * Math.PI / 180))
  const shot = planImpact(target, object, speed, offset, sign)!
  sim.change({ kind: 'add', object, ...impactLaunch(world, shot, sign)!, plan: { target: 'earth', speed, offset } })
  world.update(start + shot.seconds * sign * (shot.gap ? 1 : 1.02) / 86400)
  return { world, object, sim, history, shot }
}

test('planning from contact recovers speed, angle and flyby clearance against a moving Earth in either direction', () => {
  for (const sign of [-1, 1]) {
    for (const angle of [0, -40, 75]) {
      const { history, shot } = encounter(angle, sign)
      const hit = impactRecord(history.frames, history.lastImpact)!
      expect(hit.outcome).toBe(shot.outcome)
      expect(hit.speed).toBeCloseTo(shot.speed, 2)
      expect(Math.asin(hit.glance) * 180 / Math.PI).toBeCloseTo(Math.abs(angle), 1)
      expect(hit.target.environment!.gas).toBeGreaterThan(0)
    }
    const { world, object, history, shot } = encounter(90, sign)
    expect(history.lastImpact).toBe(-1)
    const gap = world.get(object.id).position.distanceTo(world.get('earth').position) - shot.contact
    expect(Math.abs(gap - shot.gap)).toBeLessThan(1)
    // An offset beyond the limb with sub-circular speed would give an apoapsis.
    expect(planImpact(body('earth'), object, 2, shot.offset, sign)).toBeUndefined()
  }
})

test('a saved plan can branch from the unmodified pair and keep its time-dependent scar', () => {
  const { sim, object } = encounter(0, 1)
  const data = archive(sim, 2)
  const { history } = unpack(JSON.parse(JSON.stringify(data)))
  const repeat = previousImpact(history.frames)!
  expect(repeat.object.id).toBe(object.id)
  expect(repeat.before.layout.bodies.some(b => b.id === object.id)).toBeFalse()
  expect(repeat.plan.speed).toBe(16)
  const approach = planImpact(repeat.target, repeat.object, repeat.plan.speed, repeat.plan.offset)!
  const launch = impactLaunch(new World(), approach, 1, repeat.before)!
  const state = history.frames[history.frames.indexOf(repeat.before) + 1]!.state
  expect([...launch.at.toArray(), ...launch.velocity.toArray()]).toEqual(state.slice(-6))
  const after = history.frames[history.lastImpact]!
  sim.restore(after)
  const earth = sim.find('earth')!
  expect(earth.scar!.ut).toBe(after.ut)
  expect(aftermath(earth, after.ut)!.heat).toBe(1)
  expect(aftermath(earth, after.ut + 90)!.heat).toBeLessThan(.01)
  data.frames.find(f => f.events.some(e => e.plan))!.events[0]!.plan!.offset = Infinity
  expect(() => unpack(data)).toThrow()
})

test('a grazing hit stays a graze in replay even when the departing world breaks up', () => {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world), history = sim.record()
  const object = guest(world, PRESETS.find(p => p.name === 'Moon')!)!
  const target = world.get('neptune').body
  const speed = 1.35 * escapeSpeed(object, target), offset = .965926 * (target.radius + object.radius)
  const plan = planImpact(target, object, speed, offset)!
  sim.change({ kind: 'add', object, ...impactLaunch(world, plan, 1)! })
  const stop = sim.advance(start + 1.04 * plan.seconds / 86400, Infinity, 0, plan.seconds / 160 / 86400)
  const hit = impactRecord(history.frames, history.frames.findIndex(f => f.events.some(e => e.contact)))!
  expect(stop).toBe(hit.ut)
  expect(hit.parts.some(m => m.id === object.id)).toBeFalse()
  expect(hit.outcome).toBe('Grazing impact')
})

test('entry heating depends on atmospheric column and a grazing path crosses more air', () => {
  const rock = { ...body('vesta'), gm: 6.6743e-20 * 1.5e9, radius: .05 }
  const direct = impactSite(body('earth'), rock, 22, 0, 0)
  expect(direct.ground).toBeWithin(18, 22)
  expect(impactSite(body('earth'), rock, 22, .95, 0).airLoss).toBeGreaterThan(direct.airLoss)
  expect(impactSite(body('moon'), rock, 22, .95, 0).ground).toBe(22)
  expect(impactSite(body('venus'), rock, 22, 0, 0).ground).toBeLessThan(1)
})

test('a slow oblique approach far from the origin reaches contact even below positional precision', () => {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world), history = sim.record()
  const comet = guest(world, PRESETS.find(p => p.name === 'Comet')!)!
  const target = world.get('dione').body
  const shot = planImpact(target, comet, .6842, Math.SQRT1_2 * (target.radius + comet.radius))!
  sim.change({ kind: 'add', object: comet, ...impactLaunch(world, shot, 1)! })
  const end = start + (shot.seconds * 1.05 + 60) / 86400
  // Use bounded jobs so a stalled solver fails the test instead of hanging it.
  for (let i = 0; i < 16 && history.end !== end; i++) sim.advance(end, 20)
  expect(history.end).toBe(end)
  expect(impactRecord(history.frames, history.lastImpact)?.target.id).toBe('dione')
})

test('small bodies grazing far from the origin separate and let the clock advance', () => {
  const world = new World()
  world.update(start, true)
  const sim = world.sandbox = new Sandbox(world), history = sim.record()
  const comet = guest(world, PRESETS.find(p => p.name === 'Comet')!)!
  const shot = planImpact(world.get('deimos').body, comet, .1, 14.19783727)!
  sim.change({ kind: 'add', object: comet, ...impactLaunch(world, shot, 1)! })
  const end = start + 1.1 * shot.seconds / 86400
  // A bounded search yields on contact. Its next job must advance past it.
  expect(sim.advance(end, Infinity, 0, 1)).toBeLessThan(end)
  expect(sim.advance(end, Infinity, 0, 1)).toBe(end)
  expect(history.frames.flatMap(f => f.events.filter(e => e.contact))).toHaveLength(1)
})
