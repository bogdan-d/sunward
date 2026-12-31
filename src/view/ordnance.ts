import {
  type BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry,
  Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three'
import { type Fighter, GLOW, SHRIKE } from '../sim/fighter.ts'
import type { Ship } from '../sim/ship.ts'
import { type Bolt, type Drone, droneAttitude, type Flash, type Weapons, WRECKAGE } from '../sim/weapons.ts'
import type { Rig } from './camera.ts'
import { shrike } from './fighter.ts'
import { banks, barrel, parts, tubes } from './hull.ts'
import { noiseGlsl } from './noise.ts'
import { additive, blend, exposure, paint } from './paint.ts'

const forward = new Vector3(0, 0, 1)
const a = new Vector3(), b = new Vector3(), end = new Vector3(), port = new Vector3(), side = new Vector3(), lift = new Vector3()
const rotation = new Quaternion(), matrix = new Matrix4(), color = new Color(), tone = new Color()
const lime = new Color(0.16, 1.9, 0.62), white = new Color(1.5, 1.45, 1.35), arc = new Color(0.55, 1.05, 2.3)
const hot = new Color(2.6, 1.25, 0.38), ember = new Color(2.7, 0.5, 0.05), blue = new Color(0.06, 1.15, 2.8)
const exhaust = new Color(1.5, 1.15, 0.8), smoke = new Color(0.34, 0.37, 0.42), pink = new Color(2.6, 0.13, 0.62)

/** Metal cools from white through orange to a dull red. */
const EMBER = `
  vec3 ember(float t) {
    t = clamp(t, 0., 1.);
    return vec3(1., .03 + .72 * t * t, .006 + .52 * t * t * t * t) * t * (.3 + 1.75 * t * t);
  }`

/** Sunlight on painted metal, with a little sky from everywhere else. */
const LIT = `
  uniform vec3 sun, tintSun;
  vec3 lit(vec3 paint, vec3 n, vec3 toEye) {
    float key = max(0., dot(n, sun)), gloss = pow(max(0., dot(n, normalize(sun + toEye))), 34.);
    float rim = pow(1. - abs(dot(n, toEye)), 3.);
    return paint * (tintSun * key * 1.25 + vec3(.17, .2, .27)) + tintSun * gloss * .38 * step(.001, key) + vec3(.05, .1, .15) * rim;
  }`

function sentry() {
  const { add, box, loose } = parts()
  const shell = 0x96a6b6, dark = 0x293950, trim = 0xff9942
  // Three swept vanes around a recessed gun.
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3
    const fin = (tint: number, x: number, y: number, z: number, w: number, h: number, d: number, cant = 0) =>
      box(tint, x * Math.cos(angle) - y * Math.sin(angle), y * Math.cos(angle) + x * Math.sin(angle), z, w, h, d, angle + cant)
    fin(dark, 0, 0.58, -0.07, 0.18, 0.74, 0.24)
    fin(shell, 0.12, 0.66, 0, 0.18, 0.56, 0.22, -0.44)
    fin(shell, -0.17, 0.64, -0.02, 0.13, 0.47, 0.16, 0.59)
    fin(trim, 0, 0.83, 0.07, 0.08, 0.23, 0.045)
    fin(dark, 0, 0.48, 0.11, 0.51, 0.16, 0.1)
  }
  for (const [radius, z, tint] of [[0.52, -0.02, shell], [0.41, 0.12, dark], [0.18, 0.18, trim]] as const) {
    add(new CylinderGeometry(radius * 0.85, radius, 0.26, 12).rotateX(Math.PI / 2).translate(0, 0, z), tint)
  }
  add(new TorusGeometry(0.32, 0.027, 6, 24).translate(0, 0, 0.253), trim)
  return loose()
}

/** The eye in the model's own axes, without inverting a matrix for every vertex. */
const EYE = `
  vec3 eyeAt() {
    mat3 turn = mat3(modelViewMatrix);
    return -(transpose(turn) * modelViewMatrix[3].xyz) / dot(turn[0], turn[0]);
  }`
const HULL = EYE + `
  attribute vec4 tint, part, blow;
  varying vec3 at, n, toEye, state;
  varying vec4 coat, wound;
  void main() {
    at = position;
    coat = tint;
    state = instanceColor;
    wound = blow;
    n = mat3(instanceMatrix) * normal;
    vec4 place = instanceMatrix * vec4(position, 1.);
    toEye = eyeAt() - place.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * place;
  }`
