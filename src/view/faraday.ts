import { BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CustomBlending, CylinderGeometry, Group, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3, Vector4, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Interior } from '../sim/interior.ts'
import type { CREW } from '../sim/station.ts'
import type { parts } from './hull.ts'
import { paint } from './paint.ts'
import type { DockKit } from './spine.ts'

const { clamp, smoothstep } = MathUtils
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z)
const UP = vec(0, 1, 0), AFT = vec(0, 0, 1), FORE = vec(0, 0, -1), PORT = vec(-1, 0, 0), STARBOARD = vec(1, 0, 0), SIDES = [-1, 1] as const
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)')

const ink = 0x0d1523, soot = 0x07090d, slate = 0x3b4a5c, steel = 0x7b8d9e, pearl = 0xc3cbd2, bronze = 0xae6332, gold = 0xdd9c5d, orange = 0xc9531c, amber = 0xff9942, red = 0xff2a14

/** The cabinet beside Jo, the burst riser across from it, the sagging lamps and the split behind the bunks. */
const CABINET = vec(4.5, -.33, -12.98), RISER = vec(-4.35, .9, -13), LAMP = vec(1.75, 2.46, -9.5), PANEL = vec(-3.3, 2.3, -29), SPLIT = vec(-8.72, .95, -34.33)
/** Where the fire lights the docks from. */
export const FIRE = vec(4.02, .12, -12.98)
/** Battery lamps in the docks: how far out, how high, and one every so many metres of Z. */
const BATTERY = { x: 2.35, y: 2.4, from: -9.3, step: 4.9 }, TUBE = vec(.5, 1.88, -6.04)

type Person = typeof CREW[number]['id']

// ——— State ———

/** Follows the story and eases everything it changes, so no light aboard ever jumps. */
export class Crisis {
  /** Aboard Faraday, whatever became of it. */
  active = false
  /** Nothing is left of the emergency but the damage. */
  settled = false
  readonly uniforms = {
    /** Power in the docks and in the wheel, orbit restored, evacuation called. */
    supply: { value: new Vector4() },
    /** Swell of the battery lamps, phase of the guide lights, daylight on Jupiter, heat of the upper air. */
    mood: { value: new Vector4() },
    /** Fire in the docks, coolant leak, air leak, spin lost. */
    harm: { value: new Vector4() },
  }
  private visitor?: Interior
  private last = 0
  private readonly out = new Vector3()
  private readonly sun = new Vector3()

  update(v: Interior, time: number) {
    const { ship } = v, port = ship.moored
    this.active = port?.name === 'Faraday'
    if (!port || !this.active) {
      this.visitor = undefined
      return
    }
    const { light } = ship.missions, { supply: { value: supply }, mood: { value: mood }, harm: { value: harm } } = this.uniforms
    const cut = this.visitor !== v || time < this.last || ship.paused, dt = cut ? 0 : Math.min(time - this.last, .1), still = lessMotion.matches
    this.visitor = v
    this.last = time
    const ease = (now: number, goal: boolean, seconds: number) => cut ? +goal : clamp(now + (goal ? dt : -dt) / seconds, 0, 1)
    const { power, safe, evacuating, blackout, remaining } = light
    supply.set(ease(supply.x, power, 3.5), ease(supply.y, power && !blackout, 2.5), ease(supply.z, safe, 6), ease(supply.w, evacuating, 1.4))
    harm.set(ease(harm.x, light.burning, 1.6), ease(harm.y, !power && !safe, 5), ease(harm.z, light.leaking, 1.2), ease(harm.w, blackout, 3))
    // The guide lights in the floor of the wheel run at 0.4 Hz. The lamps swell every five seconds.
    const march = still ? 0 : time * 2.5 % (2 * Math.PI)
    this.out.subVectors(port.position, port.host.position).normalize()
    this.sun.subVectors(ship.world.get('sun').position, port.host.position).normalize()
    mood.set(still ? .85 : .84 + .16 * Math.sin(time * 1.25), march, smoothstep(this.out.dot(this.sun), -.2, .35), safe ? mood.w * Math.exp(-dt) : 1 - smoothstep(remaining, 0, 110))
    this.settled = supply.z === 1 && !harm.x && !harm.y && !harm.z && !harm.w && mood.w < .003
  }

  /** What falls on someone standing at their post. */
  shade(id: Person, out: Color) {
    if (!this.active || this.settled) return out.setRGB(1, 1, 1)
    const { supply: { value: s }, mood: { value: m }, harm: { value: h } } = this.uniforms
    const docks = id === 'engineer' || id === 'fuel', on = Math.max(.55 * (docks ? s.x : s.y), s.z), fire = id === 'engineer' ? h.x : 0
    if (docks) out.setRGB(.42 * m.x + .5 * fire, .25 + .17 * fire, .36)
    else if (id === 'watch') out.setRGB(.26 + .42 * m.z, .2 + .27 * m.z, .28 + .1 * m.z)
    else out.setRGB(.3, .42, .42)
    return out.setRGB(MathUtils.lerp(out.r, 1, on), MathUtils.lerp(out.g, 1, on), MathUtils.lerp(out.b, 1, on))
  }
}

/** Shared by the rooms. A circuit wakes outwards from whoever closed it: `far` runs from 0 beside them to 1 at the end.
 * The auxiliary set was sized for the docks. It leaves the wheel in twilight until the orbit is safe. */
export const SUPPLY = `
  uniform vec4 supply, mood, harm;
  const vec3 RED = vec3(1.,.062,.03), TEA = vec3(1.,.7,.41), GO = vec3(.1,.95,.42);
  float waking(float far, float aux) { return max(aux*smoothstep(0.,.3,aux*1.3-far),smoothstep(0.,.3,supply.z*1.3-far)); }
  float docks(float z) { return waking(min(1.,abs(z+14.2)/9.),supply.x)*(1.-.58*(1.-supply.z)); }
  float wheel(vec2 p) { return waking(min(1.,length(p-vec2(4.35,-34.))/15.),supply.y)*(1.-.86*(1.-supply.z)); }`

const num = (x: number) => `(${x.toFixed(3)})`

/** Battery lamps for the docks, with their mirror image in the deck. */
export const BATTERIES = SUPPLY + `
  float mains(float z) { return z < -24.5 ? wheel(vec2(0.,z)) : docks(z); }
  vec3 battery(vec3 p, vec3 N, vec3 R, float edge) {
    vec3 lamp = p.z > -7.5 ? vec3(${num(TUBE.x)},${num(TUBE.y)},${num(TUBE.z)}) :
      vec3(${num(BATTERY.x)},${num(BATTERY.y)},${num(BATTERY.from)}+${num(BATTERY.step)}*floor((p.z-${num(BATTERY.from)})/${num(BATTERY.step)}+.5));
    vec3 to = lamp-vec3(abs(p.x),p.yz);
    float d2 = dot(to,to);
    float light = (p.z > -7.5 ? 2.3 : 4.6)*(.12+max(0.,dot(vec3(N.x*sign(p.x),N.yz),to))/sqrt(d2+.01))/(.7+d2);
    if (R.y > .03) {
      vec3 hit = p+R*((lamp.y-p.y)/R.y);
      vec2 q = vec2(abs(hit.x),hit.z)-lamp.xz;
      light += (.12+1.4*edge)*max(0.,N.y)*exp(-5.*dot(q,q));
    }
    return RED*mood.x*light;
  }`

