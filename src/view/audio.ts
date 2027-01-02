import { Quaternion, Vector3 } from 'three'
import { IMPULSE } from '../sim/propulsion.ts'
import { groundKind } from '../sim/elevation.ts'
import type { Europa } from '../sim/europa.ts'
import type { Interior } from '../sim/interior.ts'
import { HATCH } from '../sim/plating.ts'
import type { Rover } from '../sim/rover.ts'
import type { Outcome } from '../sim/golf.ts'
import type { Ship } from '../sim/ship.ts'
import type { FlightControls } from '../ui/flight-controls.ts'
import type { Headset } from './headset.ts'
import { order } from './loader.ts'
import { gust, windAt } from '../sim/rift.ts'

// Individual dry announcements, each in a 2.5-second slot of computer.mp3.
const lines = ['online', 'warp', 'drop', 'auto', 'manual', 'approach', 'orbit', 'match', 'collision', 'impact', 'heat',
  'radiation', 'shields', 'hull', 'power', 'atmosphere', 'gear', 'touchdown', 'launch', 'gravity', 'jump'] as const
export type Announcement = typeof lines[number]

const direction = new Quaternion(), position = new Vector3()
const smooth = (param: AudioParam, value: number, t: number) => param.setTargetAtTime(value, t, 0.07)

function speaker(ctx: AudioContext, bus: AudioNode, x: number, y: number, z: number, panningModel: PanningModelType = 'HRTF') {
  const node = new PannerNode(ctx, { panningModel, rolloffFactor: 0.32, refDistance: 1 })
  node.connect(bus)
  return { node, at: new Vector3(x, y, z) }
}

function bed(ctx: AudioContext, buffer: AudioBuffer, out: AudioNode, offset: number, seconds: number) {
  const source = ctx.createBufferSource(), gain = ctx.createGain()
  gain.gain.value = 0
  source.buffer = buffer
  source.loop = true
  source.loopStart = offset
  source.loopEnd = offset + seconds
  source.connect(gain).connect(out)
  source.start(0, offset)
  const set = (t: number, level: number, speed: number) => {
    smooth(gain.gain, level, t)
    smooth(source.playbackRate, speed, t)
  }
  return Object.assign(set, { stop() { source.stop(); source.disconnect(); gain.disconnect() } })
}

/** Structure-borne drill vibration and a short transducer sweep with a directional return. */
function hydrophone(ctx: AudioContext, effects: AudioBuffer, dive: Europa) {
  const motor = bed(ctx, effects, ctx.destination, 10.5, 6)
  let { ping, reply } = dive
  function sweep(time: number, level: number, pan: number, reverse: boolean) {
    const source = ctx.createOscillator(), envelope = ctx.createGain(), stereo = ctx.createStereoPanner()
    stereo.pan.value = pan
    source.frequency.value = reverse ? 1140 : 680
    source.frequency.exponentialRampToValueAtTime(reverse ? 680 : 1140, time + .19)
    envelope.gain.value = 0
    envelope.gain.linearRampToValueAtTime(level, time + .008)
    envelope.gain.exponentialRampToValueAtTime(.00001, time + .61)
    source.connect(envelope).connect(stereo).connect(ctx.destination)
    source.onended = () => { source.disconnect(); envelope.disconnect(); stereo.disconnect() }
    source.start(time)
    source.stop(time + .62)
  }
  return {
    stop: motor.stop,
    update(t: number, volume: number, moving: boolean, head?: Quaternion) {
      motor(t, volume * (dive.submerged ? moving ? .17 : .06 : dive.drilling ? .36 : 0), dive.submerged ? .44 : 1.6)
      if (dive.submerged && dive.ping !== ping) sweep(t, volume * .11, 0, false)
      if (dive.submerged && dive.reply !== reply) {
        const bearing = dive.bearing(dive.target, dive.heading(head))
        sweep(t, volume * .084, -Math.sin(bearing), dive.witnessed && !dive.home)
      }
      ping = dive.ping
      reply = dive.reply
    },
  }
}

/** Structure-borne sound inside the rover, including on airless worlds. Three short procedural loops. */
function traction(ctx: AudioContext) {
  const hz = ctx.sampleRate, buffer = ctx.createBuffer(1, hz * 3, hz), wave = buffer.getChannelData(0)
  let low = 0, rumble = 0
  for (let i = 0; i < hz; i++) {
    const a = i * Math.PI * 2 / hz, noise = Math.random() - 0.5
    low += 0.12 * (noise - low)
    rumble += 0.035 * (low - rumble)
    const fade = Math.min(1, i / 300, (hz - i) / 300)
    wave[i] = 0.42 * Math.sin(97 * a) + 0.1 * Math.sin(388 * a) + 0.038 * Math.sin(970 * a)
    wave[i + hz] = (1.4 * low + 0.06 * noise) * fade * (1 + 0.29 * Math.sin(38 * a))
    wave[i + 2 * hz] = 4 * rumble * fade
  }
  const motor = bed(ctx, buffer, ctx.destination, 0, 1)
  const tyre = bed(ctx, buffer, ctx.destination, 1, 1)
  const damper = bed(ctx, buffer, ctx.destination, 2, 1)
  const travel = new Float32Array(6)
  let first = true, thump = 0
  return {
    stop() { motor.stop(); tyre.stop(); damper.stop() },
    update(r: Rover, throttle: number, t: number, volume: number) {
      const { body } = r.ground.host
      const ice = groundKind(body.template ?? body.id) === 'ice'
      const speed = Math.min(1, r.speed / 16), rolling = Math.sqrt(speed) * r.contacts / 6
      thump *= 0.57
      for (const [i, wheel] of r.wheels.entries()) {
        if (!first) thump = Math.max(thump, Math.min(1, Math.abs(wheel.y - travel[i]!) * 12))
        travel[i] = wheel.y
      }
      first = false
      const load = r.braking || !r.charge ? 0 : Math.abs(throttle)
      motor(t, volume * (0.078 * speed + 0.09 * load), 0.67 + 3.6 * speed)
      tyre(t, volume * rolling * (r.braking ? 0.74 : 0.47), (ice ? 1.65 : 0.54) + speed)
      damper(t, volume * 0.53 * thump, 0.56 + 0.25 * speed)
    },
  }
}

