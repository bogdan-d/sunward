import { BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, LineSegments, Matrix4, PlaneGeometry, type ShaderMaterial, Vector3 } from 'three'
import { type Dive, FINDS } from '../sim/dive.ts'
import { PELE } from '../sim/weather.ts'
import { QUEST } from './headset.ts'
import { flares, UNIT } from './nightforge.ts'
import { additive, paint } from './paint.ts'
import type { Stage } from './stage.ts'

/** What flies past the ship, and how fast that looks: ice, ash, acid, snow of ammonia and sparks. */
const MATTER: Record<Dive['id'], [color: number, strength: number]> = { enceladus: [0xbfe0ff, 0.5], io: [0xffb070, 0.45], venus: [0xffe2a0, 0.35], jupiter: [0xfff1dd, 0.4], sun: [0xffa040, 0.8] }
const GRAINS = QUEST ? 130 : 260
const shallow = new Color(0.06, 0.6, 1.5), middle = new Color(1.5, 0.75, 0.04), deep = new Color(1.7, 0.1, 0.95), caught = new Color(0.8, 1.9, 1.1), fire = new Color(2.2, 0.5, 0.08)
const at = new Vector3(), tone = new Color(), local = new Vector3(), matrix = new Matrix4()

/** Grains around the ship, drawn as long as the way they fly in a moment. They repeat in a box that moves with the ship. */
function grains() {
  const seed = new Float32Array(6 * GRAINS), end = new Float32Array(2 * GRAINS)
  for (let i = 0; i < GRAINS; i++) {
    for (let k = 0; k < 3; k++) seed[6 * i + k] = seed[6 * i + 3 + k] = Math.random()
    end[2 * i + 1] = 1
  }
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(seed, 3)).setAttribute('aEnd', new BufferAttribute(end, 1))
  const mesh = new LineSegments<BufferGeometry, ShaderMaterial>(geometry, paint({
    ...additive, uniforms: { uShift: { value: new Vector3() }, uRun: { value: new Vector3() }, uTint: { value: new Color() } },
    vertexShader: `
      attribute float aEnd;
      uniform vec3 uShift, uRun, uTint;
      varying vec3 light;
      void main() {
        vec3 p = fract(position - uShift) - .5;
        light = uTint * (1. - smoothstep(.22, .5, length(p))) * smoothstep(.01, .05, length(p)) * (1. - .8 * aEnd);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p + uRun * aEnd, 1.);
      }`,
    fragmentShader: 'varying vec3 light; void main() { gl_FragColor = vec4(light, 1.); }',
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  return mesh
}

/** Drops of light in a dark shell, so that they stand out against the night and against bright clouds alike. */
function drops() {
  const geometry = new PlaneGeometry(2, 2), tint = new InstancedBufferAttribute(new Float32Array(4 * FINDS), 4)
  geometry.setAttribute('aTint', tint)
  const mesh = new InstancedMesh(geometry, paint({
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec4 aTint;
      varying vec2 p;
      varying vec4 tint;
      void main() {
        p = position.xy;
        tint = aTint;
        vec4 at = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
        at.xy += p * instanceMatrix[0].x;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec4 tint;
      void main() {
        float r = length(p);
        if (r > 1.) discard;
        float core = 1. - smoothstep(.16, .36, r), ring = smoothstep(.05, .0, abs(r - .56)), shell = smoothstep(1., .45, r);
        vec3 light = tint.rgb * (1.1 * core + .9 * ring + .28 * shell * shell) + vec3(.5 * pow(max(1. - 3.4 * r, 0.), 2.));
        gl_FragColor = vec4(light, tint.a * max(.62 * shell, max(core, ring)));
      }`,
  }), FINDS)
  mesh.frustumCulled = false
  mesh.renderOrder = 7
  return { mesh, tint }
}

/** What there is to catch on a dive, what flies past, and a flash where something was caught. */
export class DiveView {
  readonly group = new Group()
  private readonly drops = drops()
  private readonly glows = flares(3)
  private readonly grains = grains()
  private readonly flash = { at: new Vector3(), since: Infinity, strength: 0 }
  private caught = 0
  private time = 0
  private of?: Dive

  constructor() { this.group.add(this.drops.mesh, this.glows.mesh, this.grains) }
  hide() { this.group.visible = false }

  update(stage: Stage, dive: Dive, dt: number) {
    const { rig } = stage, ship = rig.ship!, { site, finds, depth } = dive, { drops, glows, flash, grains } = this, { uniforms } = grains.material
    const place = (spot: Vector3) => dive.place(ship, spot, at).multiplyScalar(UNIT).sub(rig.target)
    if (ship.paused) dt = 0
    this.time += dt
    this.group.visible = true
    if (this.of !== dive) { this.of = dive; this.caught = 0; flash.since = Infinity }
    if (dive.caught > this.caught) {
      this.caught = dive.caught
      flash.at.copy(ship.position).sub(ship.world.get(dive.world).position)
      flash.since = 0
      flash.strength = 0.6 + 0.2 * dive.chain
    }
    flash.since += dt
    const size = dive.radius * UNIT
    drops.mesh.visible = finds.length > 0
    finds.forEach((find, i) => {
      place(find.at)
      // They come up softly in the distance instead of popping up.
      const far = at.distanceTo(local.copy(ship.position).multiplyScalar(UNIT).sub(rig.target)) / (size * 9), near = 1 - Math.min(1, far / 9) ** 3
      tone.copy(shallow).lerp(middle, Math.min(1, 2 * find.depth)).lerp(deep, Math.max(0, 2 * find.depth - 1))
      drops.mesh.setMatrixAt(i, matrix.makeScale(size * (0.85 + 0.5 * find.depth) * (1 + 0.1 * Math.sin(5 * this.time + 2 * i)), 1, 1).setPosition(at))
      drops.tint.setXYZW(i, tone.r, tone.g, tone.b, near)
    })
    drops.mesh.instanceMatrix.needsUpdate = drops.tint.needsUpdate = true
    glows.begin()
    if (flash.since < 0.7) glows.draw(at.copy(flash.at).add(ship.world.get(dive.world).position).multiplyScalar(UNIT).sub(rig.target), size * (1 + 5 * flash.since), caught, flash.strength * (1 - flash.since / 0.7) ** 2)
    if (site.id === 'io') {
      // The lake of lava under the volcano
      const host = ship.world.get('io')
      place(local.copy(PELE).multiplyScalar(host.body.radius + 1))
      glows.draw(at, 42 * UNIT, fire, 0.75 + 0.1 * Math.sin(3.1 * this.time) + 0.07 * Math.sin(7.7 * this.time))
    }
    glows.end()

    // A box as wide as two seconds of flight. Grains fly by at the speed of the ship, and drift a little on their own.
    const box = 1.1 * site.pace, [color, strength] = MATTER[site.id], lively = dive.over ? 0 : Math.min(1, 0.15 + 1.1 * depth) * strength
    grains.visible = lively > 0 && dive.time > -1
    if (!grains.visible) return
    grains.position.copy(ship.position).multiplyScalar(UNIT).sub(rig.target)
    grains.scale.setScalar(box * UNIT)
    ;(uniforms.uTint!.value as Color).setHex(color).multiplyScalar(lively)
    const shift = uniforms.uShift!.value as Vector3, { velocity } = ship.arcade
    shift.addScaledVector(velocity, dt / box).addScaledVector(local.set(0.3, 1, 0.2), 0.02 * dt)
    for (const k of ['x', 'y', 'z'] as const) shift[k] -= Math.floor(shift[k])
    ;(uniforms.uRun!.value as Vector3).copy(velocity).multiplyScalar(-0.03 / box).addScalar(0.0015)
  }
}