const PLATES = noiseGlsl + EMBER + LIT + `
  varying vec3 at, n, toEye, state;
  varying vec4 coat, wound;
  void main() {
    vec3 N = normalize(n), base = coat.rgb;
    float hurt = state.r, slot = state.g, charge = state.b;
    // Recolour the red wing stripes by formation slot, even after a ship is lost.
    if (base.r > 4. * base.g && slot > .5) base = slot < 1.5 ? vec3(1., .53, .04) : vec3(.61, .15, 1.);
    vec3 light;
    if (coat.a > 0.) light = coat.b > coat.r ? vec3(.12, 1.9, 4.2) * (1. - .8 * hurt) : vec3(3.6, .5, .12) * (.35 + charge * 1.6);
    else {
      vec2 grid = at.xz * vec2(9., 7.), tile = abs(fract(grid) - .5);
      float clear = 1. - smoothstep(.08, .3, fwidth(grid.x) + fwidth(grid.y));
      base *= 1. + clear * (.13 * fract(sin(dot(floor(grid), vec2(43., 67.))) * 934.8) - .1 - .22 * smoothstep(.45, .5, max(tile.x, tile.y)));
      // Holes burn through in patches as the hull goes, with a glowing rim around each.
      float patch_ = .5 + .5 * noise(at * 4.6 + 3.1), open = smoothstep(patch_ - .1, patch_ + .02, hurt * .92);
      float edge = 1. - smoothstep(.0, .09, abs(patch_ - hurt * .92));
      base = mix(base, vec3(.016, .014, .013), open);
      light = lit(base, N, normalize(toEye)) + ember(.62 * edge * step(.02, hurt));
    }
    // The spot where the last shot landed stays hot for a moment.
    float spot = exp(-14. * dot(normalize(at) - wound.xyz, normalize(at) - wound.xyz));
    light += ember(1.15 * wound.w * spot) * step(.001, wound.w);
    gl_FragColor = vec4(light, 1.);
  }`

/** The same airframe after its last hit. Every piece it was built from drifts off by itself, tumbling and cooling. */
const DEBRIS = EYE + `
  attribute vec4 tint, part, blow;
  varying vec3 at, n, toEye;
  varying vec4 coat;
  varying float heat;
  void main() {
    float age = instanceColor.r;
    vec3 h = fract(part.w * vec3(17.13, 31.71, 57.37)) - .5;
    vec3 axis = normalize(h.zxy + .013);
    float turn = age * (.9 + 5.5 * fract(part.w * 3.71));
    vec3 p = position - part.xyz;
    // Shards of a big plate shrink away at the end instead of blinking out.
    p *= 1. - smoothstep(.72, 1., age / ${WRECKAGE.toFixed(1)});
    float c = cos(turn), s = sin(turn);
    p = p * c + cross(axis, p) * s + axis * dot(axis, p) * (1. - c);
    n = normal * c + cross(axis, normal) * s + axis * dot(axis, normal) * (1. - c);
    n = mat3(instanceMatrix) * n;
    float pace = .3 + 1.25 * fract(part.w * 7.13);
    vec3 away = normalize(part.xyz + .55 * h) * pace * age * (1. - .3 * exp(-6. * age));
    at = position;
    coat = tint;
    // Small pieces have less metal to hold the heat.
    heat = (.55 + .45 * fract(part.w * 11.3)) * exp(-age * (.42 + .7 * fract(part.w * 5.9)));
    vec4 place = instanceMatrix * vec4(part.xyz + p + away, 1.);
    place.xyz += blow.xyz * age * (.4 + fract(part.w * 2.3));
    toEye = eyeAt() - place.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * place;
  }`
const SCORCHED = noiseGlsl + EMBER + LIT + `
  varying vec3 at, n, toEye;
  varying vec4 coat;
  varying float heat;
  void main() {
    float rough = .5 + .5 * noise(at * 7.);
    vec3 base = (coat.a > 0. ? vec3(.05) : coat.rgb) * mix(.16, .8, smoothstep(.35, .75, rough));
    vec3 light = lit(base, normalize(n), normalize(toEye)) + ember(heat * smoothstep(.75, .1, rough) * 1.15);
    gl_FragColor = vec4(light, 1.);
  }`

const sunlight = { sun: { value: new Vector3() }, tintSun: { value: new Color() } }

function instanced(geometry: BufferGeometry, vertexShader: string, fragmentShader: string, count: number, glows = false) {
  const blow = new InstancedBufferAttribute(new Float32Array(4 * count), 4)
  const mesh = new InstancedMesh(geometry.setAttribute('blow', blow), paint({ ...(glows ? additive : {}), uniforms: glows ? { time: { value: 0 } } : { ...sunlight }, vertexShader, fragmentShader }), count)
  mesh.frustumCulled = false
  mesh.setColorAt(0, color) // three only declares instance colours that exist, and the shader is compiled before the first one
  let used = 0
  return {
    mesh,
    begin() { used = 0 },
    add(at: Vector3, attitude: Quaternion, size: number, r: number, g: number, bl: number, hit: Vector3, strength: number) {
      if (used === count) return
      mesh.setMatrixAt(used, matrix.compose(at, attitude, end.setScalar(size)))
      mesh.setColorAt(used, color.setRGB(r, g, bl))
      blow.setXYZW(used++, hit.x, hit.y, hit.z, strength)
    },
    end() {
      mesh.visible = used > 0
      mesh.count = used
      if (used) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = blow.needsUpdate = true
    },
  }
}