/** Keep the mask and the faint fog on the glass in phase even when the audio context starts late. */
export function breathingPhase() {
  const t = performance.now() * .001
  return (t * 1.45 + .22 * Math.sin(t * .53)) % (2 * Math.PI)
}

/** Filtered air in the mask and vibrations conducted through the suit frame. */
function lifeSupport(ctx: AudioContext) {
  const hz = ctx.sampleRate, buffer = ctx.createBuffer(1, hz * 2, hz), wave = buffer.getChannelData(0)
  let low = 0, mid = 0, air = 0
  for (let i = 0; i < hz; i++) {
    const a = i * Math.PI * 2 / hz, noise = Math.random() - .5
    air += .34 * (noise - air)
    mid += .15 * (air - mid)
    low += .027 * (mid - low)
    const fade = Math.min(1, i / 180, (hz - i) / 180)
    wave[i] = (2.1 * (mid - low) + .32 * air) * fade
    wave[i + hz] = (4 * low + .45 * mid) * fade + .11 * Math.sin(121 * a) + .035 * Math.sin(363 * a)
  }
  const mask = bed(ctx, buffer, ctx.destination, 0, 1)
  const pack = bed(ctx, buffer, ctx.destination, 1, 1)
  return {
    stop() { mask.stop(); pack.stop() },
    update(v: Interior, t: number, volume: number) {
      const { suit } = v
      const braking = suit.brake || suit.stable && !suit.drifting && !v.move.lengthSq()
      const thrust = suit.boots.active || suit.holds.active ? 0 : suit.returning ? .45 :
        braking ? suit.velocity.lengthSq() > .001 ? .85 : 0 : Math.min(1, v.move.length() * (v.fast ? 1 : .65))
      const phase = breathingPhase()
      const inhale = phase < Math.PI ? Math.max(0, Math.sin(phase * 1.25)) : 0
      const exhale = Math.max(0, -Math.sin(phase))
      mask(t, volume * (.025 + .21 * inhale + .3 * exhale), .65 + .49 * inhale - .12 * exhale)
      pack(t, volume * (.047 + .41 * thrust), suit.returning ? 1.65 : .69 + .17 * thrust)
    },
  }
}

/** A rocker click, a hydraulic stroke with a mechanical stop, and a low contact thud. */
function hardware(ctx: AudioContext) {
  const hz = ctx.sampleRate, buffer = ctx.createBuffer(1, hz * 2, hz), wave = buffer.getChannelData(0)
  let low = 0, mid = 0
  for (let i = 0; i < hz; i++) {
    const t = i / hz, a = t * Math.PI * 2, noise = Math.random() - 0.5
    low += 0.021 * (noise - low)
    mid += 0.18 * (noise - mid)
    wave[i] = Math.exp(-14*t) * (4*low + 0.41*Math.sin(a*(94 - 36*t)))
    if (t < 0.1) wave[i + hz] = Math.exp(-68*t) * (noise + 0.36*Math.sin(907*a) + 0.14*Math.sin(3160*a))
    else {
      const u = t - 0.1
      const hiss = Math.max(0, Math.min(1, u*24, (0.72-u)*12))
      const stop = u < 0.72 ? 0 : Math.exp(-30*(u-0.72))
      wave[i + hz] = (mid + 0.09*Math.sin(a*(245-81*t))) * hiss + stop * (0.46*Math.sin(a*147) + mid)
    }
  }
  return buffer
}

/** Everything arrives through the hull, since a vacuum carries nothing: the laser's coolant pumps, a missile leaving its tube,
 * the slam of a railgun with its capacitors charging again, a blow to the hull, the approach chirp and the shield's ring. */
function armament(ctx: AudioContext) {
  const hz = ctx.sampleRate, buffer = ctx.createBuffer(1, hz * 5, hz), wave = buffer.getChannelData(0)
  let low = 0, mid = 0, air = 0
  for (let i = 0; i < hz; i++) {
    const t = i / hz, a = t * 2 * Math.PI, noise = Math.random() - 0.5
    low += 0.016 * (noise - low)
    mid += 0.19 * (noise - mid)
    air += 0.42 * (noise - air)
    const attack = Math.min(1, 360 * t)
    wave[i] = 0.2 * Math.sin(118 * a + 0.8 * Math.sin(6 * a)) + 0.09 * Math.sin(236 * a) +
      (0.085 + 0.03 * Math.sin(13 * a)) * Math.sin(1180 * a + 0.9 * Math.sin(47 * a)) + 0.42 * mid
    // The gas charge thumps, then the motor hisses away from the hull.
    wave[i + hz] = attack * (Math.exp(-17 * t) * (0.75 * Math.sin(a * 46 + 9 * (1 - Math.exp(-30 * t))) + 3.4 * low) +
      Math.min(1, Math.max(0, t - 0.2) * 14) * Math.exp(-4.6 * Math.max(0, t - 0.2)) * (0.85 * air + 2.4 * low) * Math.min(1, 12 * (1 - t)))
    // A crack through the frame, the mount ringing after it, and the capacitors whining back up.
    wave[i + 2 * hz] = attack * (Math.exp(-44 * t) * (1.1 * noise + 0.5 * Math.sin(a * 190)) +
      Math.exp(-13 * t) * (0.62 * Math.sin(a * 57 + 14 * (1 - Math.exp(-34 * t))) + 2.6 * low) +
      Math.exp(-9 * t) * (0.11 * Math.sin(a * 713) + 0.07 * Math.sin(a * 1181)) +
      0.05 * Math.min(1, t * 6) * Math.max(0, 1 - t / 0.5) * Math.sin(2 * Math.PI * (420 * t + 900 * t * t)))
    wave[i + 3 * hz] = attack * (Math.exp(-6 * t) * (4.8 * low + 0.38 * Math.sin(a * (80 - 44 * t))) + mid * Math.exp(-21 * t))
    if (t < 0.14) wave[i + 4 * hz] = attack * Math.exp(-36 * t) *
      (0.65 * Math.sin(a * (890 + t * 1700)) + 0.21 * Math.sin(a * 1840) + mid)
    // Fit the field discharge in the silence after the short approach chirp.
    if (t >= 0.2) {
      const u = t - 0.2, phase = 2 * Math.PI * 258 * u + 91 * (1 - Math.exp(-22 * u))
      wave[i + 4 * hz] = Math.min(1, u * 480) * Math.exp(-9 * u) *
        (0.42 * Math.sin(phase) + 0.18 * Math.sin(2.07 * phase) + mid * Math.exp(-16 * u))
    }
  }
  return buffer
}

