import { BoxGeometry, CatmullRomCurve3, Color, Group, InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, Mesh, PlaneGeometry, Quaternion, TorusGeometry, Vector3 } from 'three'
import type { Race } from '../sim/race.ts'
import { groundRadius } from '../sim/elevation.ts'
import { QUEST } from './headset.ts'
import { cruiser } from './hull.ts'
import { flares, UNIT } from './nightforge.ts'
import { additive, paint } from './paint.ts'
import type { Stage } from './stage.ts'

const { smoothstep } = MathUtils
/** Gates, and lights between them, that are drawn at a time. */
const GATES = 6, DOTS = 9
/** Poles on either side of the way from one gate to the next, and the stretches that are lit ahead. */
const POLES = QUEST ? 6 : 9, STRETCHES = 4
const ahead = new Color(0.25, 1.25, 1.6), later = new Color(0.1, 0.34, 0.6), passed = new Color(0.5, 1.9, 0.8), missed = new Color(2.2, 0.35, 0.2), last = new Color(2, 1.35, 0.35), trace = new Color(0.16, 0.6, 0.8), violet = new Color(1.1, 0.7, 2)
const at = new Vector3(), way = new Vector3(), side = new Vector3(), up = new Vector3(), size = new Vector3(), matrix = new Matrix4(), turn = new Quaternion(), color = new Color()

/** A hoop of light, with arrows that run inwards in the one to fly through next. */
function hoops() {
  const geometry = new TorusGeometry(1, 0.03, QUEST ? 6 : 10, QUEST ? 56 : 96), tint = new InstancedBufferAttribute(new Float32Array(GATES * 3), 3)
  geometry.setAttribute('tint', tint)
  const mesh = new InstancedMesh(geometry, paint({
    ...additive,
    vertexShader: `
      attribute vec3 tint;
      varying vec3 light, n, view;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        // Never thinner than a line, however far it is.
        vec3 tube = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        p.xyz += tube * max(0., -p.z * .0012 - .03 * length(mat3(modelViewMatrix) * instanceMatrix[0].xyz));
        light = tint;
        n = tube;
        view = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 light, n, view;
      void main() {
        float face = max(0., dot(normalize(n), normalize(view)));
        gl_FragColor = vec4(light * (.35 + 1.1 * face), 1.);
      }`,
  }), GATES)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  return { mesh, tint }
}