/** Opponents, their shields and what is left of them. */
function crafts() {
  const hulls = [sentry(), shrike()].map(g => ({ whole: instanced(g, HULL, PLATES, 3), broken: instanced(g.clone(), DEBRIS, SCORCHED, 6) }))
  const shield = instanced(new SphereGeometry(1.05, 40, 24), `
    attribute vec4 blow;
    varying vec3 at, state;
    varying vec4 hit;
    varying float rim;
    void main() {
      at = normalize(position);
      state = instanceColor;
      hit = blow;
      vec4 place = modelViewMatrix * instanceMatrix * vec4(position, 1.);
      rim = 1. - abs(dot(normalize(normalMatrix * mat3(instanceMatrix) * normal), normalize(place.xyz)));
      gl_Position = projectionMatrix * place;
    }`, `
    uniform float time;
    varying vec3 at, state;
    varying vec4 hit;
    varying float rim;
    // Distance to the nearest edge of a honeycomb.
    float comb(vec2 p) {
      const vec2 s = vec2(1., 1.7320508);
      vec4 c = floor(vec4(p, p - vec2(.5, 1.)) / s.xyxy) + .5;
      vec4 h = vec4(p - c.xy * s, p - (c.zw + .5) * s);
      vec2 q = abs(dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw);
      return .5 - max(dot(q, s * .5), q.x);
    }
    void main() {
      float strength = state.r, recharge = state.g;
      // The field only lights up around the hit. Ripples run out from it and die away.
      float d = acos(clamp(dot(at, hit.xyz), -1., 1.));
      vec3 u = normalize(cross(hit.xyz, abs(hit.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), v = cross(hit.xyz, u);
      vec2 flat_ = vec2(dot(at, u), dot(at, v)) / max(length(vec2(dot(at, u), dot(at, v))), 1e-4) * d * 7.;
      float web = 1. - smoothstep(.02, .09, comb(flat_));
      float ring = pow(.5 + .5 * cos(d * 17. - time * 21.), 3.);
      float near = exp(-d * 3.1), lit = hit.w * (near * (.26 + .95 * web * near + .5 * ring) + 1.8 * exp(-d * d * 90.));
      float light = lit + strength * (.003 + .1 * pow(rim, 4.));
      if (recharge > 0.) light += .3 * (1. - smoothstep(.0, .1, abs(at.y - 1. + recharge * 2.))) + .1 * rim * rim;
      gl_FragColor = vec4(mix(vec3(.05, .5, 1.5), vec3(.75, 1.25, 1.7), min(1., lit * .75)) * light, 1.);
    }`, 3, true)
  shield.mesh.renderOrder = 4
  const all = hulls.flatMap(h => [h.whole, h.broken])

  function put(craft: Drone | Fighter, attitude: Quaternion, g: Weapons, kind: 0 | 1) {
    const spent = 1 - craft.hull / (kind ? SHRIKE.hull : 100), glow = craft.flash / GLOW
    hulls[kind]!.whole.add(craft.at, attitude, craft.radius, spent, 'slot' in craft ? craft.slot : 0, Math.max(0, 1 - craft.reload * 1.6), craft.struck, craft.shield ? 0 : glow)
    if (!craft.shield) return
    shield.add(craft.at, attitude, craft.radius, craft.shield / (kind ? SHRIKE.shield : 60),
      'slot' in craft && craft.tactic === 'Recharging' ? g.time % 1 : 0, 0, craft.struck, glow)
  }
  return {
    meshes: [...all.map(h => h.mesh), shield.mesh],
    update(g: Weapons) {
      for (const h of [...all, shield]) h.begin()
      for (const f of g.fighters) if (f.hull) put(f, f.attitude, g, 1)
      for (const d of g.drones) if (d.hull) put(d, droneAttitude(d, g.time, rotation), g, 0)
      for (const w of g.wreckage) hulls[+!w.drone]!.broken.add(w.at, w.attitude, w.radius, w.age, w.slot, 0, w.blow, 0)
      for (const h of [...all, shield]) h.end()
      shield.mesh.material.uniforms.time!.value = g.time
      blend(shield.mesh.material, exposure.value >= 0)
    },
  }
}

