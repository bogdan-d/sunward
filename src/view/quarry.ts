import { BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, Points, Vector3, type ShaderMaterial } from 'three'
import { MakeTime } from 'astronomy-engine'
import { body } from '../data/bodies.ts'
import { RADIUS } from '../sim/climb.ts'
import { truePosition, type World } from '../sim/world.ts'
import { additive, paint } from './paint.ts'
import type { Stage } from './stage.ts'

const { smoothstep } = MathUtils
const STREAMS = 5, RUBBLE = 3600

/** Freight from Mercury's launchers, falling inwards along long curves to where the collectors are put together. */
function streams() {
  const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 2, 48, 1)
  g.setAttribute('position', quad.getAttribute('position'))
  g.setAttribute('uv', quad.getAttribute('uv'))
  g.setIndex(quad.getIndex())
  g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: STREAMS }, (_, i) => i / STREAMS), 1))
  g.instanceCount = STREAMS
  const mesh = new Mesh(g, paint({
    ...additive,
    uniforms: { from: { value: new Vector3() }, near: { value: 1 }, wide: { value: 0 }, power: { value: 0 }, time: { value: 0 } },
    vertexShader: `
      attribute float seed;
      uniform vec3 from;
      uniform float near, wide;
      varying float along, across, own;
      // The Sun is the origin. Freight falls towards it and runs ahead of Mercury as it does.
      vec3 place(float t) {
        vec3 out_ = normalize(from), ahead = normalize(cross(vec3(0., 1., 0.), out_)), north = cross(out_, ahead);
        float lead = (.35 + .55 * seed) * t * t, tilt = (fract(seed * 2.7) - .5) * .8 * t * t;
        vec3 d = normalize(out_ * cos(lead) + ahead * sin(lead) + north * tilt);
        return d * mix(length(from), near, t * (2. - t));
      }
      void main() {
        along = uv.x;
        across = position.y;
        own = seed;
        vec4 p = modelViewMatrix * vec4(place(along), 1.), q = modelViewMatrix * vec4(place(along + .02), 1.);
        vec3 side = normalize(cross(q.xyz - p.xyz, p.xyz));
        p.xyz += side * across * max(wide, -p.z * .0016);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform float power, time;
      varying float along, across, own;
      void main() {
        float beads = pow(.5 + .5 * sin(along * 90. - time * 3. + own * 40.), 3.), px = fwidth(along * 90.);
        beads = mix(beads, .25, smoothstep(1.5, 4., px));
        float fade = smoothstep(0., .04, along) * smoothstep(1., .9, along);
        gl_FragColor = vec4(mix(vec3(1.5, .62, .2), vec3(1.1, 1., .8), along) * power * fade * (.10 + beads) * exp(-3. * across * across), 1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  return mesh as Mesh<InstancedBufferGeometry, ShaderMaterial>
}

/** What a lance leaves of Mercury, spread along its orbit and picked over year by year. */
function rubble() {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(RUBBLE * 3), 3))
  g.setAttribute('own', new BufferAttribute(Float32Array.from({ length: RUBBLE * 2 }, (_, i) => (i * 0.6180339887 + (i % 2) * 0.37) % 1), 2))
  const points = new Points(g, paint({
    ...additive, uniforms: { left: { value: 1 }, heat: { value: 0 }, light: { value: 1 }, dots: { value: 1 } },
    vertexShader: `
      attribute vec2 own;
      uniform float left, dots;
      varying float shade;
      void main() {
        shade = .12 + own.x * own.x * (.5 + .5 * sin(37. * own.y + position.x * .21 + position.z * .17));
        vec4 p = modelViewMatrix * vec4(position, 1.);
        gl_Position = own.y < left ? projectionMatrix * p : vec4(0., 0., -2., 1.);
        gl_PointSize = (1.3 + 2.2 * own.x * own.x * own.x) * dots;
      }`,
    fragmentShader: `
      uniform float heat, light;
      varying float shade;
      void main() {
        float r = length(gl_PointCoord - .5) * 2.;
        gl_FragColor = vec4(mix(vec3(.52, .47, .42) * light, vec3(2., .55, .12), heat) * shade * (1. - smoothstep(.4, 1., r)), 1.);
      }`,
  }))
  points.frustumCulled = false
  points.renderOrder = 1
  return points as Points<BufferGeometry, ShaderMaterial>
}

const v = new Vector3(), side = new Vector3()

/** Mercury on its way to becoming a swarm. In scene units around the Sun. */
export class Quarry {
  readonly group = new Group()
  private readonly streams = streams()
  private readonly rubble = rubble()
  private time = 0
  /** what the rubble was laid out for: when it broke, and how far the slider stood towards Real */
  private laid = ''

  constructor() { this.group.add(this.streams, this.rubble) }

  /** `share` is how much of the swarm is finished, and `dots` how many pixels go into one of the page's. */
  update(stage: Stage, world: World, share: number, dots: number, dt: number) {
    const { ut, climb } = world, sun = stage.get('sun'), mercury = stage.get('mercury'), cracked = climb!.choices.cracked
    this.group.position.copy(sun.rel)
    this.time += dt
    const broken = cracked !== undefined && ut >= cracked
    // Building starts long before the first percent and ends with the swarm.
    const work = climb!.bands(ut)[0]!.half ? smoothstep(Math.log10(Math.max(share, 1e-12)), -9, -2) * (share < 1 ? 1 : 0) : 0
    this.streams.visible = work > 0 && !broken && world.get('mercury').exists && !stage.rig.ship
    if (this.streams.visible) {
      const u = this.streams.material.uniforms
      u.from!.value.subVectors(mercury.at, sun.at)
      u.near!.value = stage.scale.distance(body('sun'), RADIUS)
      u.wide!.value = mercury.size * 0.022
      u.power!.value = 0.25 + 0.75 * work
      u.time!.value = this.time
    }
    this.rubble.visible = broken
    if (!broken) return
    const layout = cracked + '|' + stage.scale.realism
    if (layout !== this.laid) this.lay(stage, cracked, layout)
    const u = this.rubble.material.uniforms, age = (ut - cracked) / 365.25
    // Hot at first. The fragments cool within years and are used up as the swarm grows.
    u.left!.value = 1 - share
    u.heat!.value = Math.exp(-age / 1.5)
    u.light!.value = 1
    u.dots!.value = dots
  }

  /** The pieces keep to Mercury's orbit, a little to either side of it. */
  private lay(stage: Stage, cracked: number, layout: string) {
    this.laid = layout
    const places = Array.from({ length: 240 }, (_, i) => truePosition('mercury', MakeTime(cracked + i / 240 * 87.969), new Vector3()))
    const position = this.rubble.geometry.getAttribute('position') as BufferAttribute, own = this.rubble.geometry.getAttribute('own')
    for (let i = 0; i < RUBBLE; i++) {
      const at = i / RUBBLE * 240, k = Math.floor(at), a = own.getX(i) - 0.5, b = own.getY(i) - 0.5
      v.lerpVectors(places[k]!, places[(k + 1) % 240]!, at - k)
      side.set((a * 7.1) % 1, (b * 5.3) % 1 * 0.5, (a * b * 91) % 1).multiplyScalar(0.035 * v.length())
      stage.scale.apply(body('sun'), v.add(side))
      position.setXYZ(i, v.x, v.y, v.z)
    }
    position.needsUpdate = true
  }
}