// ——— Damage ———

/** Everything bolted, burst or left loose in the docks. The aisle and both doorways stay clear. */
export function dockDamage(k: DockKit) {
  const { box, rod, ring, hose, jointed, add } = k
  for (const s of SIDES) {
    for (const z of [0, 1, 2].map(i => BATTERY.from - i * BATTERY.step)) {
      box(ink, s * BATTERY.x, BATTERY.y + .08, z, .2, .1, .42)
      box(red, s * BATTERY.x, BATTERY.y + .015, z, .13, .05, .32, 'battery')
      for (const t of [-.11, 0, .11]) box(steel, s * BATTERY.x, BATTERY.y + .005, z + t, .16, .06, .012)
    }
    box(ink, s * TUBE.x, TUBE.y + .05, TUBE.z, .12, .06, .3)
    box(red, s * TUBE.x, TUBE.y + .015, TUBE.z, .07, .03, .24, 'battery')
    // Housings for the posts: isolation and power to starboard, coolant and fuel to port
    box(ink, s * 5.0, 2.03, -14.2, .07, .28, 1.62)
    for (const t of SIDES) rod(steel, vec(s * 5, 2.16, -14.2 + t * .6), vec(s * 5, 2.58, -14.2 + t * .6), .014, 6)
  }
  box(slate, -2.75, 1.5, -20.3, 1.74, .36, .05)
  box(ink, -2.3, 1.5, -7.735, 1.3, .32, .05)

  // The cabinet: a shell open towards the aisle, one door torn back on its lower hinge
  const { x, y, z } = CABINET, tall = 1.9
  box(slate, x + .25, y, z, .06, tall, .54)
  for (const s of SIDES) {
    box(slate, x, y, z + s * .27, .56, tall, .035)
    box(slate, x, y + s * (tall / 2 - .02), z, .56, .04, .54)
    box(steel, x - .285, y, z + s * .27, .02, tall, .05)
  }
  box(soot, x + .2, y + .3, z, .02, 1.2, .48)
  for (let i = 0; i < 3; i++) {
    const at = z + .15 - i * .15
    box(ink, x + .12, y - .35, at, .14, .34, .1)
    box(i === 1 ? orange : steel, x + .04, y - .3 + (i === 1 ? .07 : -.03), at, .05, .1, .035)
    rod(bronze, vec(x + .14, y - .18, at), vec(x + .14, y + .75, at), .014, 6)
  }
  for (const [i, h] of [.62, .35, .08].entries()) box(i === 1 ? soot : slate, x + .1, y + h, z + .02 * i, .12, .16, .42, undefined, .1 * (i - 1))
  box(slate, x - .5, y + .1, z + .37, .5, 1.6, .03, undefined, .05, 0, .42)
  box(soot, x - .52, y + .42, z + .345, .36, .7, .012, undefined, .05, 0, .42)
  box(ink, x - .5, y - .4, z + .345, .4, .12, .012, 'hazard', .05, 0, .42)
  for (const [i, tint] of [ink, bronze, ink].entries()) hose(tint, [vec(x + .1, y + tall / 2 - .02, z - .12 + i * .12), vec(x + .16 - i * .06, .95, z + .02 + i * .07), vec(x - .06 + i * .12, 1.7, z - .06), vec(x + .1 * i, 2.5, z + .05)], .028)
  // One cable burned through and curls out of the door.
  hose(ink, [vec(x + .1, .45, z + .05), vec(x - .18, .3, z + .02), vec(x - .33, -.02, z - .06), vec(x - .27, -.24, z - .1)], .024)
  hose(gold, [vec(x - .27, -.24, z - .1), vec(x - .23, -.3, z - .11), vec(x - .26, -.35, z - .08)], .009)

  // The coolant riser, split and rimed with frost
  rod(steel, vec(RISER.x, -1.28, RISER.z), vec(RISER.x, 2.5, RISER.z), .075, 14)
  for (const h of [-1.1, .2, 1.75, 2.3]) ring(gold, vec(RISER.x, h, RISER.z), UP, .085, .02, undefined, 18)
  rod(pearl, vec(RISER.x, .68, RISER.z), vec(RISER.x, 1.13, RISER.z), .083, 14)
  box(soot, RISER.x - .02, RISER.y, RISER.z + .075, .03, .24, .025, undefined, .24)
  for (const [i, a] of [-.5, .1, .55].entries()) box(steel, RISER.x + .05 * a, RISER.y - .1 + i * .1, RISER.z + .1, .02, .12, .07, undefined, a, -.5)
  box(slate, -4.72, .5, RISER.z, .74, .06, .08)
  // Ren's three bottles on the shelf behind the counter
  for (const [at, r, h] of [[-13.62, .075, .22], [-13.9, .095, .3], [-14.76, .085, .26]] as const) {
    rod(pearl, vec(-5.12, -.595, at), vec(-5.12, -.595 + h, at), r, 16)
    rod(orange, vec(-5.12, -.595 + h, at), vec(-5.12, -.555 + h, at), r * .5, 12)
    box(ink, -5.12, -.5, at, .22, .025, r * 2 + .03)
  }

  // A lamp tray hangs by its cable near the hatch, and two ceiling panels have sprung.
  box(steel, LAMP.x + .04, 2.4, LAMP.z - .35, .46, .03, 1.05, undefined, .1, .17)
  box(ink, LAMP.x + .04, 2.385, LAMP.z - .35, .3, .03, .9, undefined, .1, .17)
  box(slate, .55, 2.4, -11.6, .95, .035, 1.5, undefined, -.13, .03)
  hose(ink, [vec(LAMP.x, 2.6, LAMP.z), vec(LAMP.x - .12, 2.3, LAMP.z + .06), vec(LAMP.x + .06, 2.16, LAMP.z - .03), vec(LAMP.x + .02, 2.08, LAMP.z + .06)], .013)
  hose(bronze, [vec(LAMP.x + .1, 2.6, LAMP.z + .1), vec(LAMP.x + .2, 2.34, LAMP.z + .13), vec(LAMP.x + .13, 2.23, LAMP.z + .05)], .009)
  // Wall plates pushed in between the frames
  for (const [px, py, pz, roll, pitch] of [[5.6, 1.7, -17, .16, .1], [-5.62, 1.55, -14.95, -.14, -.08], [5.6, 1.75, -9.5, .2, -.12]] as const) {
    box(steel, px, py, pz, .035, .72, .95, 'plate', roll, pitch)
    for (const t of SIDES) box(bronze, px - Math.sign(px) * .03, py - .3, pz + t * .4, .02, .05, .05)
  }
  // Tools and a spent extinguisher that nobody had time to stow
  jointed('adrift', vec(4.05, .95, -11.9), () => {
    rod(orange, vec(4.05, .75, -11.9), vec(4.05, 1.1, -11.9), .07, 14)
    rod(ink, vec(4.05, 1.1, -11.9), vec(4.05, 1.17, -11.9), .03, 10)
    hose(ink, [vec(4.05, 1.16, -11.9), vec(4.16, 1.12, -11.9), vec(4.17, .95, -11.87)], .012)
  })
  jointed('adrift', vec(-4.1, .1, -16.1), () => {
    box(gold, -4.1, .1, -16.1, .2, .27, .018)
    box(pearl, -4.1, .09, -16.088, .17, .22, .008)
  })
  for (const [i, [bx, by, bz]] of ([[4.15, 1.3, -10.2], [-4.2, 1.35, -12.1], [4.2, .75, -17.6], [-4.05, 1.1, -18.4], [3.95, 1.45, -13.9]] as const).entries())
    jointed('adrift', vec(bx, by, bz), () => add(new CylinderGeometry(.028, .028, .02, 6).rotateX(i).translate(bx, by, bz), i % 2 ? steel : gold))
}