/** A broken radio carrier. The keyed pulse is also audible on the panel probe. */
function transmission(ctx: AudioContext) {
  const hz = ctx.sampleRate, buffer = ctx.createBuffer(1, hz * 2, hz), wave = buffer.getChannelData(0)
  let noise = 0
  for (let i = 0; i < hz; i++) {
    const t = i / hz
    noise += .24 * (Math.random() - .5 - noise)
    const pulse = t < .13 ? t : t < .35 ? t - .22 : t - .46
    const envelope = Math.max(0, Math.min(1, 150 * pulse, 90 * ((t < .4 ? .11 : .4) - pulse)))
    const carrier = Math.sin(t * 4300 + 1.8 * Math.sin(t * 31))
    wave[i] = envelope * (.33 * carrier + .8 * noise) + .29 * noise * Math.sin(Math.PI * t)
    wave[i + hz] = Math.sin(Math.PI * t) * (noise + .2 * Math.sin((580 - 292 * t) * t)) * (1 - t)
  }
  return buffer
}

/** Faraday's blower, leaking seal, buckling metal, bad ballast and muffled annunciator. */
function faradaySounds(ctx: AudioContext) {
  const hz = 24000, buffer = ctx.createBuffer(1, hz * 5, hz), wave = buffer.getChannelData(0)
  let low = 0, mid = 0, air = 0
  for (let i = 0; i < hz; i++) {
    const t = i / hz, a = t * 2 * Math.PI, noise = Math.random() - .5
    air += .62 * (noise - air)
    mid += .21 * (air - mid)
    low += .038 * (mid - low)
    const fade = Math.min(1, t * 120, (1 - t) * 120)
    wave[i] = 3 * low * fade + .14 * Math.sin(83 * a + .2 * Math.sin(7 * a)) + .05 * Math.sin(251 * a)
    wave[i + hz] = (air - mid) * fade
    const strain = Math.sin(115 * a - 91 * t * t + .8 * Math.sin(8 * a)) + .42 * Math.sin(183 * a - 109 * t * t)
    wave[i + 2 * hz] = Math.sin(Math.PI * t) * (1 - t) * (4 * low + .48 * strain)
    const spark = t < .17 ? t : t - .17
    wave[i + 3 * hz] = Math.min(1, spark * 500) * Math.exp(-spark * (t < .17 ? 58 : 17)) *
      (air + .24 * Math.sin(121 * a + 1.8 * Math.sin(359 * a)))
    const pulse = t < .31 ? t : t - .31
    const horn = Math.sin(367 * a + .32 * Math.sin(86 * a)) + .24 * Math.sin(749 * a)
    wave[i + 4 * hz] = Math.max(0, Math.min(1, pulse * 30, (.19 - pulse) * 14)) * (.34 * horn + mid)
  }
  return buffer
}

/** Out in the squall of the expedition, on foot or in the open rover. */
function weathered({ lost, walker }: Ship) {
  return !!walker && lost.active && !walker.gallery && walker.ground.host.body.id === 'mars'
}

let fieldBuffer: AudioBuffer | undefined
export async function prepareFieldSounds() {
  if (fieldBuffer) return
  const { wave, hz } = await order({ kind: 'fieldSounds', url: '' })
  const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: hz, length: wave.length })
  buffer.copyToChannel(wave, 0)
  fieldBuffer = buffer
}

/** What a shot at the golf table sounds like, by how it ends. */
const SHOTS: Record<Outcome, [tones: number[], seconds: number]> = { flying: [[392, 523], .16], in: [[523, 659, 784, 1047], .6], hit: [[147, 110], .35], lost: [[330, 262], .4] }