/** One airframe serves both sides: a nose cone, a banded body, four fins and a nozzle. It is one unit long and flies along +Z. */
function airframes() {
  const { add, box, geometry } = parts()
  const tube = (tint: number, front: number, aft: number, z: number, length: number) =>
    add(new CylinderGeometry(front, aft, length, 10).rotateX(Math.PI / 2).translate(0, 0, z), tint)
  tube(0xc3cbd2, 0.062, 0.062, 0, 0.62)
  add(new ConeGeometry(0.062, 0.2, 10).rotateX(Math.PI / 2).translate(0, 0, 0.41), 0x182637)
  tube(0xae6332, 0.065, 0.065, 0.2, 0.05)
  tube(0x182637, 0.064, 0.064, -0.2, 0.07)
  tube(0x394857, 0.036, 0.058, -0.36, 0.1)
  for (let i = 0; i < 4; i++) {
    const roll = i * Math.PI / 2 + Math.PI / 4
    box(0x728396, 0.1 * Math.cos(roll), 0.1 * Math.sin(roll), -0.23, 0.1, 0.012, 0.13, roll)
  }
  const mesh = new InstancedMesh(geometry(), paint({
    uniforms: { ...sunlight },
    vertexShader: EYE + `
      attribute vec4 tint;
      varying vec3 coat, n, toEye;
      void main() {
        coat = mix(tint.rgb, tint.rgb * vec3(.55, .2, .22), instanceColor.r);
        n = mat3(instanceMatrix) * normal;
        vec4 place = instanceMatrix * vec4(position, 1.);
        toEye = eyeAt() - place.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * place;
      }`,
    fragmentShader: LIT + `
      varying vec3 coat, n, toEye;
      void main() { gl_FragColor = vec4(lit(coat, normalize(n), normalize(toEye)), 1.); }`,
  }), 16)
  mesh.frustumCulled = false
  mesh.setColorAt(0, color)
  let count = 0
  return {
    mesh,
    begin() { count = 0 },
    /** Never smaller than a few pixels, or the pilot could not follow it. */
    draw(at: Vector3, towards: Vector3, hostile: boolean, eye: Vector3) {
      if (count === mesh.instanceMatrix.count) return
      rotation.setFromUnitVectors(forward, towards)
      mesh.setMatrixAt(count, matrix.compose(at, rotation, end.setScalar(Math.max(0.014, eye.distanceTo(at) * 0.017))))
      mesh.setColorAt(count++, color.setRGB(+hostile, 0, 0))
    },
    end() {
      mesh.visible = count > 0
      mesh.count = count
      if (count) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
    },
  }
}

const STREAK = 0, GLOWS = 1, BEAM = 2, FIRE = 3, TRAIL = 4, JET = 5
/** Every glowing thing in one draw: beams, tracers, exhaust, sparks and fire. Each is a quad, a ribbon between two points or a
 * disc around one, turned towards each eye so that it stays visible when looking along the barrel. */
