import { BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, Quaternion, Vector3, type ShaderMaterial } from 'three'
import { body } from '../data/bodies.ts'
import { RING, STATIONS } from '../sim/orbital-ring.ts'
import type { World } from '../sim/world.ts'
import { lightsAt } from './lighting.ts'
import { additive, paint } from './paint.ts'
import type { Stage } from './stage.ts'

const EARTH = body('earth').radius, TURN = 2 * Math.PI
const MIDDLE = 1 + RING.altitude / EARTH
/** The narrowest a line is drawn, as a share of its distance: about a pixel, or it would break up. */
const HAIR = 0.0011
const SEGMENTS = 768

/** Lit by the Sun unless Earth is in between. Everything here turns with Earth, in its radii. */
const DAY = `
  uniform vec3 sun;
  uniform float light;
  float daylight(vec3 p) {
    float ahead = dot(p, sun);
    return light * (ahead > 0. ? 1. : smoothstep(.985, 1.01, length(p - ahead * sun)));
  }`

/** A square tube around the equator. Each piece knows its own place, so that kilometres stay exact next to the ship. */
function band() {
  const position: number[] = [], normal: number[] = [], strip: number[] = [], index: number[] = []
  // out, north, in, south: how far each corner is from the middle, and what lies across
  const sides = [[1, -1, 1, 1, 0], [1, 1, -1, 1, 1], [-1, 1, -1, -1, 2], [-1, -1, 1, -1, 3]] as const
  for (let i = 0; i < SEGMENTS; i++) for (const [u0, n0, u1, n1, side] of sides) {
    const first = position.length / 3
    for (const end of [0, 1]) for (const [u, n] of [[u0, n0], [u1, n1]] as const) {
      position.push((i + end) / SEGMENTS * TURN, u, n)
      normal.push(side === 0 ? 1 : side === 2 ? -1 : 0, side === 1 ? 1 : side === 3 ? -1 : 0, side)
      strip.push(i, end)
    }
    index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  g.setAttribute('strip', new BufferAttribute(new Float32Array(strip), 2))
  g.setIndex(index)
  const mesh = new Mesh(g, paint({
    side: DoubleSide,
    uniforms: { sun: { value: new Vector3(1, 0, 0) }, light: { value: 1 }, arc: { value: 0 }, time: { value: 0 }, shown: { value: 1 } },
    vertexShader: `
      attribute vec2 strip;
      uniform float shown;
      varying vec3 at, n;
      varying vec2 km;
      varying float turn, side, away, piece;
      void main() {
        float a = position.x;
        vec3 out_ = vec3(cos(a), 0., -sin(a));
        float far = -(modelViewMatrix * vec4(out_ * ${MIDDLE.toFixed(6)}, 1.)).z * ${HAIR} * shown;
        float half_ = max(${(RING.half / EARTH).toExponential(5)}, far), thick = max(${(RING.thick / 2 / EARTH).toExponential(5)}, far * .5);
        vec3 p = out_ * (${MIDDLE.toFixed(6)} + position.y * thick) + vec3(0., position.z * half_, 0.);
        at = p;
        n = out_ * normal.x + vec3(0., normal.y, 0.);
        side = normal.z;
        turn = a / ${TURN.toFixed(8)};
        piece = strip.x;
        km = vec2(strip.y * ${(TURN * EARTH * MIDDLE / SEGMENTS).toFixed(4)}, side == 0. || side == 2. ? position.z * ${RING.half.toFixed(1)} : position.y * ${(RING.thick / 2).toFixed(2)});
        vec4 view = modelViewMatrix * vec4(p, 1.);
        away = -view.z;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: DAY + `
      uniform float arc, time;
      varying vec3 at, n;
      varying vec2 km;
      varying float turn, side, away, piece;
      float chance(vec2 p) { p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      // lines every so many km, fading before they get too fine to draw
      float ruled(float x, float every, float width) {
        float g = x / every, w = fwidth(g);
        return (1. - smoothstep(width, width + 1.5 * w, abs(fract(g - .5) - .5))) * (1. - smoothstep(.2, .6, w));
      }
      void main() {
        float lift = abs(fract(turn * ${RING.lifts}. + .5) - .5) * 2.;
        if (lift > arc) discard;
        float day = daylight(at) * max(dot(normalize(n), sun), 0.);
        float px = max(fwidth(km.x), fwidth(km.y));
        bool flat_ = side == 0. || side == 2.;
        // Whole districts, a few km on each side
        vec2 block = floor(vec2(km.x / 3.13, (km.y + 40.) / 2.5));
        float own = chance(block + vec2(piece * 19., side * 7.)), near = 1. - smoothstep(.6, 2., px);
        vec3 hull = mix(vec3(.20, .22, .26), vec3(.15, .17, .21) + .07 * own, near);
        float seams = max(max(ruled(km.x, 3.13, .03), ruled(km.y + 40., 2.5, .035)), .6 * max(ruled(km.x, .3913, .05), ruled(km.y, .25, .06)));
        hull *= 1. - .55 * seams;
        vec3 c = hull * (1.25 * day + .015);
        // The outer face carries fields and lakes under glass along its middle.
        if (side == 0. && abs(km.y) < 9.) {
          float glass = smoothstep(9., 8.6, abs(km.y));
          vec3 garden = mix(vec3(.045, .10, .04) + .02 * own, vec3(.02, .06, .11), step(.80, own));
          c = mix(c, garden * (1.6 * day + .10) + vec3(.02, .05, .06), glass * (1. - .5 * seams));
        }
        // Lamps: rows of windows close by, one bright line from afar
        vec2 pane = vec2(km.x / .0978, km.y / .0833);
        float fine = 1. - smoothstep(.10, .40, max(fwidth(pane.x), fwidth(pane.y)));
        float lit = step(.60, chance(floor(pane) + piece));
        vec2 in_ = abs(fract(pane) - .5);
        float windows = mix(.045, lit * step(in_.x, .3) * step(in_.y, .3), fine) * mix(.45, 1., own);
        float street = flat_ ? exp(-abs(abs(km.y) - 11.) * 2.2) + exp(-abs(abs(km.y) - 19.) * 3.) : .5;
        vec3 warm = mix(vec3(1., .70, .38), vec3(.55, .85, 1.25), step(.6, own));
        float night = 1. - .8 * clamp(day * 3., 0., 1.);
        c += mix(vec3(.85, .82, .78), warm, max(fine, .35)) * night * (1.1 * windows + .75 * street * (.6 + .4 * near));
        // Traffic
        float train = fract(km.x / 26.0833 + time * .02 * sign(km.y) + own * 0.);
        if (flat_) c += vec3(.7, .95, 1.4) * exp(-abs(abs(km.y) - 14.) * 5.) * smoothstep(.06, .0, abs(train - .5)) * 1.5 * near;
        // Far off it is a string of light.
        c = mix(c, c + vec3(.55, .72, 1.) * .35 * night, 1. - near);
        // Welding at the ends that still grow towards each other
        float work = arc < 1. ? smoothstep(arc - .035, arc, lift) : 0.;
        c += vec3(1.8, 1.9, 2.4) * work * (.6 + .4 * sin(time * 9. + 40. * own));
        gl_FragColor = vec4(c, 1.);
      }`,
  }))
  mesh.frustumCulled = false
  return mesh as Mesh<BufferGeometry, ShaderMaterial>
}

/** Lifts from the ground to the ring, and beams that bring power down. All of them ribbons that face the eye. */
function lines() {
  const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 2, 24, 1)
  g.setAttribute('position', quad.getAttribute('position'))
  g.setAttribute('uv', quad.getAttribute('uv'))
  g.setIndex(quad.getIndex())
  const foot: number[] = [], kind: number[] = []
  for (let i = 0; i < RING.lifts; i++) {
    foot.push(i / RING.lifts * TURN, 0)
    kind.push(0, i / RING.lifts)
  }
  // Each station serves a place within its sight, spread over the inhabited latitudes.
  for (let i = 0; i < STATIONS.count; i++) {
    foot.push((i + 0.5) / STATIONS.count * TURN + 0.5 * Math.sin(i * 12.9), 0.62 * Math.sin(i * 7.3 + 1))
    kind.push(1, (i + 0.5) / STATIONS.count)
  }
  g.setAttribute('foot', new InstancedBufferAttribute(new Float32Array(foot), 2))
  g.setAttribute('kind', new InstancedBufferAttribute(new Float32Array(kind), 2))
  g.instanceCount = kind.length / 2
  const mesh = new Mesh(g, paint({
    ...additive, side: DoubleSide,
    uniforms: { sun: { value: new Vector3() }, light: { value: 1 }, lifts: { value: 0 }, stations: { value: 0 }, orbit: { value: 6.6 }, time: { value: 0 }, shown: { value: 1 } },
    vertexShader: `
      attribute vec2 foot, kind;
      uniform float lifts, stations, orbit, shown;
      varying vec3 at;
      varying float across, along, beam, seed, strength;
      void main() {
        beam = kind.x;
        seed = kind.y;
        vec3 ground = vec3(cos(foot.x) * cos(foot.y), sin(foot.y), -sin(foot.x) * cos(foot.y));
        float a = kind.y * ${TURN.toFixed(8)};
        bool power = kind.x > .5;
        vec3 top = power ? vec3(cos(a), 0., -sin(a)) * orbit : ground * ${MIDDLE.toFixed(6)};
        // Lifts are let down from above.
        if (!power) ground = mix(top, ground, lifts);
        along = uv.x;
        across = position.y;
        at = mix(ground, top, power ? along * along : along);
        vec4 a4 = modelViewMatrix * vec4(ground, 1.), b4 = modelViewMatrix * vec4(top, 1.), p = modelViewMatrix * vec4(at, 1.);
        vec3 side = normalize(cross(b4.xyz - a4.xyz, p.xyz));
        float thin = -p.z * ${HAIR * 1.3}, w = max(power ? mix(.0035, .0008, along) : .000004, thin);
        p.xyz += side * w * across;
        // A beam is only ever a hint. Wide ones close to the eye would veil everything.
        strength = power ? step(kind.y, stations) * min(1., 5. * thin / w) : step(.001, lifts);
        strength *= shown;
        gl_Position = strength > 0. ? projectionMatrix * p : vec4(0., 0., -2., 1.);
      }`,
    fragmentShader: DAY + `
      uniform float time;
      varying vec3 at;
      varying float across, along, beam, seed, strength;
      void main() {
        float core = exp(-3. * across * across) - .05;
        vec3 c;
        if (beam > .5) c = vec3(.30, .75, 1.) * core * (.022 + .34 * exp(-along * 14.));
        else {
          // Cars climb and descend, each a spark on the cable.
          float car = 0.;
          for (int i = 0; i < 3; i++) {
            float up = fract(time * .012 + seed * 7.31 + float(i) * .37);
            car += exp(-abs(along - (i == 1 ? 1. - up : up)) * 190.);
          }
          c = vec3(.75, .85, 1.) * core * (.16 + .5 * daylight(at)) + vec3(1.6, 1.25, .7) * core * car;
        }
        gl_FragColor = vec4(c * strength, 1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  return mesh as Mesh<InstancedBufferGeometry, ShaderMaterial>
}

/** Power stations: a glint each, or up close a square of cells tens of kilometres wide on a mast. */
function stations() {
  const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(2, 2)
  g.setAttribute('position', quad.getAttribute('position'))
  g.setIndex(quad.getIndex())
  g.setAttribute('turn', new InstancedBufferAttribute(Float32Array.from({ length: STATIONS.count }, (_, i) => (i + 0.5) / STATIONS.count), 1))
  g.instanceCount = STATIONS.count
  const mesh = new Mesh(g, paint({
    side: DoubleSide, uniforms: { sun: { value: new Vector3() }, light: { value: 1 }, stations: { value: 0 }, orbit: { value: 6.6 }, shown: { value: 1 } },
    vertexShader: `
      attribute float turn;
      uniform float stations, orbit, shown;
      uniform vec3 sun;
      varying vec2 p;
      varying vec3 at;
      void main() {
        float a = turn * ${TURN.toFixed(8)};
        vec3 middle = vec3(cos(a), 0., -sin(a)) * orbit;
        p = position.xy;
        at = middle;
        // They keep facing the Sun.
        vec3 across = normalize(cross(vec3(0., 1., 0.), sun)), up = cross(sun, across);
        vec4 view = modelViewMatrix * vec4(middle, 1.);
        float size = max(.006, -view.z * .0016 * shown);
        gl_Position = turn < stations ? projectionMatrix * modelViewMatrix * vec4(middle + (across * p.x * 1.7 + up * p.y * .8) * size, 1.) : vec4(0., 0., -2., 1.);
      }`,
    fragmentShader: DAY + `
      varying vec2 p;
      varying vec3 at;
      void main() {
        vec2 g = p * vec2(8., 4.), w = fwidth(g), l = abs(fract(g - .5) - .5);
        float fine = 1. - smoothstep(.2, .6, max(w.x, w.y));
        float grid = max(1. - smoothstep(.04, .04 + 1.5 * w.x, l.x), 1. - smoothstep(.04, .04 + 1.5 * w.y, l.y)) * fine;
        vec3 c = mix(vec3(.10, .20, .62), vec3(.9, .8, .55), grid + (1. - fine) * .35);
        gl_FragColor = vec4(c * (1.7 * daylight(at) + .02), 1.);
      }`,
  }))
  mesh.frustumCulled = false
  return mesh as Mesh<InstancedBufferGeometry, ShaderMaterial>
}

const inverse = new Quaternion(), v = new Vector3()

/** What a planetary civilisation builds around Earth. It grows with the timeline and turns with the ground. */
export class OrbitalRing {
  readonly group = new Group()
  private readonly band = band()
  private readonly lines = lines()
  private readonly stations = stations()
  private time = 0

  constructor() { this.group.add(this.band, this.lines, this.stations) }

  update(stage: Stage, world: World, dt: number) {
    const { group } = this, earth = world.get('earth'), d = stage.get('earth')
    const { arc, lifts, stations } = world.climb && earth.exists ? world.climb.orbital(world.ut) : { arc: 0, lifts: 0, stations: 0 }
    // Thinner and thinner as Earth recedes, until it is gone.
    const shown = MathUtils.smoothstep(d.pixels, 14, 60)
    group.visible = stations > 0 && shown > 0 && stage.rig.telescope?.from !== 'earth'
    if (!group.visible) return
    this.time += dt
    group.position.copy(d.rel)
    group.scale.setScalar(d.size)
    group.quaternion.copy(earth.spin)
    const lamp = lightsAt(world, earth.position)[0]
    if (lamp) v.subVectors(lamp.source.position, earth.position).normalize().applyQuaternion(inverse.copy(earth.spin).invert())
    const orbit = stage.scale.distance(earth.body, STATIONS.radius) / d.size
    for (const { material } of [this.band, this.lines, this.stations]) {
      const u = material.uniforms
      u.sun!.value.copy(v)
      u.light!.value = lamp?.intensity ?? 0
      if (u.time) u.time.value = this.time
      if (u.stations) u.stations.value = stations
      if (u.orbit) u.orbit.value = orbit
      u.shown!.value = shown
    }
    this.band.visible = arc > 0
    this.band.material.uniforms.arc!.value = MathUtils.smoothstep(arc, 0, 1) >= 1 ? 2 : arc
    this.lines.material.uniforms.lifts!.value = lifts
  }
}