/** What is left on the cabinet once the ring is pulled. */
export function foam({ add }: DockKit) {
  for (let i = 0; i < 26; i++) {
    const at = (k: number) => { const v = Math.sin(i * k + k) * 43758.5453; return v - Math.floor(v) }
    const r = .06 + .1 * at(5.1)
    add(new SphereGeometry(1, 9, 6).scale(r, r * .85, r).translate(CABINET.x - .3 + .3 * at(3.7), CABINET.y - .42 + 1.15 * at(7.3), CABINET.z - .22 + .44 * at(11.9)), i % 5 ? 0xe6ece9 : 0xc9d2d4)
  }
}

type WheelKit = ReturnType<typeof parts>
const tube = (kit: WheelKit, color: number, points: Vector3[], r: number) => kit.add(new TubeGeometry(new CatmullRomCurve3(points, false, 'centripetal'), points.length * 5, r, 6), color)

/** The wheel keeps its walkways. Damage stays overhead, against the walls or on the furniture. */
export function wheelDamage(kit: WheelKit) {
  const { box, add } = kit
  // Control hangs over Nia's desk, and each room at the ends has a place to gather.
  box(ink, 4.66, 1.78, -34, .07, .3, 1.82)
  for (const t of SIDES) box(steel, 4.68, 2.15, -34 + t * .7, .03, .5, .03)
  for (const s of SIDES) {
    box(ink, s * 11.24, 2.05, -30.5, .07, .37, 2.32)
    box(0x2f9d72, s * 11.24, 1.845, -30.5, .09, .035, 2.32)
    for (const t of SIDES) box(steel, s * 11.24, 2.35, -30.5 + t * .9, .03, .28, .03)
  }
  box(ink, 0, 2.235, -36.115, 1.66, .31, .03)
  box(ink, -2.25, 1.62, -24.72, 1.3, .32, .03)

  // Lounge: a ceiling panel down on one edge, trailing its wires
  box(0xb9b9ac, PANEL.x - .15, 2.22, PANEL.z, 1.05, .05, 1.35, .24, .05)
  box(ink, PANEL.x - .2, 2.4, PANEL.z, .8, .05, 1.1)
  tube(kit, ink, [vec(PANEL.x + .1, 2.5, PANEL.z), vec(PANEL.x + .16, 2.16, PANEL.z + .1), vec(PANEL.x + .04, 1.95, PANEL.z + .02), vec(PANEL.x + .1, 1.84, PANEL.z + .08)], .013)
  tube(kit, bronze, [vec(PANEL.x + .22, 2.5, PANEL.z - .2), vec(PANEL.x + .27, 2.24, PANEL.z - .24), vec(PANEL.x + .19, 2.08, PANEL.z - .16)], .009)

  // The burst air line above the way to the lab
  add(new CylinderGeometry(.045, .045, 1.12, 10).rotateZ(Math.PI / 2).translate(6.4, 1.2, -32.07), steel)
  for (const x of [5.94, 6.86]) add(new TorusGeometry(.05, .014, 5, 14).rotateY(Math.PI / 2).translate(x, 1.2, -32.07), 0xd4914c)
  box(soot, 6.36, 1.205, -32.028, .16, .024, .012, .3)

  // Crew quarters: a jagged split behind the upper bunk, with Val's lamp cable running through it
  const jag = [[-.34, .27], [-.17, .1], [-.05, .13], [.1, -.07], [.2, -.03], [.36, -.26]] as const
  for (let i = 1; i < jag.length; i++) {
    const [a, b] = jag[i - 1]!, [c, d] = jag[i]!, long = Math.hypot(c - a, d - b), roll = Math.atan2(d - b, c - a), wide = .03 + .022 * (2.5 - Math.abs(i - 3))
    const at = [SPLIT.x + (a + c) / 2, SPLIT.y + (b + d) / 2] as const
    box(soot, at[0], at[1], SPLIT.z + .002, long + .02, wide, .012, roll)
    for (const s of SIDES) box(steel, at[0] - s * Math.sin(roll) * wide * .8, at[1] + s * Math.cos(roll) * wide * .8, SPLIT.z + .02, long * .86, .035, .012, roll, s * .75)
  }
  tube(kit, bronze, [vec(SPLIT.x + .08, SPLIT.y - .05, SPLIT.z), vec(SPLIT.x - .02, SPLIT.y - .02, SPLIT.z + .06), vec(-8.98, .82, -34.27), vec(-9.1, .92, -34.27), vec(-9.12, 1.02, -34.27)], .009)
  add(new CylinderGeometry(.045, .055, .05, 14).rotateX(Math.PI / 2).translate(-9.12, 1.06, -34.28), 0xd4914c)
  add(new CylinderGeometry(.034, .034, .02, 14).rotateX(Math.PI / 2).translate(-9.12, 1.06, -34.25), 0xff9942)

  // The lab: Sam's telescope, its lens starred, and an orange pressure kit
  const scope = new Matrix4().makeRotationZ(.52).setPosition(13.05, .28, -28.9)
  for (const [r, end, at, long, tint] of [[.1, .1, 0, .78, 0xe9e1d0], [.115, .115, .4, .1, 0xd4914c], [.045, .06, -.46, .16, 0x354858]] as const)
    add(new CylinderGeometry(end, r, long, 18).translate(0, at, 0).applyMatrix4(scope), tint)
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3 + .4, foot = vec(13.05 + .34 * Math.cos(a), -1.27, -28.9 + .34 * Math.sin(a))
    tube(kit, 0x354858, [vec(13.05, .2, -28.9), vec(13.05, .2, -28.9).lerp(foot, .5), foot], .018)
  }
  box(orange, 12.75, -1.12, -32.35, .5, .3, .34)
  box(ink, 12.75, -.95, -32.35, .2, .04, .05)
  for (const s of SIDES) box(pearl, 12.75 + s * .17, -1.12, -32.35, .03, .31, .35)
}

/** A pressure cover over the split. */
export function cover({ box, add }: WheelKit, patch = false) {
  if (patch) {
    box(pearl, SPLIT.x, SPLIT.y, SPLIT.z + .052, .85, .66, .018)
    box(0x219f82, SPLIT.x, SPLIT.y, SPLIT.z + .064, .75, .56, .01)
    box(amber, SPLIT.x + .26, SPLIT.y, SPLIT.z + .08, .036, .7, .025)
    return
  }
  box(orange, SPLIT.x, SPLIT.y, SPLIT.z + .05, .94, .78, .05)
  box(slate, SPLIT.x, SPLIT.y, SPLIT.z + .08, .8, .64, .02)
  for (const s of SIDES) for (const t of SIDES) add(new CylinderGeometry(.03, .03, .04, 10).rotateX(Math.PI / 2).translate(SPLIT.x + s * .41, SPLIT.y + t * .33, SPLIT.z + .09), pearl)
}