function veil() {
  const mesh = new Mesh(new PlaneGeometry(2, 2), paint({
    ...additive, side: 2, uniforms: { time: { value: 0 }, tint: { value: new Color() } },
    vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform float time;
      uniform vec3 tint;
      varying vec2 p;
      void main() {
        float r = length(p);
        if (r > 1.) discard;
        // Eight arrowheads that close in on the middle.
        float a = atan(p.y, p.x) / 6.2831853 * 8., k = abs(fract(a) - .5), run = fract(time * .55 + r * 1.6 + k * .5);
        float arrow = smoothstep(.1, .0, abs(run - .5)) * smoothstep(.2, .12, k) * smoothstep(.34, .6, r);
        float rim = pow(r, 9.) * .5;
        gl_FragColor = vec4(tint * (arrow * .42 + rim), 1.);
      }`,
  }))
  mesh.renderOrder = 5
  return mesh
}

/** Asteria made of light, where the best run was at this moment. */
function spectre() {
  const mesh = new Mesh(cruiser().geometry, paint({
    ...additive, uniforms: { time: { value: 0 }, show: { value: 1 } },
    vertexShader: `
      varying vec3 n, view, at;
      void main() {
        at = position;
        n = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        view = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float time, show;
      varying vec3 n, view, at;
      void main() {
        float rim = max(0., 1. - abs(dot(normalize(n), normalize(view))));
        float scan = .7 + .3 * sin(at.z * 26. - time * 7.);
        gl_FragColor = vec4(vec3(.55, .42, 1.15) * (pow(rim, 2.2) * 1.1 + .035) * scan * show, 1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  return mesh
}

/** Lit poles on the ground, in two rows, that fly past at the speed of the ship. */
function poles() {
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), paint({
    ...additive,
    vertexShader: `
      varying float high;
      varying vec3 tint;
      void main() {
        high = position.y;
        tint = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying float high;
      varying vec3 tint;
      void main() { gl_FragColor = vec4(tint * (.12 + 1.5 * pow(max(high, 0.), 5.)), 1.); }`,
  }), 2 * POLES * STRETCHES)
  mesh.setColorAt(0, color)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  return mesh
}

/** The gates of a race, lights that lead to them and the ghost of the best run. */
export class RaceView {
  readonly group = new Group()
  private readonly hoops = hoops()
  private readonly veil = veil()
  private readonly ghost = spectre()
  private readonly glows = flares(GATES * DOTS + 4)
  private readonly poles = poles()
  private curve?: { race: Race; line: CatmullRomCurve3; feet: Vector3[] }
  private time = 0

  constructor() { this.group.add(this.hoops.mesh, this.poles, this.veil, this.ghost, this.glows.mesh) }
  hide() { this.group.visible = false }

  update(stage: Stage, race: Race, dt: number) {
    const { rig } = stage, ship = rig.ship!, { gates, next, radius } = race
    const place = (local: Vector3, out: Vector3) => race.place(ship, local, out).multiplyScalar(UNIT).sub(rig.target)
    if (ship.paused) dt = 0
    this.time += dt
    this.group.visible = true
    if (this.curve?.race !== race) {
      const line = new CatmullRomCurve3(gates.map((gate) => gate.at), false, 'centripetal'), feet: Vector3[] = []
      if (race.track.id !== 'ice') {
        const { body } = ship.world.get(race.track.world), count = (gates.length - 1) * POLES
        for (let i = 0; i < count; i++) {
          line.getPoint(i / count, at)
          line.getPoint((i + 0.5) / count, way).sub(at)
          side.crossVectors(way, up.copy(at).normalize()).setLength(1.35 * race.track.radius)
          for (const sign of [-1, 1]) {
            const foot = at.clone().addScaledVector(side, sign)
            feet.push(foot.setLength(groundRadius(body, up.copy(foot).normalize(), race.heights)))
          }
        }
      }
      this.curve = { race, line, feet }
    }

    // --- gates ---
    const first = Math.max(0, next - 1)
    let count = 0
    for (let i = first; i < Math.min(gates.length, first + GATES); i++) {
      const gate = gates[i]!, fresh = i < next ? 1 - smoothstep(race.since, 0, 1.2) : 1
      if (fresh <= 0) continue
      place(gate.at, at)
      race.turn(ship, gate.way, way)
      turn.setFromUnitVectors(side.set(0, 0, 1), way)
      const swell = i < next ? 1 + 0.35 * (1 - fresh) : i === next ? 1 + 0.02 * Math.sin(this.time * 5) : 1
      this.hoops.mesh.setMatrixAt(count, matrix.compose(at, turn, size.setScalar(radius * UNIT * swell)))
      color.copy(i < next ? race.missed.has(i) ? missed : passed : i === gates.length - 1 ? last : i === next ? ahead : later).multiplyScalar(i < next ? fresh : i === next ? 1.25 : 1 / (1 + 0.35 * (i - next)))
      this.hoops.tint.setXYZ(count++, color.r, color.g, color.b)
      if (i === next) {
        this.veil.position.copy(at)
        this.veil.quaternion.copy(turn)
        this.veil.scale.setScalar(radius * UNIT)
        this.veil.material.uniforms.time!.value = this.time
        this.veil.material.uniforms.tint!.value.copy(i === gates.length - 1 ? last : ahead)
      }
    }
    this.veil.visible = next < gates.length
    const { mesh, tint } = this.hoops
    mesh.visible = count > 0
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = tint.needsUpdate = true

    // --- poles on the ground ---
    const { feet } = this.curve, tall = race.track.over * 0.55
    let lit = 0
    for (let i = Math.max(0, next - 1) * 2 * POLES; i < Math.min(feet.length, (next - 1 + STRETCHES) * 2 * POLES); i++) {
      const foot = feet[i]!
      race.turn(ship, side.copy(foot).normalize(), up)
      place(foot, at)
      turn.setFromUnitVectors(side.set(0, 1, 0), up)
      const wide = Math.max(tall * 0.05 * UNIT, at.distanceTo(rig.eye) * 0.0016)
      this.poles.setMatrixAt(lit, matrix.compose(at, turn, size.set(wide, tall * UNIT, wide)))
      this.poles.setColorAt(lit++, i % 2 ? ahead : last)
    }
    this.poles.visible = lit > 0 && !race.over
    this.poles.count = lit
    this.poles.instanceMatrix.needsUpdate = this.poles.instanceColor!.needsUpdate = true

    // --- lights along the way ---
    this.glows.begin()
    const { line } = this.curve, steps = gates.length - 1
    if (!race.over) for (let i = Math.max(0, next - 1); i < Math.min(steps, next + 2); i++) for (let k = 1; k < DOTS; k++) {
      place(line.getPoint((i + k / DOTS) / steps, at), at)
      const far = at.distanceTo(rig.eye), run = 0.5 + 0.5 * Math.sin(this.time * 6 - (i * DOTS + k) * 0.9)
      this.glows.draw(at, Math.max(radius * 0.035 * UNIT, far * 0.0035), trace, (i < next ? 1 : 0.55) * (0.35 + 0.9 * run) * smoothstep(far / UNIT, radius * 0.3, radius * 1.2))
    }

    // --- the ghost ---
    const shown = !race.over && race.time > 0 && race.ghost(at, way)
    this.ghost.visible = shown
    if (shown) {
      if (race.track.id === 'ice') up.set(0, 1, 0)
      else up.copy(at).normalize()
      race.turn(ship, up, up)
      race.turn(ship, way, way)
      place(at, at)
      if (way.lengthSq()) this.ghost.quaternion.setFromRotationMatrix(matrix.lookAt(side.setScalar(0), way, up))
      const far = at.distanceTo(rig.eye)
      this.ghost.position.copy(at)
      this.ghost.scale.setScalar((ship.external ? Math.max(0.0175, rig.hullScale * rig.localKm) : 0.0175) * UNIT)
      this.ghost.material.uniforms.time!.value = this.time
      // Do not sit inside it.
      this.ghost.material.uniforms.show!.value = smoothstep(far / this.ghost.scale.x, 1.6, 3)
      this.glows.draw(at, Math.max(this.ghost.scale.x * 0.5, far * 0.004), violet, 0.7 * smoothstep(far / this.ghost.scale.x, 3, 14))
    }
    this.glows.end()
  }
}