/** Place sources in the listener's frame so orbital speed does not affect the sound. */
function cabin(ctx: AudioContext, effects: AudioBuffer, voice: AudioBuffer) {
  const main = ctx.createGain(), background = ctx.createGain()
  main.gain.value = 0
  main.connect(ctx.destination)
  background.connect(main)
  const aft = speaker(ctx, background, 0, -0.5, 2.5), vent = speaker(ctx, background, -1.2, 0.65, 0.2)
  const jets = speaker(ctx, background, 0.9, -0.8, 1.6), console = speaker(ctx, main, 0.45, -0.28, -1.15)
  const switches = speaker(ctx, main, 0, -0.4, -0.45, 'equalpower')
  const gearBay = speaker(ctx, background, 0, -1.6, 0.16, 'equalpower')
  const speakers = [aft, vent, jets, console, switches, gearBay]
  const foley = hardware(ctx)
  const engine = bed(ctx, effects, aft.node, 0.1, 5)
  const fan = bed(ctx, effects, vent.node, 5.3, 5)
  const impulse = bed(ctx, effects, jets.node, 10.5, 7)
  const tremor = bed(ctx, effects, aft.node, 10.5, 7)
  const electrical = bed(ctx, effects, console.node, 0.1, 5)
  let guns: AudioBuffer | undefined, beam: ReturnType<typeof bed> | undefined
  let tactical: ReturnType<typeof speaker> | undefined, nextChirp = 0
  let listening: Ship | undefined
  let rumble: ReturnType<typeof bed> | undefined, breakups = 0, beats = -1
  let played: Outcome | undefined, sunk = -1, nextWarning = 0
  let launches = 0, lasers = 0, hits = 0, explosions = 0, countdown = 0
  let hydro: ReturnType<typeof hydrophone> | undefined
  let wheels: ReturnType<typeof traction> | undefined
  let suit: ReturnType<typeof lifeSupport> | undefined
  let lamp = false, stableSuit = false, taut = false
  let latch = false, footfall = 0
  let pulse = 0
  let radio: AudioBuffer | undefined, carrier: AudioBufferSourceNode | undefined
  let nextCall = 0, nextKnock = 0, lastEvidence = ''
  let heard: Ship['events']['active']
  let sample: Ship['samples']['cargo']
  let cargo: ReturnType<typeof speaker> | undefined
  let relay: ReturnType<typeof speaker> | undefined, nextEcho = 0
  let outing: ReturnType<typeof fieldwork> | undefined
  let faradayBuffer: AudioBuffer | undefined, stationSound: ReturnType<typeof faraday> | undefined
  let pumping = false, actuating = false
  let speaking: AudioBufferSourceNode | null = null, pending: Announcement | null = 'online'
  let alarm = 0, next = 0
  let gear: boolean | undefined, landed = false, lastClick = -1
  let actuator: AudioBufferSourceNode | undefined
  let atmosphere = false, warp = false, jumping = false, crossing = false, guiding = '', inOrbit = false, phase = '', alert: Announcement | null = null

  /** Short bell tones, one after the other, for a race or a game. */
  function chime(tones: number[], seconds: number) {
    tones.forEach((tone, i) => {
      const source = ctx.createOscillator(), gain = ctx.createGain(), start = ctx.currentTime + .09 * i
      source.type = 'triangle'
      source.frequency.value = tone
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(.16, start + .008)
      gain.gain.exponentialRampToValueAtTime(.0005, start + seconds)
      source.connect(gain).connect(main)
      source.onended = () => { source.disconnect(); gain.disconnect() }
      source.start(start)
      source.stop(start + seconds + .02)
    })
  }

  function play(buffer: AudioBuffer, out: AudioNode, offset: number, seconds: number, level: number) {
    const source = ctx.createBufferSource(), gain = ctx.createGain()
    source.buffer = buffer
    gain.gain.value = level
    source.connect(gain).connect(out)
    source.onended = () => {
      source.disconnect()
      gain.disconnect()
      source.onended = null
      if (speaking === source) speaking = null
      if (actuator === source) actuator = undefined
    }
    source.start(0, offset, seconds)
    return source
  }

  function click(point: Vector3) {
    if (ctx.currentTime - lastClick < 0.035) return
    lastClick = ctx.currentTime
    switches.at.copy(point)
    place(switches)
    play(foley, switches.node, 1, 0.09, 0.35)
  }

  function place({ at, node }: ReturnType<typeof speaker>) {
    position.copy(at).sub(listener).applyQuaternion(direction)
    if (node.positionX) {
      node.positionX.value = position.x
      node.positionY.value = position.y
      node.positionZ.value = position.z
    } else node.setPosition(position.x, position.y, position.z)
  }

  function faraday(visitor: Interior, start: number) {
    const buffer = faradayBuffer ??= faradaySounds(ctx)
    const bus = ctx.createGain()
    bus.gain.value = 0
    bus.connect(background)
    const pipe = speaker(ctx, bus, 0, 0, 0, 'equalpower'), lamp = speaker(ctx, bus, 0, 0, 0, 'equalpower')
    const motor = bed(ctx, buffer, bus, 0, 1), leak = bed(ctx, buffer, pipe.node, 1, 1)
    const { station } = visitor, { light } = visitor.ship.missions
    let { power, safe, evacuating, saved, leaking, burning, blackout } = light
    let spark = Math.floor(light.sparkCycle), groan = start + 7, warning = start + 3.5
    return {
      visitor,
      stop() {
        motor.stop()
        leak.stop()
        pipe.node.disconnect()
        lamp.node.disconnect()
        bus.disconnect()
      },
      update(t: number, door: boolean) {
        const { habitat, transit } = station
        if (habitat) {
          pipe.at.set(-8.72, .95, -34.33)
          lamp.at.set(-3.3, 2.3, -29)
        } else {
          pipe.at.set(-4.35, .9, -13)
          lamp.at.set(1.75, 2.46, -9.5)
        }
        place(pipe)
        place(lamp)
        smooth(bus.gain, Math.min(1, HATCH - visitor.position.z), t)
        const urgent = light.remaining < 90
        const steady = light.power && !light.blackout
        const sag = steady ? 0 : Math.max(0, Math.sin(t * .81) + .42 * Math.sin(t * 2.3) - .55)
        const lift = transit ? Math.sin(Math.PI * station.gravity) : 0
        motor(t, (steady ? .085 : .065) + .09 * lift - .04 * sag, (steady ? 1.18 : .86) + .52 * lift - .25 * sag)
        const hiss = habitat ? (light.leaking ? .15 : 0) : (light.power ? .018 : .064)
        leak(t, transit ? 0 : hiss * (1 + .35 * Math.sin(t * 1.7)), .67 + .06 * Math.sin(t * .52))
        if (door) play(foley, bus, 1.12, .59, .18).playbackRate.value = .56
        if (light.blackout && !blackout) {
          play(buffer, bus, 2, 1, .2).playbackRate.value = .53
          groan = t + 10
          warning = t + 6
        } else if (spark !== Math.floor(light.sparkCycle) && !light.safe && (habitat || !light.power) && !transit) {
          play(buffer, lamp.node, 3, .65, light.burning ? .23 : .12).playbackRate.value = .8 + Math.random() * .45
        } else if (t >= groan && !light.safe && !transit) {
          play(buffer, pipe.node, 2, 1, .24).playbackRate.value = .54 + Math.random() * .3
          groan = t + (urgent ? 8 : 15) + Math.random() * 12
        }
        spark = Math.floor(light.sparkCycle)
        if (burning && !light.burning) play(foley, lamp.node, 1.12, .59, .44).playbackRate.value = .48
        if (leaking && !light.leaking) play(foley, pipe.node, 0, .6, .32)
        if (light.safe !== safe || light.power !== power || light.evacuating !== evacuating || light.saved !== saved) {
          if (light.evacuating !== evacuating || light.evacuated) play(foley, bus, 1, 1, .24)
          else play(foley, bus, 0, .6, light.safe || light.power !== power ? .32 : .16)
          play(buffer, bus, 4, .21, .12).playbackRate.value = light.safe ? .72 : 1.35
          warning = t + 12
        } else if (t >= warning && !light.safe && !transit) {
          play(buffer, lamp.node, 4, .52, station.near ? .1 : .15)
          warning = t + (urgent ? 12 : 24)
        }
        ;({ power, safe, evacuating, saved, leaking, burning, blackout } = light)
      },
    }
  }

  /** What a suit picks up on the expedition: the squall outside, then the cave and the drone. */
  function fieldwork(buffer: AudioBuffer) {
    const windward = ctx.createStereoPanner()
    windward.connect(ctx.destination)
    const wind = bed(ctx, buffer, ctx.destination, 0, 4), grit = bed(ctx, buffer, windward, 4, 3)
    const cave = bed(ctx, buffer, ctx.destination, 7, 1), drone = bed(ctx, buffer, ctx.destination, 8, 1)
    let scans: number | undefined
    return {
      stop() {
        for (const sound of [wind, grit, cave, drone]) sound.stop()
        windward.disconnect()
      },
      update(ship: Ship, headset: Headset, t: number, volume: number) {
        const walker = ship.walker!, { rift, polar, lake } = walker
        if (lake) {
          const speed = Math.min(1, lake.speed / 8), rain = lake.submerged ? 0 : lake.storm
          wind(t, volume * (lake.submerged ? .035 : .018 + .1 * rain), lake.submerged ? .36 : .9)
          grit(t, volume * .2 * rain, 1.14)
          cave(t, volume * (lake.submerged ? .09 : .04), .72)
          drone(t, volume * (.025 + speed * .11), .38 + .58 * speed)
          return
        }
        const storm = weathered(ship) ? ship.lost.dust : 0, blow = gust(ship.lost.time)
        const outside = weathered(ship) ? volume * (ship.driving ? .75 : 1) : 0
        wind(t, outside * (.03 + .24 * storm * blow), .66 + .4 * blow)
        grit(t, outside * .2 * storm * blow * blow, .86 + .22 * blow)
        if (outside) {
          // The grit rattles on whichever side of the helmet faces the wind.
          direction.copy(ship.view)
          if (headset.on) direction.multiply(headset.orientation)
          windAt(walker.up, position).applyQuaternion(walker.ground.host.spin).applyQuaternion(direction.invert())
          smooth(windward.pan, -.5 * position.x, t)
        }
        cave(t, rift ? volume * .1 : polar?.inside ? volume * .055 : 0, .8)
        drone(t, rift?.drone ? volume * .11 : 0, rift?.drone ? 1 + .035 * Math.sin(t * 1.9) + .02 * Math.sin(t * 5.3) : .5)
        const next = polar?.pulse ?? rift?.scans
        if (scans !== undefined && next !== undefined && next > scans) {
          play(buffer, ctx.destination, 9, .9, volume * .3).playbackRate.value = polar ? .7 + polar.dial * .15 : 1
        }
        scans = next
      },
    }
  }

  const listener = new Vector3()
  function update(ship: Ship, headset: Headset, volume: number, computer: boolean) {
    const t = ctx.currentTime
    if (t < next) return
    next = t + 0.03
    const visitor = ship.interior
    const { signal, story } = ship.missions
    const reception = !visitor?.eva && !story.complete && signal.reception(ship)
    const event = ship.events.active
    if (event && event !== heard && !event.deferred && !visitor && !ship.walker && !ship.paused && !reception)
      play(radio ??= transmission(ctx), console.node, 1, .6, .18)
    if (event) heard = event
    if (reception) {
      if (t >= nextCall) {
        carrier = play(radio ??= transmission(ctx), main, 0, 1, .24 * reception)
        nextCall = t + (signal.located ? 5.3 : 1.6)
      }
    } else if (carrier) {
      carrier.stop()
      carrier = undefined
      nextCall = 0
    }
    if (visitor?.eva && ship.ice?.tracking && !ship.echoes.inspected && !visitor.suit.returning) {
      // Reconstruct the bearing in the suit radio, including head turns in VR.
      relay ??= speaker(ctx, ctx.destination, 0, 0, 0)
      listener.copy(visitor.position)
      direction.setFromEuler(visitor.angles)
      if (headset.on) direction.multiply(headset.orientation)
      direction.invert()
      ship.ice.fromHatch(ship, relay.at)
      const range = relay.at.distanceTo(listener)
      relay.at.sub(listener).setLength(2).add(listener)
      place(relay)
      if (t >= nextEcho) {
        play(radio ??= transmission(ctx), relay.node, 0, .35, volume * .25).playbackRate.value = .84
        nextEcho = t + .7 + Math.min(range / 19, 3)
      }
    } else if (relay) {
      relay.node.disconnect()
      relay = undefined
      nextEcho = 0
    }
    if (visitor?.boarding && visitor.position.z < -21) {
      const state = [story.scanned, story.open, story.powered, story.log, story.recorder, story.choice].join()
      if (state !== lastEvidence) {
        if (lastEvidence) play(foley, ctx.destination, 0, .56, volume * .37)
        if (story.scanned && !story.powered) play(radio ??= transmission(ctx), ctx.destination, 0, 1, volume * .2)
        lastEvidence = state
      }
      if (story.choice !== 'isolate') {
        cargo ??= speaker(ctx, ctx.destination, 0, 0, -48)
        listener.copy(visitor.position)
        direction.setFromEuler(visitor.angles)
        if (headset.on) direction.multiply(headset.orientation)
        direction.invert()
        place(cargo)
        if (t >= nextKnock) {
          const near = visitor.position.z < -39
          play(radio ??= transmission(ctx), cargo.node, 1, 1, volume * .72).playbackRate.value = near ? .54 : .78
          nextKnock = t + (near ? 2.4 : 5.7)
        }
      }
    } else lastEvidence = ''
    const lock = visitor?.deck === 'Airlock' && !visitor.eva ? visitor.airlock : null
    const station = visitor?.station
    const aboard = visitor && !visitor.eva && ship.moored?.name === 'Faraday' && station?.aboard
    if (stationSound && (!aboard || stationSound.visitor !== visitor)) {
      stationSound.stop()
      stationSound = undefined
    }
    const moving = !!lock && lock.outer > 0 && lock.outer < 1 || !!station?.aboard &&
      (station.door > 0 && station.door < 1 || station.gate > 0 && station.gate < 1 || station.rim > 0 && station.rim < 1)
    const venting = !!lock && lock.pressure > 0 && lock.pressure < 1
    const door = moving && !actuating
    if (door) play(foley, main, 1, 1, .48)
    if (venting && !pumping) play(foley, main, 1.12, .59, .25).playbackRate.value = .35
    if (lock && !venting && pumping) play(foley, main, 0, .35, .29)
    actuating = moving
    pumping = venting
    if (visitor?.eva) {
      const s = visitor.suit, tension = s.taut
      if (ship.samples.cargo?.in === 'Suit' && sample !== ship.samples.cargo) {
        sample = ship.samples.cargo
        play(foley, ctx.destination, 1, .52, volume * .37).playbackRate.value = .8
      }
      const tools = visitor.tools
      if (tools.pulse > pulse) {
        play(foley, ctx.destination, 0, .24, volume * .33)
        if (tools.aim && tools.aim.x > 0 && tools.held) {
          play(foley, ctx.destination, 1, .72, volume * .49).playbackRate.value = ship.systems.maintenance.tool === 'Cutter' ? 1.24 : .88
        }
      }
      pulse = tools.pulse
      const attached = s.boots.active || s.holds.active
      if (!suit) {
        smooth(main.gain, 0, t)
        suit = lifeSupport(ctx)
      } else if (s.boots.active && s.velocity.lengthSq() > .01 && t >= footfall) {
        play(foley, ctx.destination, 0, .32, volume * .24)
        play(foley, ctx.destination, 1, .085, volume * .13)
        footfall = t + .7 / s.velocity.length()
      } else if (tension && !taut) play(foley, ctx.destination, 0, .8, volume * .48)
      else if (attached !== latch) play(foley, ctx.destination, 0, .35, volume * .4)
      else if (lamp !== s.lamp || stableSuit !== s.stable) play(foley, ctx.destination, 1, .09, volume * .31)
      latch = attached
      lamp = s.lamp
      stableSuit = s.stable
      taut = tension
      return suit.update(visitor, t, volume)
    }
    if (suit) { suit.stop(); suit = undefined }
    direction.copy(ship.view)
    if (headset.on) direction.multiply(headset.orientation)
    direction.invert().multiply(station?.attitude ?? ship.attitude)
    listener.setScalar(0)
    if (ship.interior) listener.copy(ship.interior.position)
    if (headset.on) listener.add(headset.face)
    if (aboard) {
      stationSound ??= faraday(visitor, t)
      stationSound.update(t, door)
    }
    const w = ship.weapons
    if (!w.threat) nextChirp = 0
    if (w.selected) {
      guns ??= armament(ctx)
      const seconds = Math.ceil(w.countdown)
      if (seconds && seconds !== countdown) play(guns, console.node, 4, 0.14, 0.4)
      countdown = seconds
      beam ??= bed(ctx, guns, switches.node, 0, 1)
      beam(t, w.beaming ? 0.32 : 0, 0.93 + w.heat * 0.26)
      if (ship === listening) {
        if (w.launches > launches) play(guns, switches.node, 1, 0.98, 0.65)
        if (w.slugs > lasers) play(guns, switches.node, 2, 0.56, 0.62)
        if (w.explosions > explosions) play(guns, gearBay.node, 3, 0.96, 0.48)
      }
      if (w.warningSource) {
        tactical ??= speaker(ctx, main, 0, 0, 0)
        tactical.at.copy(w.warning).multiplyScalar(1.3).add(listener)
        place(tactical)
        if (w.hit) {
          if (ship === listening && w.hits > hits) {
            if (w.shieldHit) play(guns, tactical.node, 4.2, 0.75, 0.68)
            else play(guns, tactical.node, 3, 0.96, 0.78)
          }
        } else if (t >= nextChirp) {
          play(guns, tactical.node, 4, 0.14, 0.52)
          nextChirp = t + w.warningInterval
        }
      }
    } else if (beam) {
      beam.stop()
      beam = undefined
    }
    const { forge, defense } = ship, blows = forge.breakups + defense.blows, lit = forge.firing || defense.burning
    if (forge.busy || forge.wreck || defense.loud) {
      guns ??= armament(ctx)
      rumble ??= bed(ctx, guns, aft.node, 0, 1)
      const heat = forge.wound?.heat ?? defense.heat, melt = forge.wound?.collapse ?? 0
      rumble(t, forge.busy || defense.burning ? (lit ? .3 : .1) + .07 * melt : 0, lit ? .24 + .16 * heat + .05 * melt : .16)
      // One long, low blow, slowed down from the hull impact.
      if (ship === listening && blows > breakups) {
        play(guns, aft.node, 3, 0.96, 1).playbackRate.value = .22
        play(guns, gearBay.node, 3, 0.96, .7).playbackRate.value = .4
      }
    } else if (rumble) {
      rumble.stop()
      rumble = undefined
    }
    breakups = blows
    const { race } = ship, beat = race && race.time < 0 ? Math.ceil(-race.time) : race?.splits.length ? 10 + race.splits.length : race ? 0 : -1
    if (race && ship === listening && beat !== beats) {
      if (race.time < 0) { if (beat <= 3) chime([440], .18) }
      else if (!beat) chime([880], .5)
      else if (race.over) chime(race.record ? [523, 659, 784, 1047] : [523, 659, 784], .5)
      else if (race.missed.has(race.next - 1)) chime([196, 185], .3)
      else chime([659, 988], .22)
    }
    beats = beat
    const game = ship.dive, step = !game ? -1 : game.over ? 1e4 : game.time < 0 ? -10 + Math.ceil(-game.time) : 10 * game.caught + (game.kept < 1 ? 1 : 0)
    if (game && ship === listening && step !== sunk) {
      if (game.over) chime(game.lost ? [220, 165, 110] : game.record ? [523, 659, 784, 1047] : [523, 659, 784], .5)
      else if (game.time < 0) { if (step <= -7) chime([440], .18) }
      else if (step % 10) chime([523, 784], .3)
      // Each find of a chain sounds higher.
      else if (step > sunk && game.caught) chime([523 * 1.1225 ** (2 * game.chain - 2)], .2)
      else if (!game.caught) chime([880], .5)
    }
    sunk = step
    const strained = !!game && !game.over && game.depth > 0 && game.strain > .7
    if (strained && ctx.currentTime > nextWarning) {
      nextWarning = ctx.currentTime + 1.1 - .7 * game.strain
      chime([740, 622], .12)
    }
    // The rest of the bridge waits while the pilot plays.
    const shot = ship.golf?.shot?.outcome
    if (shot && shot !== played) chime(...SHOTS[shot])
    played = shot
    listening = ship
    launches = w.launches
    lasers = w.slugs
    hits = w.hits
    explosions = w.explosions
    if (fieldBuffer && (weathered(ship) || ship.walker?.rift || ship.walker?.polar || ship.walker?.lake)) {
      if (!outing) {
        smooth(main.gain, 0, t)
        outing = fieldwork(fieldBuffer)
      }
      outing.update(ship, headset, t, volume)
    } else if (outing) { outing.stop(); outing = undefined }
    if (ship.driving) {
      if (!wheels) {
        smooth(main.gain, 0, t)
        wheels = traction(ctx)
      }
      return wheels.update(ship.driving, ship.thrust.z, t, volume)
    }
    if (wheels) { wheels.stop(); wheels = undefined }
    if (outing) return
    const dive = ship.walker?.dive
    if (dive) {
      if (!hydro) {
        smooth(main.gain, 0, t)
        hydro = hydrophone(ctx, effects, dive)
      }
      return hydro.update(t, volume, !!ship.thrust.lengthSq(), headset.on ? headset.orientation : undefined)
    }
    if (hydro) { hydro.stop(); hydro = undefined }
    if (ship.output || ship.arcade.load) jets.at.copy(ship.exhaust).multiplyScalar(1.7)
    for (const source of speakers) place(source)
    if (gear !== undefined && gear !== ship.gear) {
      actuator?.stop()
      actuator = play(foley, gearBay.node, 1.1, 0.9, 0.57)
    }
    if ((ship.landed && !landed) || (ship.impact && alert !== 'impact')) play(foley, gearBay.node, 0, 0.8, ship.impact ? 1 : 0.58)
    const driving = ship.drive.active, jump = !!ship.jumpTime, order = ship.autopilot?.command ?? ''
    const progress = ship.wormhole?.progress ?? 0
    const stage = ship.autopilot?.phase ?? '', warning = ship.alert
    const entry = ship.systems.space.density > 0.000002
    const stable = ship.assist === 'orbit' && (inOrbit || (ship.navigation.course?.e ?? 1) < 0.01)
    if (progress && !crossing) play(effects, console.node, 17.7, 2.7, 0.38).playbackRate.value = .72
    else if ((driving && !warp) || (jump && !jumping)) play(effects, aft.node, 17.7, 2.7, 0.66)
    crossing = progress > 0
    if ((!driving && warp) || (!jump && jumping)) play(effects, aft.node, 20.6, 1.5, 0.62)
    if (warning && warning !== alert) {
      pending = warning
      speaking?.stop()
      speaking = null
      alarm = 0
    } else if (!warning) {
      if (ship.landed && !landed) pending = 'touchdown'
      else if (landed && order === 'Lift off') pending = 'launch'
      else if (ship.gear && !gear) pending = 'gear'
      else if (jumping && !jump) pending = 'jump'
      else if (entry && !atmosphere) pending = 'atmosphere'
      else if (stable && !inOrbit) pending = 'orbit'
      else if (warp && !driving && order) pending = 'approach'
      else if (driving !== warp) pending = driving ? 'warp' : 'drop'
      else if (stage === 'Follow' && phase !== 'Follow') pending = 'match'
      else if (!order && guiding && ship.assist === 'coast') {
        const matched = (guiding === 'Match velocity' || guiding === 'Intercept') && ship.reference === ship.target &&
          ship.world.motion(ship.target.body.id, position).distanceTo(ship.velocity) < 0.06
        pending = matched ? 'match' : 'manual'
      } else if (order && order !== guiding) pending = 'auto'
    }
    if (warning && warning !== 'impact' && t >= alarm) {
      play(effects, console.node, 22.3, 0.96, 0.42)
      alarm = t + 4
    }
    if (!computer) {
      pending = null
      speaking?.stop()
      speaking = null
    }
    if (pending && !speaking) {
      speaking = play(voice, console.node, lines.indexOf(pending) * 2.5, 2.5, 1)
      pending = null
    }
    gear = ship.gear
    landed = ship.landed
    atmosphere = entry
    warp = driving
    jumping = jump
    guiding = order
    inOrbit = stable
    phase = stage
    alert = warning

    const thrust = ship.impact || ship.systems.lost ? 0 : ship.arcade.load || (ship.output / IMPULSE) ** 0.34
    const air = Math.min(1, ship.systems.space.pressure / 120000)
    const power = jump ? 1 : driving ? Math.min(1, Math.log1p(ship.drive.speed) / 19) : 0.52 * thrust
    // Drop the engine tone as the throat narrows, then let it rise back into the arrival cue.
    const depth = Math.sin(progress * Math.PI)
    smooth(main.gain, volume * (ship.external ? 0.52 : 1), t)
    smooth(background.gain, speaking ? 0.38 : 1, t)
    const cooling = ship.systems.cooling ? Math.max(power, Math.min(1, (ship.systems.kelvin - 500) / 480)) : 0
    fan(t, 0.055 + 0.07 * cooling, 0.96 + 0.43 * cooling)
    engine(t, ship.systems.offline ? 0.035 : 0.25 + power * 0.26, 1.15 + power * 1.55 - 1.65 * depth)
    impulse(t, 0.43 * thrust, 0.62 + 0.6 * thrust)
    tremor(t, 0.34 * Math.max(thrust ** 3, power * 0.62, air, depth), 0.32 + power * 0.11 + .16 * depth)
    electrical(t, 0.023 + power * 0.01 + .035 * depth, 5.4 + 2.2 * depth)
  }
  return { update, click }
}