function lights() {
  const mesh = new InstancedMesh(new PlaneGeometry(2, 2), paint({
    ...additive,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      varying vec3 tint;
      varying vec4 trait;
      void main() {
        p = position.xy;
        tint = instanceColor;
        vec3 start = (modelViewMatrix * vec4(instanceMatrix[0].xyz, 1.)).xyz;
        vec3 end = (modelViewMatrix * vec4(instanceMatrix[1].xyz, 1.)).xyz;
        float unit = length(modelViewMatrix[0].xyz), kind = instanceMatrix[2].z;
        trait = vec4(kind, instanceMatrix[0].w, instanceMatrix[1].w, uv.x * length(instanceMatrix[1].xyz - instanceMatrix[0].xyz));
        vec3 at = mix(start, end, uv.x);
        float width = mix(instanceMatrix[2].x, instanceMatrix[2].y, uv.x) * unit;
        if (kind == ${GLOWS}. || kind == ${FIRE}.) at.xy += p * width;
        else {
          // The bends of a trail share one direction on either side of a joint, so its segments meet without a gap.
          vec3 run = kind == ${TRAIL}. ? mat3(modelViewMatrix) * mix(instanceMatrix[3].xyz, vec3(instanceMatrix[0].w, instanceMatrix[1].w, instanceMatrix[2].w), uv.x) : end - start;
          vec3 across = cross(-at, run);
          at += across * (p.y * max(width, -at.z * .0021) / max(length(across), 1.e-25));
        }
        gl_Position = projectionMatrix * vec4(at, 1.);
      }`,
    fragmentShader: noiseGlsl + EMBER + `
      uniform float time;
      varying vec2 p;
      varying vec3 tint;
      varying vec4 trait;
      void main() {
        float kind = floor(trait.x + .5); // interpolation can leave it a hair off
        if (kind == ${FIRE}.) {
          // Gas that thins as it spreads. Without air there is nothing to roll it into a ball or slow it down.
          float r = length(p), t = trait.y, seed = abs(trait.z);
          if (r > 1.) discard;
          vec3 q = vec3(p * 2.6, seed + t * 1.3);
          float n = noise(q) + .5 * noise(q * 2.4 + 4.), ragged = r + .5 * n;
          float body = smoothstep(.82, .1, ragged), shell = exp(-30. * (ragged - .62) * (ragged - .62)) * (.35 + .65 * smoothstep(-.3, .5, noise(q * 3.1 + 9.)));
          float density = mix(body, .42 * shell + .22 * body, smoothstep(.08, .5, t)) * smoothstep(1., .72, r);
          float warmth = 1.15 - .6 * t - .3 * r + .3 * n;
          // Below zero marks bare plasma, which has a colour of its own.
          vec3 fire = trait.z < 0. ? tint * max(0., warmth) : ember(warmth) * 1.7;
          gl_FragColor = vec4(fire * density * pow(1. - t, 1.7), 1.);
          return;
        }
        float r = kind == ${GLOWS}. ? length(p) : abs(p.y);
        float decay = max(0., 1. - r), light = .45 * decay * decay + 1.4 * pow(decay, 5.);
        float core = 1. - smoothstep(.0, .2, r);
        vec3 glow = tint * (light + .75 * core) + vec3(dot(tint, vec3(.5))) * core * core;
        if (kind == ${JET}.) glow *= (1. - trait.w / trait.y) * (1. - trait.w / trait.y);
        if (kind == ${BEAM}.) {
          // Light shows only where it meets something: gas at the lens, dust on the way, vapour where it lands.
          float motes = pow(max(0., .5 + .62 * noise(vec3(trait.w * 23. - time * 31., 3.1, time * 2.7))), 5.);
          float far = trait.y - trait.w;
          glow *= .2 + 1.5 * motes + .9 * exp(-trait.w * 9.) + 1.1 * exp(-far * 6.);
        }
        gl_FragColor = vec4(glow, 1.);
      }`,
  }), 640)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  mesh.setColorAt(0, color)
  let count = 0
  function put(from: Vector3, to: Vector3, radius: number, tip: number, kind: number, x: number, y: number, tint: Color, strength: number) {
    if (count === mesh.instanceMatrix.count || strength < 0.004) return
    // Two endpoints, their radii and the kind fill the columns of the matrix.
    matrix.set(from.x, to.x, radius, 0, from.y, to.y, tip, 0, from.z, to.z, kind, 0, x, y, 0, 1)
    mesh.setMatrixAt(count, matrix)
    mesh.setColorAt(count++, color.copy(tint).multiplyScalar(strength))
  }
  return {
    mesh,
    begin(time: number) { count = 0; mesh.material.uniforms.time!.value = time % 1000; blend(mesh.material, exposure.value >= 0) },
    streak: (from: Vector3, to: Vector3, radius: number, tint: Color, strength = 1, tip = radius) => put(from, to, radius, tip, STREAK, 0, 0, tint, strength),
    glow: (at: Vector3, radius: number, tint: Color, strength = 1) => put(at, at, radius, radius, GLOWS, 0, 0, tint, strength),
    /** Exhaust, brightest at the nozzle and gone at the far end. */
    jet: (from: Vector3, to: Vector3, radius: number, tint: Color, strength: number, tip: number) => put(from, to, radius, tip, JET, from.distanceTo(to), 0, tint, strength),
    beam: (from: Vector3, to: Vector3, radius: number, tint: Color, strength: number, tip: number) => put(from, to, radius, tip, BEAM, from.distanceTo(to), 0, tint, strength),
    /** One segment of a bent ribbon, with the way the whole ribbon runs at either end. */
    trail(from: Vector3, to: Vector3, radius: number, tip: number, start: Vector3, end: Vector3, tint: Color, strength: number) {
      if (count === mesh.instanceMatrix.count || strength < 0.004) return
      matrix.set(from.x, to.x, radius, start.x, from.y, to.y, tip, start.y, from.z, to.z, TRAIL, start.z, end.x, end.y, end.z, 1)
      mesh.setMatrixAt(count, matrix)
      mesh.setColorAt(count++, color.copy(tint).multiplyScalar(strength))
    },
    fire: (at: Vector3, radius: number, t: number, seed: number) => { if (t >= 0 && t < 1) put(at, at, radius, radius, FIRE, t, seed, white, 1) },
    plasma: (at: Vector3, radius: number, t: number, seed: number, tint: Color, strength: number) => { if (t >= 0 && t < 1) put(at, at, radius, radius, FIRE, t, -seed - .01, tint, strength) },
    end() {
      mesh.visible = count > 0
      mesh.count = count
      if (count) mesh.instanceColor!.needsUpdate = mesh.instanceMatrix.needsUpdate = true
    },
  }
}

/** A repeatable random number for the i-th spark of an effect. */
const chance = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.547; return x - Math.floor(x) }

/** Weapon effects in kilometres from the ship, along the axes of the sky. */
export class Ordnance {
  readonly root = new Group()
  private readonly crafts = crafts()
  private readonly airframes = airframes()
  private readonly lights = lights()
  private readonly eye = new Vector3()
  private readonly tank = new Vector3()

  constructor() { this.root.add(...this.crafts.meshes, this.airframes.mesh, this.lights.mesh) }

  /** `sun` points at the brightest star. */
  update(ship: Ship, rig: Rig, sun: Vector3, tint: Color) {
    const g = ship.weapons
    sunlight.sun.value.copy(sun)
    sunlight.tintSun.value.copy(tint)
    this.eye.subVectors(rig.observer, ship.position)
    this.crafts.update(g)
    this.airframes.begin()
    this.lights.begin(g.time)
    this.opponents(g)
    if (g.beaming) this.laser(ship, rig)
    if (g.recoil > 0.02) this.muzzle(ship, rig)
    for (const wake of g.wakes) this.wake(wake.points, wake.fade, wake.hostile)
    for (const bolt of g.bolts) {
      if (bolt.kind === 'Railgun') this.slug(ship, rig, bolt)
      else if (bolt.kind === 'Return fire') this.tracer(bolt)
      else this.missile(ship, rig, bolt, g.time)
    }
    for (const f of g.flashes) this.flash(f)
    this.airframes.end()
    this.lights.end()
  }

  /** Where a gun sits. From the bridge its place is just out of sight below the window. */
  private mount(ship: Ship, rig: Rig, at: Vector3, sign: number, out: Vector3) {
    const km = rig.localKm
    if (ship.external) out.copy(at).multiplyScalar(rig.hullScale * km)
    else out.set(sign * 0.46, -0.29, -0.96).multiplyScalar(km)
    return out.applyQuaternion(ship.attitude)
  }

  private barrel(ship: Ship, rig: Rig, sign: number) {
    const bank = banks[ship.name]
    a.set(sign * (bank.x + barrel.x), bank.y + barrel.y, bank.z + barrel.z)
    return this.mount(ship, rig, a, sign, port)
  }

  private opponents(g: Weapons) {
    const { lights } = this
    for (const d of g.drones) if (d.hull) {
      const windup = Math.max(0, 1 - d.reload * 1.6)
      a.copy(d.at).setLength(d.at.length() - 0.075)
      lights.glow(a, 0.05 + windup * 0.16, pink, 0.3 + windup * 2)
    }
    for (const f of g.fighters) {
      if (!f.hull) continue
      const { at, attitude, radius, crippled } = f, charge = Math.max(0, 1 - f.reload / 0.75)
      if (charge) lights.glow(f.muzzle(a), radius * (0.08 + charge * 0.36), pink, 0.3 + charge * 2.6)
      for (const sign of [-1, 1]) {
        // A crippled drive coughs.
        const power = crippled ? 0.25 + 0.75 * +(chance(Math.floor(g.time * 11), sign) > 0.45) : 1
        a.copy(SHRIKE.engine)
        a.x *= sign
        a.multiplyScalar(radius).applyQuaternion(attitude).add(at)
        b.set(0, 0, -radius * (0.35 + 0.9 * f.thrust + 0.05 * Math.sin(g.time * 38 + sign)) * power).applyQuaternion(attitude).add(a)
        lights.jet(a, b, 0.09 * radius, blue, 1.9 * power, 0.17 * radius)
        lights.glow(a, 0.2 * radius, blue, 1.7 * power)
      }
      // Propellant boils out of a holed hull and freezes into a glittering jet.
      if (f.hull < SHRIKE.hull * 0.6) {
        side.copy(f.leak).applyQuaternion(attitude)
        const rate = 1 - f.hull / SHRIKE.hull
        a.copy(at).addScaledVector(side, radius * 0.24)
        for (let i = 0; i < 5; i++) {
          const t = (g.time * 1.3 + i / 5) % 1
          b.copy(a).addScaledVector(side, radius * 2.4 * t)
          b.x += radius * 0.4 * t * (chance(i, 1) - 0.5)
          b.y += radius * 0.4 * t * (chance(i, 2) - 0.5)
          lights.glow(b, radius * (0.08 + 0.38 * t), smoke, rate * 1.1 * (1 - t))
        }
      }
    }
  }

  private laser(ship: Ship, rig: Rig) {
    const { lights } = this, { beam, time, burning } = ship.weapons, km = rig.localKm, range = beam.length()
    const spot = Math.min(0.02 + range * 0.0016, 0.12)
    for (const sign of [-1, 1]) {
      const bank = banks[ship.name]
      this.mount(ship, rig, a.set(sign * bank.x, bank.y, bank.z), sign, port)
      lights.beam(port, beam, 0.012 * km, lime, 1.25 + 0.12 * Math.sin(time * 71), spot * 0.6)
      lights.glow(port, km * 0.07, lime, 0.9)
    }
    if (range > 79.9) return
    const shielded = !!burning && 'shield' in burning && burning.shield > 0
    const near = Math.min(1, range / 1.2)
    lights.glow(beam, spot * 2.2 * near, shielded ? blue : white, 1.5 + 0.3 * Math.sin(time * 93))
    if (shielded) return
    lights.glow(beam, spot * 5 * near, hot, 0.75)
    // Metal boils off along the beam and throws molten drops around it.
    side.copy(beam).normalize().negate()
    a.copy(beam).addScaledVector(side, spot * 7 * near)
    lights.jet(beam, a, spot * 0.5 * near, hot, 1.2, spot * 2.4 * near)
    for (let i = 0; i < 14; i++) {
      const clock = time * (1.6 + chance(i, 3)) + chance(i, 4), t = clock % 1, k = i + 31 * Math.floor(clock)
      end.set(chance(k, 5) - 0.5, chance(k, 6) - 0.5, chance(k, 7) - 0.5).normalize().addScaledVector(side, 0.55).multiplyScalar(spot * 11 * near * (0.4 + chance(k, 8)))
      a.copy(beam).addScaledVector(end, t)
      b.copy(beam).addScaledVector(end, Math.max(0, t - 0.16))
      lights.streak(b, a, spot * 0.05, hot, 1.7 * (1 - t))
    }
  }

  /** A sheet of plasma follows the slug out of the rails, and the rails keep glowing. */
  private muzzle(ship: Ship, rig: Rig) {
    const { lights } = this, g = ship.weapons, km = rig.localKm * (ship.external ? 1 : 0.45)
    if (g.selected !== 'Railgun' || !g.slugs) return
    const sign = (g.slugs - 1) % 2 ? 1 : -1, t = 1 - g.recoil / 0.9
    this.barrel(ship, rig, sign)
    side.set(0, 0, -1).applyQuaternion(ship.attitude)
    lights.glow(port, km * (0.05 + 0.24 * (1 - t) ** 3), arc, 2.6 * (1 - t) ** 2 + 0.3 * (1 - t))
    if (t > 0.75) return
    const u = t / 0.75
    a.copy(port).addScaledVector(side, km * (0.08 + 0.5 * u))
    lights.plasma(a, km * (0.12 + 0.5 * u), 0.1 + 0.88 * u, g.slugs * 1.7, arc, 1.5)
    for (let i = 0; i < 7; i++) {
      end.set(chance(i, g.slugs) - 0.5, chance(i, g.slugs + 9) - 0.5, 0).multiplyScalar(0.75).applyQuaternion(ship.attitude).addScaledVector(side, 1).multiplyScalar(km * (0.6 + 0.9 * chance(i, 2)))
      a.copy(port).addScaledVector(end, u)
      b.copy(port).addScaledVector(end, u * 0.55)
      lights.streak(b, a, km * 0.008, arc, 1.7 * (1 - u))
    }
  }

  private slug(ship: Ship, rig: Rig, { at, velocity, age = 0, port: tube = 0 }: Bolt) {
    if (!age) return
    const { lights } = this, { motion } = ship.weapons
    this.barrel(ship, rig, tube ? 1 : -1)
    // It leaves a barrel beside the bow and closes on the line of fire.
    side.subVectors(velocity, motion)
    a.copy(at).addScaledVector(port, Math.max(0, 1 - age * 5))
    b.copy(a).addScaledVector(side, -Math.min(age, 0.022))
    const far = Math.min(0.02, 0.004 + at.length() * 0.0012)
    lights.streak(b, a, far * 0.2, ember, 1.3, far)
    b.copy(a).addScaledVector(side, -Math.min(age, 0.007))
    lights.streak(b, a, far * 0.4, white, 1.7, far * 0.8)
    lights.glow(a, far * 3, hot, 0.9)
  }

  /** A drone fires three rounds in a string. */
  private tracer({ at, velocity }: Bolt) {
    const range = at.length(), width = Math.min(0.03, range * 0.011)
    for (let i = 0; i < 3; i++) {
      a.copy(at).addScaledVector(velocity, i * 0.045)
      b.copy(a).addScaledVector(velocity, -0.026)
      this.lights.streak(b, a, width * 0.3, pink, 1.1, width)
    }
    this.lights.glow(at, Math.min(0.09, range * 0.06), pink, 0.8)
  }

  private missile(ship: Ship, rig: Rig, bolt: Bolt, time: number) {
    const { at, velocity, heading, age = 0, kind } = bolt, { lights } = this, hostile = kind === 'Enemy rocket', range = at.length()
    if (range < 0.001 && hostile) return
    side.copy(heading ?? velocity).normalize()
    a.copy(at)
    if (!hostile) {
      const tube = tubes[bolt.port ?? 0]!, near = Math.max(0, 1 - age / 0.32)
      this.mount(ship, rig, tube, Math.sign(tube.x), port)
      // Cold gas pushes it down and clear of the hull before the motor lights.
      lift.set(0, -1, 0).applyQuaternion(ship.attitude)
      a.addScaledVector(port, near * near).addScaledVector(lift, 0.03 * Math.min(1, age * 8) * near)
    }
    this.airframes.draw(a, side, hostile, this.eye)
    const size = Math.max(0.014, this.eye.distanceTo(a) * 0.017)
    if (!hostile && !bolt.wake) {
      lights.glow(a, size * 0.5, smoke, 1.4 * Math.max(0, 1 - age * 6))
      return
    }
    if (!hostile && ship.weapons.wakes.every(w => w !== bolt.wake || w.fade < 0.97)) return
    // In a vacuum the exhaust fans out as soon as it leaves the nozzle.
    a.addScaledVector(side, -size * 0.42)
    const points = bolt.wake?.points, tail = points?.at(-1)
    if (points && tail && points.length > 1) lights.trail(tail, a, 0.007, 0.007, side, side, hostile ? pink : smoke, (hostile ? 0.1 : 0.9) * Math.min(1, points.length / 5))
    const flicker = 0.92 + 0.08 * Math.sin(time * 113 + range * 7)
    b.copy(a).addScaledVector(side, -size * 3.4 * flicker)
    lights.jet(a, b, size * 0.09, hostile ? pink : exhaust, 2.6, size * 0.7)
    b.copy(a).addScaledVector(side, -size * 1.1)
    lights.streak(a, b, size * 0.07, white, 1.5, size * 0.1)
    lights.glow(a, size * 0.85, hostile ? pink : hot, 1.7 * flicker)
  }

  private wake(points: readonly Vector3[], fade: number, hostile: boolean) {
    const last = points.length - 1, width = (i: number) => 0.007 + 0.024 * (last - i) / 13
    const run = (i: number, out: Vector3) => out.subVectors(points[Math.min(last, i + 1)]!, points[Math.max(0, i - 1)]!).normalize()
    for (let i = 1; i <= last; i++) {
      const old = (last - i) / 13
      this.lights.trail(points[i - 1]!, points[i]!, width(i - 1), width(i), run(i - 1, a), run(i, b), hostile ? pink : smoke, (hostile ? 0.1 : 0.9) * fade * (1 - old) ** 1.7 * Math.min(1, i / 5))
    }
  }

  /** Straight streaks at a steady pace. Nothing slows them down, they only cool. */
  private sparks(f: Flash, count: number, pace: number, spread: number, width: number, tint = hot) {
    const t = f.age / f.duration
    for (let i = 0; i < count; i++) {
      const k = i + f.size * 91
      const z = 2 * chance(k, 1) - 1, phi = 6.283 * chance(k, 2), r = Math.sqrt(1 - z * z)
      end.set(r * Math.cos(phi), r * Math.sin(phi), z)
      if (f.spray.lengthSq()) end.multiplyScalar(spread).add(f.spray).normalize()
      end.multiplyScalar(f.size * pace * (0.35 + 0.9 * chance(k, 3)))
      const life = 0.45 + 0.55 * chance(k, 4), u = t / life
      if (u >= 1) continue
      a.copy(f.at).addScaledVector(end, t)
      b.copy(f.at).addScaledVector(end, Math.max(0, t - 0.07 - 0.05 * u))
      this.lights.streak(b, a, width * f.size * (1 - 0.6 * u), tone.copy(tint).lerp(ember, u), 1.9 * (1 - u))
    }
  }

  private flash(f: Flash) {
    const { lights } = this, t = f.age / f.duration, { at, size } = f, seed = (size * 57.3 + f.duration) % 9
    if (f.kind === 'Shield') return lights.glow(at, size * (1.1 + t), blue, 2.2 * (1 - t) ** 2)
    if (f.kind === 'Impact') {
      lights.glow(at, size * (1.9 - t), white, 3.2 * Math.max(0, 1 - t * 3.4) ** 2)
      a.copy(at).addScaledVector(f.spray, size * 1.7 * t)
      lights.fire(a, size * (0.7 + 2.1 * t), 0.1 + 0.9 * t, seed)
      return this.sparks(f, 14, 13, 0.75, 0.05)
    }
    // Close by, the flash stays a bright patch. A white-out would be unpleasant in a headset.
    const blast = f.kind === 'Detonation', range = this.eye.distanceTo(at), near = Math.min(1, range / (size * 12))
    lights.glow(at, Math.min(size * (blast ? 4.2 : 6), range * 0.42), white, (1.6 + 3.9 * near) * Math.max(0, 1 - f.age / 0.13) ** 2)
    lights.glow(at, Math.min(size * (2.4 + 3 * t), range * 0.6), hot, (0.4 + 0.7 * near) * (1 - t) ** 3)
    lights.fire(at, size * (0.6 + (blast ? 2.5 : 3.6) * t ** 0.8), t, seed)
    if (!blast) {
      // Tanks go one after another along the hull.
      for (let i = 0; i < 4; i++) {
        const late = 0.06 + i * 0.09, u = (t - late) / 0.55
        this.tank.set(chance(i, seed) - 0.5, chance(i, seed + 3) - 0.5, chance(i, seed + 7) - 0.5).multiplyScalar(size * (2 + 2 * t)).add(at)
        lights.fire(this.tank, size * (0.35 + 1.5 * Math.max(0, u)), u, seed + i * 2.1)
        lights.glow(this.tank, Math.min(size * 1.5, range * 0.2), white, u > 0 ? (0.6 + 1.8 * near) * Math.max(0, 1 - u * 5) : 0)
      }
    }
    this.sparks(f, blast ? 26 : 34, blast ? 9 : 11, 1, 0.022)
  }
}