/** Loose things over the benches and desks. They lift off when the wheel stops. */
export function belongings(kit: () => WheelKit) {
  const pieces: BufferGeometry[] = []
  const loose = (x: number, y: number, z: number, build: (k: WheelKit) => void) => {
    const k = kit()
    build(k)
    const g = k.geometry().translate(x, y, z), n = g.getAttribute('position').count, pivot = new Float32Array(n * 3), tint = g.getAttribute('tint')
    for (let i = 0; i < n; i++) {
      pivot.set([x, y, z], i * 3)
      tint.setW(i, -3)
    }
    g.setAttribute('pivot', new BufferAttribute(pivot, 3))
    pieces.push(g)
  }
  const mug = (color: number) => ({ add }: WheelKit) => {
    add(new CylinderGeometry(.045, .04, .11, 14), color)
    add(new TorusGeometry(.03, .008, 5, 12).translate(.055, 0, 0), color)
  }
  const book = (color: number) => ({ box }: WheelKit) => {
    box(color, 0, 0, 0, .15, .03, .21)
    box(0xe9e1d0, .004, 0, 0, .145, .022, .2)
  }
  loose(-4.12, -.5, -26.5, mug(0xc36a43))
  loose(3.96, -.5, -26.95, mug(0x157578))
  loose(-4.05, -.51, -34.12, book(0xc36a43))
  loose(4.8, -.7, -26.3, book(0x304777))
  loose(-4.8, -.6, -34.9, ({ add }) => add(new SphereGeometry(1, 12, 8).scale(.09, .2, .21), 0xd4914c))
  loose(4.95, .99, -33.6, ({ box }) => {
    box(0x354858, 0, 0, 0, .2, .02, .28)
    box(0x83949a, 0, .012, 0, .17, .004, .24)
  })
  loose(9.2, -.13, -27.42, book(0x379b90))
  loose(-9.8, -.4, -27.5, ({ add }) => add(new CylinderGeometry(.04, .04, .18, 12), 0xb9b9ac))
  return mergeGeometries(pieces)
}

// ——— Signs ———

const LABELS = {
  name: [1360, 236], isolation: [640, 134], coolant: [640, 134], control: [640, 134], musterA: [640, 134], musterB: [640, 134], evacuate: [640, 144],
  breakers: [400, 220], fire: [420, 96], air: [420, 96], plate: [560, 134], chart: [440, 330], soot: [330, 330], three: [96, 96], five: [96, 96], four: [96, 96],
} as const
type Label = keyof typeof LABELS
const SHEET = { width: 2048, height: 1024 }
/** How a sign behaves: painted, lit by its own battery, a clock, lit by the order to leave, or gone with its owner. */
const SIGN = { paint: 0, lit: 1, clock: 2, order: 3, nia: 4, val: 5 } as const