/** The bridge, rover and EVA suit share one sound preference. */
export class BridgeAudio {
  private context?: AudioContext
  private mix?: ReturnType<typeof cabin>
  private quiet = false
  computer = true
  volume = 0.55
  failure = false

  constructor(private readonly inputs: FlightControls) {}

  get enabled() { return !!this.context }
  get status() {
    if (this.failure) return 'Audio unavailable'
    if (!this.context) return 'Sound off'
    if (!this.mix) return 'Loading audio'
    return this.context.state === 'running' || this.quiet ? 'Sound on' : 'Audio blocked'
  }

  toggle() {
    this.inputs.adjust({ sound: !this.enabled })
    if (this.enabled) return this.close()
    return this.start()
  }

  async start() {
    if (this.enabled || !this.inputs.settings.sound) return
    this.failure = false
    this.quiet = false
    let current: AudioContext | undefined
    try {
      const ctx = current = this.context = new AudioContext()
      void ctx.resume().catch(() => {})
      const load = async (name: string) => {
        const response = await fetch(import.meta.env.BASE_URL + 'audio/' + name + '.mp3')
        if (!response.ok) throw new Error('Missing cabin audio')
        return ctx.decodeAudioData(await response.arrayBuffer())
      }
      const [effects, voice] = await Promise.all([load('bridge'), load('computer')])
      if (ctx === this.context) this.mix = cabin(ctx, effects, voice)
    } catch {
      if (current !== this.context) return
      this.close()
      this.failure = true
    }
  }

  silence(silent: boolean) {
    const ctx = this.context
    if (ctx && this.quiet !== silent) {
      this.quiet = silent
      void (silent ? ctx.suspend() : ctx.resume()).catch(() => {})
    }
  }

  update(ship: Ship, headset: Headset) {
    if (!this.context) return
    const { walker } = ship
    const audible = !walker || walker.dive || !walker.map && (ship.driving || fieldBuffer && (walker.lake || walker.rift || walker.polar || weathered(ship)))
    this.silence(!audible || ship.surveying && !ship.golf || ship.paused ||
      ship.holdingBattle(headset.on) || (headset.on ? !headset.visible : document.hidden))
    if (!this.quiet) this.mix?.update(ship, headset, this.volume, this.computer)
  }

  click(point: Vector3) {
    if (!this.quiet) this.mix?.click(point)
  }

  close() {
    void this.context?.close().catch(() => {})
    this.context = this.mix = undefined
  }
}