function lettering() {
  const canvas = document.createElement('canvas'), spots = new Map<Label, readonly [number, number, number, number]>()
  Object.assign(canvas, SHEET)
  let left = 0, top = 0, row = 0
  for (const key of (Object.keys(LABELS) as Label[]).sort((a, b) => LABELS[b][1] - LABELS[a][1])) {
    const [w, h] = LABELS[key]
    if (left + w + 8 > SHEET.width) {
      top += row
      left = row = 0
    }
    if (top + h + 8 > SHEET.height) throw new Error('Faraday sign sheet overflow at ' + key)
    spots.set(key, [left + 4, top + 4, w, h])
    left += w + 8
    row = Math.max(row, h + 8)
  }
  const c = canvas.getContext('2d')!, chalk = '#f4f1e6', night = '#0a1018'
  const text = (value: string, x: number, y: number, size: number, color: string, room: number, align: CanvasTextAlign = 'left', weight = 750) => {
    c.font = `${weight} ${size}px 'Ysabeau Office Variable', sans-serif`
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillStyle = color
    c.fillText(value, x, y, room)
  }
  const random = (i: number) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5453; return v - Math.floor(v) }
  /** Draw inside one label, then scratch and chip it. The soot stays on the metal. */
  function on(key: Label, wear: number, draw: (w: number, h: number) => void) {
    const [x, y, w, h] = spots.get(key)!
    c.save()
    c.beginPath()
    c.rect(x, y, w, h)
    c.clip()
    c.translate(x, y)
    draw(w, h)
    for (let i = 0; i < wear; i++) {
      const s = i + w + h, u = random(s) * w, v = random(s + 57) * h, a = random(s + 13) * .9 - .45, long = (.04 + .16 * random(s + 31)) * w
      c.strokeStyle = `rgb(10 14 20 / ${.45 + .4 * random(s + 5)})`
      c.lineWidth = 1 + 3 * random(s + 71)
      c.beginPath()
      c.moveTo(u, v)
      c.lineTo(u + long * .5, v + long * a * .4)
      c.lineTo(u + long, v + long * a)
      c.stroke()
    }
    c.restore()
  }
  /** A colour band with a symbol, then what the post does and what else it looks after. */
  const post = (key: Label, title: string, sub: string, color: string, symbol: (c: CanvasRenderingContext2D) => void) => on(key, 7, (w, h) => {
    c.fillStyle = night
    c.fillRect(0, 0, w, h)
    c.fillStyle = color
    c.fillRect(0, 0, 112, h)
    c.save()
    c.translate(56, h / 2)
    c.fillStyle = c.strokeStyle = night
    c.lineWidth = 9
    c.lineCap = c.lineJoin = 'round'
    c.beginPath()
    symbol(c)
    c.restore()
    text(title, 134, 50, 66, chalk, w - 150)
    text(sub, 136, 104, 36, color, w - 152)
  })
  post('isolation', 'Isolation', 'Auxiliary power', '#ffb02e', c => {
    for (const [x, y] of [[10, -44], [-24, 6], [-3, 6], [-10, 44], [24, -8], [3, -8]] as const) c.lineTo(x, y)
    c.fill()
  })
  post('coolant', 'Coolant', 'Propellant', '#5fd4f4', c => {
    c.moveTo(0, -42)
    c.bezierCurveTo(8, -18, 30, -4, 30, 14)
    c.bezierCurveTo(30, 48, -30, 48, -30, 14)
    c.bezierCurveTo(-30, -4, -8, -18, 0, -42)
    c.fill()
  })
  post('control', 'Orbital control', 'Command post', '#ffb02e', c => {
    c.ellipse(0, 0, 42, 17, -.5, 0, 7)
    c.stroke()
    c.beginPath()
    c.arc(0, 0, 14, 0, 7)
    c.fill()
  })
  for (const [key, title, sub] of [['musterA', 'Muster A', 'Crew quarters'], ['musterB', 'Muster B', 'Research lab']] as const) post(key, title, sub, '#58e39c', c => {
    // Four arrows meeting on a point
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2)
      c.moveTo(43, 0)
      c.lineTo(16, 0)
      c.moveTo(26, -11)
      c.lineTo(14, 0)
      c.lineTo(26, 11)
    }
    c.stroke()
  })
  on('evacuate', 3, (w, h) => {
    c.fillStyle = '#0c7a48'
    c.fillRect(0, 0, w, h)
    c.fillStyle = chalk
    c.beginPath()
    for (const [x, y] of [[24, 72], [82, 22], [82, 54], [138, 54], [138, 90], [82, 90], [82, 122]] as const) c.lineTo(x, y)
    c.fill()
    text('Evacuate', 164, 50, 68, chalk, w - 184)
    text('Lift · Docks · Asteria', 166, 108, 42, '#c9ffe0', w - 186)
  })
  on('name', 16, w => {
    text('FARADAY', w / 2, 96, 176, chalk, w - 60, 'center', 800)
    text('Jupiter   ·   Orbital station', w / 2, 206, 44, '#ffc98a', w - 240, 'center')
    c.fillStyle = '#ffc98a'
    for (const s of SIDES) c.fillRect(w / 2 + s * (w / 2 - 70) - 60, 202, 120, 6)
  })
  // Chipped paint shows the metal through it.
  c.globalCompositeOperation = 'destination-out'
  on('name', 0, (w, h) => {
    for (let i = 0; i < 44; i++) {
      c.beginPath()
      c.ellipse(random(i) * w, random(i + 80) * h, 3 + 15 * random(i + 9) ** 3, 2 + 9 * random(i + 41) ** 2, random(i + 4) * 3, 0, 7)
      c.fill()
    }
  })
  c.globalCompositeOperation = 'source-over'
  on('breakers', 3, (w, h) => {
    c.fillStyle = '#c9cdc6'
    c.fillRect(0, 0, w, h)
    for (const [i, name] of ['Pump A', 'Fans', 'Pump B'].entries()) {
      text(name, w * (i + .5) / 3, 48, 38, '#1a222b', w / 3 - 12, 'center')
      c.fillStyle = '#1a222b'
      c.fillRect(w * (i + .5) / 3 - 26, 84, 52, 106)
      if (i) c.fillRect(w * i / 3 - 1, 16, 2, h - 32)
    }
  })
  for (const [key, value] of [['fire', 'Live cabinet'], ['air', 'Air loss']] as const) on(key, 4, (w, h) => {
    c.fillStyle = '#e8a01e'
    c.fillRect(0, 0, w, h)
    c.fillStyle = night
    c.beginPath()
    for (const [x, y] of [[50, 14], [90, 82], [10, 82]] as const) c.lineTo(x, y)
    c.fill()
    text('!', 50, 58, 54, '#e8a01e', 40, 'center', 900)
    text(value, 108, h * .53, 56, night, w - 122)
  })
  on('plate', 2, (w, h) => {
    const brass = c.createLinearGradient(0, 0, w, h)
    for (const [i, tint] of ['#8a5c2a', '#e0b06c', '#b07c3c', '#efc988', '#91622e'].entries()) brass.addColorStop(i / 4, tint)
    c.fillStyle = brass
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#51331a'
    c.lineWidth = 4
    c.strokeRect(10, 10, w - 20, h - 20)
    text('Faraday', w / 2, 52, 66, '#38200e', w - 60, 'center')
    text('Laid down in orbit', w / 2, 102, 34, '#38200e', w - 60, 'center')
  })
  // A child's star chart, five handprints along its lower edge
  on('chart', 0, (w, h) => {
    c.fillStyle = '#16305c'
    c.fillRect(0, 0, w, h)
    const stars = [[62, 88], [128, 52], [196, 96], [262, 60], [344, 112], [300, 178], [214, 172]] as const
    c.strokeStyle = '#8fb6e8'
    c.lineWidth = 3
    c.beginPath()
    for (const [x, y] of stars) c.lineTo(x, y)
    c.stroke()
    c.fillStyle = '#ffe9a8'
    for (const [i, [x, y]] of stars.entries()) {
      c.beginPath()
      for (let j = 0; j < 10; j++) {
        const a = j * Math.PI / 5 - Math.PI / 2 + i, r = j % 2 ? 6 : 15
        c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a))
      }
      c.fill()
    }
    for (const [i, tint] of ['#ff8a65', '#ffd35c', '#7fdca0', '#6cc7f2', '#d99af0'].entries()) {
      c.save()
      c.translate(52 + i * 84, 278 + 6 * Math.sin(i * 2))
      c.rotate(.3 * Math.sin(i * 1.7))
      c.fillStyle = c.strokeStyle = tint
      c.lineCap = 'round'
      c.lineWidth = 8
      c.beginPath()
      c.ellipse(0, 6, 15, 17, 0, 0, 7)
      c.fill()
      c.beginPath()
      for (let j = 0; j < 5; j++) {
        const a = -Math.PI / 2 + (j - 2.2) * .42, r = j ? 32 : 24
        c.moveTo(0, 4)
        c.lineTo(r * Math.cos(a), 4 + r * Math.sin(a))
      }
      c.stroke()
      c.restore()
    }
  })
  on('soot', 0, w => {
    for (let i = 0; i < 26; i++) {
      const a = random(i) * 6.28, r = random(i + 20) * 78, x = w / 2 + r * Math.cos(a), y = w / 2 + 20 + r * Math.sin(a) * 1.05, size = 40 + 46 * random(i + 60)
      const shade = c.createRadialGradient(x, y, 0, x, y, size)
      shade.addColorStop(0, 'rgb(3 4 6 / .3)')
      shade.addColorStop(1, 'rgb(3 4 6 / 0)')
      c.fillStyle = shade
      c.fillRect(0, 0, w, w)
    }
  })
  for (const [key, value] of [['three', '3 L'], ['five', '5 L'], ['four', '4 L']] as const) on(key, 1, (w, h) => {
    c.fillStyle = '#5fd4f4'
    c.fillRect(0, 0, w, h)
    text(value, w / 2, h * .54, 56, night, w - 12, 'center', 850)
  })

  const quads: BufferGeometry[] = [], basis = new Matrix4()
  function panel(kind: keyof typeof SIGN, at: Vector3, normal: Vector3, width: number, height: number, [x, y, w, h]: readonly [number, number, number, number]) {
    const across = vec(0, 0, 0).crossVectors(UP, normal).normalize(), g = new PlaneGeometry(width, height), uv = g.getAttribute('uv')
    g.applyMatrix4(basis.makeBasis(across, vec(0, 0, 0).crossVectors(normal, across), normal).setPosition(at))
    for (let i = 0; i < 4; i++) uv.setXY(i, x + uv.getX(i) * w, y + uv.getY(i) * h)
    g.setAttribute('kind', new BufferAttribute(new Float32Array(4).fill(SIGN[kind]), 1))
    quads.push(g)
  }
  function write(label: Label, kind: keyof typeof SIGN, at: Vector3, normal: Vector3, width: number) {
    const [x, y, w, h] = spots.get(label)!
    panel(kind, at, normal.clone().normalize(), width, width * h / w, [x / SHEET.width, 1 - (y + h) / SHEET.height, w / SHEET.width, h / SHEET.height])
  }
  /** The name of the post on the reader's left, the clock on the right. */
  function counted(label: Label, at: Vector3, normal: Vector3, width: number) {
    const across = vec(0, 0, 0).crossVectors(UP, normal), share = .7 * width, height = share * LABELS[label][1] / LABELS[label][0]
    write(label, 'lit', at.clone().addScaledVector(across, (share - width) / 2), normal, share)
    panel('clock', at.clone().addScaledVector(across, share / 2 + .01), normal, width - share - .02, height, [0, 0, 1, 1])
  }
  return { canvas, write, counted, geometry: () => mergeGeometries(quads.splice(0)) }
}

/** Seven segments to a digit, in the usual order from the top clockwise and the middle bar last. */
const SEGMENTS = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111]
/** S, A, F and E */
const SAFE = [109, 119, 113, 121] as const

function print(crisis: Crisis, map: CanvasTexture) {
  return paint({
    uniforms: { ...crisis.uniforms, map: { value: map }, digits: { value: new Vector4() }, colon: { value: true }, urgent: { value: 0 }, away: { value: new Vector4() } },
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute float kind;
      uniform vec4 away;
      varying vec3 at;
      varying vec2 st;
      varying float sign_;
      void main() {
        at = position;
        st = uv;
        sign_ = kind;
        bool gone = kind > 3.5 && (kind < 4.5 ? away.x : away.y) > .5;
        gl_Position = gone ? vec4(2.,2.,2.,1.) : projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: SUPPLY + `
      uniform sampler2D map;
      uniform vec4 digits;
      uniform bool colon;
      uniform float urgent;
      varying vec3 at;
      varying vec2 st;
      varying float sign_;

      float bar(vec2 p, vec2 a, vec2 b, float aa) {
        vec2 u = b-a, v = p-a;
        return 1.-smoothstep(.075-aa,.075+aa,length(v-u*clamp(dot(v,u)/dot(u,u),0.,1.)));
      }
      float digit(vec2 p, int mask, float aa) {
        const vec2 A = vec2(.14,.88), B = vec2(.66,.88), C = vec2(.14,.5), D = vec2(.66,.5), E = vec2(.14,.12), F = vec2(.66,.12);
        const vec2 g = vec2(.1,0.), h = vec2(0.,.1);
        float on = 0.;
        if ((mask&1) != 0) on = max(on,bar(p,A+g,B-g,aa));
        if ((mask&2) != 0) on = max(on,bar(p,B-h,D+h,aa));
        if ((mask&4) != 0) on = max(on,bar(p,D-h,F+h,aa));
        if ((mask&8) != 0) on = max(on,bar(p,E+g,F-g,aa));
        if ((mask&16) != 0) on = max(on,bar(p,C-h,E+h,aa));
        if ((mask&32) != 0) on = max(on,bar(p,A-h,C+h,aa));
        if ((mask&64) != 0) on = max(on,bar(p,C+g,D-g,aa));
        return on;
      }
      void main() {
        float on = abs(at.x) < 5.9 && at.z > -24.5 ? docks(at.z) : wheel(at.xz);
        if (sign_ > 1.5 && sign_ < 2.5) {
          vec2 p = vec2((st.x-.5)*4.2+2.,(st.y-.5)*1.42+.5);
          float aa = fwidth(p.y), lane = floor(p.x-.02), lit = 0.;
          if (lane >= 0. && lane < 4.) lit = digit(vec2(p.x-.02-lane,p.y),int(digits[int(lane)]+.5),aa);
          vec2 dot_ = vec2(p.x-1.92,abs(p.y-.5)-.17);
          if (colon) lit = max(lit,1.-smoothstep(.055-aa,.055+aa,length(dot_)));
          vec3 tint = mix(mix(vec3(1.,.5,.12),vec3(1.,.1,.045),urgent),GO,supply.z);
          gl_FragColor = vec4(vec3(.004,.006,.009)+tint*lit*1.7,1.);
          return;
        }
        vec4 mark = texture2D(map,st);
        if (mark.a < .004) discard;
        float glow = sign_ > 2.5 && sign_ < 3.5 ? .1+1.25*supply.w*(.8+.2*mood.x) : sign_ > .5 && sign_ < 1.5 ? .72+.25*on :
          mix(.2+.2*mood.z*step(at.z,-33.)*step(abs(at.x),5.8),.85,on);
        gl_FragColor = vec4(mark.rgb*glow,mark.a);
      }`,
  })
}

// ——— In the air ———

/** Each is one quad, placed and turned in the vertex shader. */
const AIR = { halo: 0, flame: 1, smoke: 2, jet: 3, draught: 4, spark: 5, flash: 6, mote: 7 } as const
/** What keeps it going: the battery lamps, the fire, the coolant, the air leak, the dead docks, the wheel, or nothing. */
const SOURCE = { battery: 0, fire: 1, coolant: 2, air: 3, docks: 4, wheel: 5, always: 6 } as const

function air() {
  const quads: BufferGeometry[] = []
  function add(kind: keyof typeof AIR, source: keyof typeof SOURCE, at: Vector3, size: number, color: number, axis = vec(0, 0, 0), seed = quads.length * .618 % 1) {
    const g = new PlaneGeometry(1, 1), c = new Color(color), p = g.getAttribute('position')
    const tint = new Float32Array(16), way = new Float32Array(12), span = new Float32Array(12)
    for (let i = 0; i < 4; i++) {
      p.setXYZ(i, at.x, at.y, at.z)
      tint.set([c.r, c.g, c.b, AIR[kind]], i * 4)
      way.set(axis.toArray(), i * 3)
      span.set([size, seed, SOURCE[source]], i * 3)
    }
    g.setAttribute('tint', new BufferAttribute(tint, 4))
    g.setAttribute('axis', new BufferAttribute(way, 3))
    g.setAttribute('span', new BufferAttribute(span, 3))
    g.deleteAttribute('normal')
    quads.push(g)
  }
  function sparks(source: keyof typeof SOURCE, at: Vector3, count: number, reach: number, lean: Vector3) {
    add('flash', source, at, .8, 0xffc27a, vec(0, 0, 0), reach)
    for (let i = 0; i < count; i++) {
      // Evenly over a sphere, then leaned out of the way
      const y = 1 - 2 * (i + .5) / count, a = i * 2.4, r = Math.sqrt(1 - y * y)
      add('spark', source, at, .007, 0xffb45a, vec(r * Math.cos(a), y, r * Math.sin(a)).multiplyScalar(.6).add(lean).multiplyScalar(reach * (.55 + .45 * (i * .618 % 1))), reach)
    }
  }
  return { add, sparks, geometry: () => mergeGeometries(quads.splice(0)) }
}

function docksAir() {
  const { add, sparks, geometry } = air(), { x, z } = CABINET
  for (const s of SIDES) {
    for (let i = 0; i < 3; i++) add('halo', 'battery', vec(s * BATTERY.x, BATTERY.y - .03, BATTERY.from - i * BATTERY.step), .95, red)
    add('halo', 'battery', vec(s * TUBE.x, TUBE.y, TUBE.z), .5, red)
  }
  // Smoke first. Everything brighter is laid over it. The fans draw it up to the duct, past the end of the sign.
  for (let i = 0; i < 8; i++) add('smoke', 'fire', vec(x - .12, .42, z), .84, 0x30333b, vec(-.62, 1.7, -.42), i / 8)
  add('halo', 'fire', FIRE, 1.7, 0xff6a1e)
  for (const [i, [dy, dz, w, h]] of ([[-.42, .04, .62, .95], [-.2, -.1, .5, .8], [-.05, .09, .46, .82], [-.5, -.06, .4, .55]] as const).entries())
    add('flame', 'fire', vec(x - .24, dy, z + dz), w, 0xff7a24, vec(-.16, h, -.07), i * .27 + .1)
  add('jet', 'coolant', vec(RISER.x - .02, RISER.y, RISER.z + .09), .72, 0xb9dcf2, vec(-.3, .3, 1.35))
  add('jet', 'coolant', vec(RISER.x - .02, RISER.y - .07, RISER.z + .09), .4, 0xb9dcf2, vec(-.22, -.42, .8))
  add('jet', 'coolant', vec(1.04, 1.62, -5.2), .3, 0xb9dcf2, vec(-.16, -.05, -.95))
  sparks('docks', LAMP, 18, .95, vec(.3, -.38, 0))
  sparks('fire', vec(x - .26, .24, z), 8, .5, vec(-.1, .3, .25))
  return geometry()
}

function wheelAir() {
  const { add, sparks, geometry } = air()
  add('jet', 'wheel', vec(6.36, 1.2, -32.01), .36, 0xc4d6e0, vec(.92, -.1, .16))
  // Moist air streams towards the split from inside the bunk.
  for (const [i, w] of [vec(-.5, -.18, .92), vec(.3, .22, .95), vec(-.1, .02, 1.25)].entries()) add('draught', 'air', vec(SPLIT.x + (i - 1) * .1, SPLIT.y - (i - 1) * .07, SPLIT.z + .02), .62, 0xcfe2ea, w)
  add('halo', 'always', vec(-9.12, 1.06, -34.2), .42, amber)
  sparks('wheel', PANEL, 18, .8, vec(-.42, -.3, 0))
  for (let i = 0; i < 64; i++) {
    const at = (k: number) => { const v = Math.sin(i * k + k) * 43758.5453; return v - Math.floor(v) }
    add('mote', 'wheel', vec((at(12.9) - .5) * 9.4, -1 + at(78.2) * 3.1, -36 + at(37.7) * 8), .009 + .009 * at(5.3), 0xffdcae)
  }
  return geometry()
}

/** Light and vapour in one draw to a room. Premultiplied, so a flame can glow through its own smoke. */
const haze = (crisis: Crisis) => paint({
  uniforms: { ...crisis.uniforms, time: { value: 0 }, cycle: { value: 0 }, still: { value: false } },
  transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  vertexShader: SUPPLY + `
    uniform float time, cycle;
    uniform bool still;
    attribute vec4 tint;
    attribute vec3 axis, span;
    varying vec4 c;
    varying vec3 p;
    varying float kind;
    float hash(float x) { return fract(sin(x*91.7+3.1)*43758.5453); }
    void main() {
      int k = int(tint.a+.5), source = int(span.z+.5);
      float seed = span.y, size = span.x, level = 1., life = 0.;
      if (source == ${SOURCE.battery}) level = mood.x*(1.-docks(position.z));
      else if (source < ${SOURCE.docks}) level = harm[source-1];
      else if (source == ${SOURCE.docks}) level = 1.-supply.x;
      else if (source == ${SOURCE.wheel}) level = 1.-smoothstep(0.,.5,supply.z);
      vec3 at = position, along = vec3(0.);
      mat4 m = modelViewMatrix;
      vec3 eye = -(m[3].xyz*mat3(m))/dot(m[0].xyz,m[0].xyz);
      kind = tint.a;
      c = vec4(tint.rgb,level);
      p = vec3(uv.x*2.-1.,uv.y,seed);
      bool shown = level > .004;
      if (k == ${AIR.spark} || k == ${AIR.flash}) {
        // A short shower every nine seconds or so. The glow swells once and dies away, never in a series.
        float turn_ = cycle + (source == ${SOURCE.fire} ? .45 : 0.), age = fract(turn_)*9.3, draw = floor(turn_);
        shown = shown && !still && level > .5;
        if (k == ${AIR.flash}) {
          c.a = smoothstep(0.,.16,age)*exp(-3.2*age);
          shown = shown && age < 1.6;
        } else {
          float r = hash(dot(axis,vec3(3.1,7.7,5.3))+draw), start = .3*r*r, t = age-start, last = .5+.8*fract(r*7.3);
          shown = shown && t > 0. && t < last && r > .3;
          // Air slows them. The wheel bends their fall while it still turns.
          float gone = exp(-3.*t);
          vec3 way = axis+.35*length(axis)*(vec3(r,fract(r*13.1),fract(r*31.7))-.5);
          at += way*(1.-gone);
          if (position.z < -24.5) at.y -= .18*t*t*(1.-harm.w);
          along = way*(gone*.09+.008);
          life = t/last;
        }
      } else if (k == ${AIR.smoke}) {
        life = still ? seed : fract(seed+time*.085);
        at += axis*life+vec3(.05,0.,.05)*sin(vec3(1.,0.,1.7)*(time*.4+seed*9.));
        size *= .42+.8*life;
      } else if (k == ${AIR.mote}) {
        if (!still) at += vec3(.2,.26,.22)*sin(time*vec3(.05,.037,.043)+position.zxy*2.3);
      } else along = axis;
      p.z = seed+life;
      if (k == ${AIR.smoke} || k == ${AIR.spark}) c.a *= k == ${AIR.smoke} ? sin(3.1416*life) : 1.-life;
      if (k == ${AIR.smoke}) p.z = seed;
      vec4 v;
      float metre = length(m[0].xyz);
      if (dot(along,along) > 0.) {
        vec3 side = cross(along,eye-at);
        at += along*uv.y+side/max(length(side),1e-4)*(uv.x-.5)*size;
        v = m*vec4(at,1.);
      } else {
        v = m*vec4(at,1.);
        float far = -v.z/metre;
        if (k == ${AIR.mote}) c.a *= smoothstep(.5,1.4,far)*(1.-smoothstep(6.,11.,far));
        v.xy += (uv-.5)*size*metre;
      }
      gl_Position = shown ? projectionMatrix*v : vec4(2.,2.,2.,1.);
    }`,
  fragmentShader: SUPPLY + `
    uniform float time;
    uniform bool still;
    varying vec4 c;
    varying vec3 p;
    varying float kind;
    float hash(vec2 q) { return fract(sin(dot(q,vec2(43.7,67.3)))*934.83); }
    float grain(vec2 q) {
      vec2 i = floor(q), f = fract(q);
      f *= f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
    }
    float curl(vec2 q) { return .65*grain(q)+.35*grain(q*2.13+7.1); }
    void main() {
      int k = int(kind+.5);
      float t = still ? 0. : time, x = p.x, y = p.y, seed = p.z*17.;
      if (k == ${AIR.flame}) {
        // Without weight a flame barely rises: a round blue foot, and a lazy yellow body pulled along by the fans.
        float n = curl(vec2(x*1.7+seed,y*2.6-t*.95)), lean = (n-.5)*1.5*y;
        float wide = .06+1.5*sqrt(max(0.,y))*(1.-y), body = 1.-abs(x+lean)/min(wide,1.-abs(lean));
        if (body <= 0.) discard;
        float torn = curl(vec2(x*3.1-seed,y*4.3-t*1.7)), heat = smoothstep(.02,.7,body-.55*y*torn)*(1.-smoothstep(.5,1.,y+.6*(torn-.4)))*smoothstep(0.,.14,y);
        vec3 glow = mix(vec3(1.5,.2,.02),vec3(2.1,1.15,.34),smoothstep(.25,.95,heat*(1.2-.6*y)));
        glow = mix(glow,vec3(.1,.32,1.25),(1.-smoothstep(.03,.3,y))*.9);
        gl_FragColor = vec4(glow*heat*c.a*.72,.3*heat*c.a);
        return;
      }
      if (k == ${AIR.jet} || k == ${AIR.draught}) {
        bool drawn = k == ${AIR.draught};
        float half_ = drawn ? .07+.8*y*y+.1*y : .09+.8*y, d = abs(x)/half_;
        if (d >= 1.) discard;
        float n = curl(vec2(x*(drawn ? 4. : 5.)+seed,drawn ? y*4.2+t*1.9 : y*6.-t*2.8));
        float fog = (1.-smoothstep(.1,1.,d))*smoothstep(0.,.05,y)*pow(1.-y,1.2)*(.3+1.5*n*n);
        float a = min(.62,fog*(drawn ? .62 : .85))*c.a;
        // Lit by whatever is on in the room
        float on = max(supply.z,.45*max(supply.x,supply.y));
        gl_FragColor = vec4(c.rgb*mix(vec3(.48,.36,.45),vec3(.75),on)*a,a);
        return;
      }
      vec2 q = vec2(x,y*2.-1.);
      float r = dot(q,q);
      if (k == ${AIR.spark}) {
        float shape = (1.-abs(x))*smoothstep(0.,.25,y)*(1.-smoothstep(.8,1.,y));
        gl_FragColor = vec4(mix(vec3(2.2,.3,.03),vec3(5.,3.3,1.7),c.a*c.a)*shape*min(1.,c.a*2.),0.);
        return;
      }
      if (r > 1.) discard;
      if (k == ${AIR.smoke}) {
        float n = curl(q*1.35+vec2(seed,seed*.7-t*.16));
        float a = .85*c.a*(1.-r)*smoothstep(.15,.65,n+.25*(1.-r));
        // The fire shows through it from below, the battery lamps from above.
        gl_FragColor = vec4((c.rgb+vec3(.16,.05,.013)*(1.-p.y*.7)+RED*.035*mood.x)*a,a);
        return;
      }
      float glow = (exp(-5.5*r)-.004)*(1.-r);
      if (k == ${AIR.mote}) glow *= .2+.55*mood.z;
      gl_FragColor = vec4(c.rgb*c.a*glow*(k == ${AIR.halo} ? .42 : .7),0.);
    }`,
})

// ——— Together ———

/** Signs, clocks, fire and vapour in station coordinates, built when a pilot first links with Faraday. */
export function* faraday(renderer: WebGLRenderer, crisis: Crisis) {
  const text = lettering(), { write, counted } = text
  yield
  const map = new CanvasTexture(text.canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  renderer.initTexture(map)
  yield
  counted('isolation', vec(4.955, 2.03, -14.2), PORT, 1.54)
  counted('coolant', vec(-4.955, 2.03, -14.2), STARBOARD, 1.54)
  write('name', 'paint', vec(-2.75, 1.5, -20.265), AFT, 1.62)
  write('evacuate', 'order', vec(-2.3, 1.5, -7.77), FORE, 1.2)
  write('breakers', 'paint', vec(CABINET.x + .035, CABINET.y - .1, CABINET.z), PORT, .44)
  write('soot', 'paint', vec(5.02, .85, -13.29), AFT, 1.05)
  write('fire', 'lit', vec(CABINET.x - .295, CABINET.y + .86, CABINET.z), PORT, .5)
  for (const [label, z, r] of [['three', -13.62, .075], ['five', -13.9, .095], ['four', -14.76, .085]] as const) write(label, 'lit', vec(-5.115 + r, -.47, z), STARBOARD, .1)
  const paper = print(crisis, map), docksSigns = new Mesh(text.geometry(), paper)
  counted('control', vec(4.615, 1.78, -34), PORT, 1.74)
  counted('musterA', vec(-11.195, 2.05, -30.5), STARBOARD, 2.24)
  counted('musterB', vec(11.195, 2.05, -30.5), PORT, 2.24)
  write('name', 'paint', vec(0, 2.235, -36.095), AFT, 1.56)
  write('evacuate', 'order', vec(-2.25, 1.62, -24.74), FORE, 1.2)
  write('air', 'lit', vec(-8.93, 1.5, -33.42), AFT, .5)
  write('plate', 'nia', vec(3.1, -.71, -36.1), vec(0, .35, .94), .42)
  write('chart', 'val', vec(-9.62, 1.2, -34.328), AFT, .42)
  const wheelSigns = new Mesh(text.geometry(), paper)
  yield
  const vapour = haze(crisis), docksHaze = new Mesh(docksAir(), vapour)
  yield
  const wheelHaze = new Mesh(wheelAir(), vapour)
  const root = new Group()
  for (const mesh of [docksHaze, wheelHaze]) {
    mesh.frustumCulled = false // its corners only spread in the shader
    mesh.renderOrder = 8
  }
  root.add(docksSigns, wheelSigns, docksHaze, wheelHaze)
  let shown = -1

  return { root, materials: [paper, vapour], update(v: Interior, time: number) {
    root.visible = crisis.active
    if (!root.visible) return
    const { station: s, position: { z }, ship: { missions: { light } } } = v, docks = !s.habitat && (z > -20.5 || s.gate > 0)
    docksSigns.visible = docks
    wheelSigns.visible = s.habitat
    docksHaze.visible = docks && !crisis.settled
    wheelHaze.visible = s.habitat && !crisis.settled
    const u = paper.uniforms, seconds = light.safe ? -2 : Math.min(5999, Math.max(0, Math.ceil(light.remaining)))
    if (seconds !== shown) {
      shown = seconds
      const m = Math.floor(seconds / 60), rest = seconds % 60, seg = (n: number) => SEGMENTS[n % 10]!
      if (light.safe) u.digits!.value.set(...SAFE)
      else u.digits!.value.set(m < 10 ? 0 : seg(Math.floor(m / 10)), seg(m), seg(Math.floor(rest / 10)), seg(rest))
      u.colon!.value = !light.safe
      u.urgent!.value = +(seconds < 90)
    }
    u.away!.value.set(+light.departed('watch'), +light.departed('stores'), 0, 0)
    vapour.uniforms.time!.value = time
    vapour.uniforms.cycle!.value = light.sparkCycle
    vapour.uniforms.still!.value = lessMotion.matches
  } }
}
export type Faraday = ReturnType<typeof faraday> extends Generator<void, infer T> ? T : never
