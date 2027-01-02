import { BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, type IUniform, Vector3 } from 'three'
import type { Made } from '../sim/creation.ts'
import { paint } from './paint.ts'
import { QUEST } from './headset.ts'
import lamps from './glsl/lamps.glsl?raw'

/** How many a patch of ground can carry. */
export const GROVE = 2 * 27 ** 2
const V = new Vector3(), A = new Vector3(), B = new Vector3(), N = new Vector3()

/** One plant a metre high, for a whole world. `form` picks its build, from parasols to corals, and bends the details. */
function grow(form: number) {
  const position: number[] = [], normal: number[] = [], part: number[] = [], sides = QUEST ? 4 : 6, which = Math.floor(form * 6), bend = form * 6 % 1
  const tri = (a: Vector3, b: Vector3, c: Vector3, leaf: number, n?: (p: Vector3) => Vector3) => {
    const flat = N.subVectors(b, a).cross(A.subVectors(c, a)).normalize().clone()
    for (const p of [a, b, c]) {
      position.push(p.x, p.y, p.z)
      normal.push(...(n ? n(p) : flat).toArray())
      part.push(leaf)
    }
  }
  const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3, leaf: number, n?: (p: Vector3) => Vector3) => { tri(a, b, c, leaf, n); tri(a, c, d, leaf, n) }
  /** A tube from one point to another. */
  const tube = (from: Vector3, to: Vector3, r0: number, r1: number, leaf = 0, count = sides) => {
    const way = V.subVectors(to, from).normalize(), u = new Vector3(Math.abs(way.y) > 0.9 ? 1 : 0, Math.abs(way.y) > 0.9 ? 0 : 1, 0).cross(way).normalize(), w = u.clone().cross(way)
    const ring = (c: Vector3, r: number, i: number) => c.clone().addScaledVector(u, r * Math.cos(i / count * 2 * Math.PI)).addScaledVector(w, r * Math.sin(i / count * 2 * Math.PI))
    for (let i = 0; i < count; i++) quad(ring(from, r0, i + 1), ring(from, r0, i), ring(to, r1, i), ring(to, r1, i + 1), leaf, (p) => B.subVectors(p, from).addScaledVector(way, -B.dot(way)).normalize())
  }
  /** A shape turned on a lathe, from [radius, height] to [radius, height]. */
  const turned = (profile: readonly (readonly [number, number])[], leaf: number, count = sides + 2, at = new Vector3()) => {
    const p = (k: number, i: number) => { const [r, y] = profile[k]!, a = i / count * 2 * Math.PI; return new Vector3(r * Math.cos(a), y, r * Math.sin(a)).add(at) }
    for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i < count; i++) quad(p(k, i + 1), p(k, i), p(k + 1, i), p(k + 1, i + 1), leaf)
  }
  const foot = new Vector3(), up = (y: number, x = 0, z = 0) => new Vector3(x, y, z)
  if (which === 0) { // parasols
    tube(foot, up(0.86), 0.035, 0.022)
    turned([[0.02, 0.70], [0.42, 0.80 + 0.06 * bend], [0.52, 0.84], [0.34, 0.95], [0.001, 1]], 1)
  } else if (which === 1) { // spires
    tube(foot, up(0.3), 0.045, 0.035)
    for (let i = 0; i < 4; i++) { const y = 0.16 + i * 0.2, r = (0.34 - i * 0.07) * (0.7 + 0.6 * bend); turned([[r, y], [0.02, y + 0.33]], 1) }
  } else if (which === 2) { // fronds
    for (let i = 0; i < (QUEST ? 7 : 10); i++) {
      const a = i * 2.4 + bend, c = Math.cos(a), s = Math.sin(a), long = 0.5 + 0.35 * ((i * 0.618) % 1)
      const at = (t: number, side: number) => up(Math.sin(t * (1.9 + bend)) * 0.85 * long / 0.7, c * long * t - s * side * 0.09 * Math.sin(Math.PI * (0.12 + 0.88 * t)), s * long * t + c * side * 0.09 * Math.sin(Math.PI * (0.12 + 0.88 * t)))
      for (let k = 0; k < 4; k++) quad(at(k / 4, -1), at(k / 4, 1), at((k + 1) / 4, 1), at((k + 1) / 4, -1), 0.35 + 0.65 * k / 3)
    }
  } else if (which === 3) { // balloons on stalks
    for (let i = 0; i < 4; i++) {
      const a = i * 2.1 + bend * 3, top = up(0.45 + 0.17 * i, 0.3 * Math.cos(a) * (1 - i * 0.2), 0.3 * Math.sin(a) * (1 - i * 0.2)), r = 0.11 + 0.05 * ((i + bend) % 1.5)
      tube(up(0, 0.02 * Math.cos(a), 0.02 * Math.sin(a)), top, 0.022, 0.012, 0, 3)
      turned([[0.001, -r], [r * 0.85, -r * 0.5], [r, 0.15 * r], [r * 0.6, r * 0.85], [0.001, r]], 1, sides + 1, top)
    }
  } else if (which === 4) { // corals
    const branch = (from: Vector3, way: Vector3, long: number, r: number, left: number) => {
      const to = from.clone().addScaledVector(way, long)
      tube(from, to, r, r * 0.62, 1 - left / 3, 4)
      if (left) for (let i = 0; i < (left === 3 ? 3 : 2); i++) { const a = i * (left === 3 ? 2.1 : 3.14) + left * 1.1 + bend * 2; branch(to, way.clone().multiplyScalar(0.8).add(new Vector3(Math.cos(a) * 0.6, 0.15, Math.sin(a) * 0.6)).normalize(), long * 0.76, r * 0.62, left - 1) }
    }
    branch(foot, up(1), 0.34, 0.05, QUEST ? 2 : 3)
  } else { // sails
    for (const [turn, high] of [[0, 1], [1.9, 0.72], [4.1, 0.55]] as const) {
      const at = (t: number, s: number) => up(high * t, 0.42 * high * s * Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.95)) + 0.1 * t * bend, 0.16 * (1 - s * s) * Math.sin(t * 3)).applyAxisAngle(up(1), turn)
      for (let k = 0; k < 4; k++) for (let j = -1; j < 1; j++) quad(at(k / 4, j), at(k / 4, j + 1), at((k + 1) / 4, j + 1), at((k + 1) / 4, j), 0.25 + 0.75 * k / 3)
    }
  }
  return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(position), 3)).setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3)).setAttribute('aPart', new BufferAttribute(new Float32Array(part), 1))
}

/** What grows on a living world, in the colours that its light calls for. */
export function plants(uniforms: Record<string, IUniform>) {
  const leaf = { value: new Color() }, stem = { value: new Color() }, glow = uniforms.uGlow!
  const mesh = new InstancedMesh(grow(0), paint({
    uniforms: { ...uniforms, uLeaf: leaf, uStem: stem, uGlow: glow },
    vertexShader: `
      attribute float aPart;
      uniform vec3 uShip;
      uniform float uTime, uStorm;
      varying vec3 vPoint, vNormal;
      varying vec2 vPart;
      varying float vHigh;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vec3 base = instanceMatrix[3].xyz;
        float seed = fract(dot(normalize(instanceMatrix[0].xyz), vec3(37., 71., 131.)) * 9.), tall = length(instanceMatrix[1].xyz);
        // They lie flat under the ship, and bow to the wind.
        float clear = smoothstep(.020, .034, distance(base, uShip));
        vec3 p = position;
        float sway = (.02 + .07 * uStorm) * p.y * p.y;
        p.x += sway * (sin(uTime * 1.3 + seed * 6.3) + .5 * sin(uTime * 3.1 + seed * 17. + p.y * 4.));
        p.z += sway * .6 * cos(uTime * 1.1 + seed * 9.);
        p.y *= max(.02, clear);
        vPoint = (instanceMatrix * vec4(p, 1.)).xyz;
        vNormal = mat3(instanceMatrix) * normal / tall;
        vPart = vec2(aPart, seed);
        vHigh = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint, 1.);
      }`,
    fragmentShader: lamps + `
      uniform vec3 uSun, uLight, uLeaf, uStem, uAnchor, uHaze, uViewer, uGlow;
      uniform float uFog, uAir;
      varying vec3 vPoint, vNormal;
      varying vec2 vPart;
      varying float vHigh;
      varying vec3 vLocal;
      void main() {
        vec3 n = normalize(vNormal), view = normalize(vPoint - uViewer);
        if (dot(n, view) > 0.) n = -n;
        float day = smoothstep(-.04, .025, dot(normalize(uAnchor), uSun)), lit = dot(n, uSun);
        vec3 color = mix(uStem * .8, uLeaf * (.55 + .6 * vPart.y), vPart.x);
        // Darker below, and no two patches quite the same
        color *= (.55 + .5 * vHigh) * (.86 + .28 * step(.5, fract(dot(floor(vLocal * 7. + vPart.y * 5.), vec3(.37, .61, .23)))));
        // Leaves let some of the light through.
        float direct = max(lit, 0.) + vPart.x * (.30 * max(-lit, 0.) + .12);
        vec3 ambient = vec3(.04, .055, .08) + .26 * uHaze * uAir;
        color *= ambient + uLight * direct * day + lamps(vPoint, n);
        color += uGlow * vPart.x * (.15 + .6 * vPart.y) * vHigh * (1. - smoothstep(-.14, .06, dot(normalize(uAnchor), uSun)));
        gl_FragColor = vec4(mix(color, uHaze, 1. - exp(-uFog * distance(vPoint, uViewer))), 1.);
      }`,
    side: DoubleSide,
  }), GROVE)
  mesh.frustumCulled = false
  mesh.visible = false
  let form = 0
  return {
    mesh,
    update(data: Float32Array | undefined, made?: Made) {
      mesh.visible = !!data?.length && !!made?.plants
      if (!mesh.visible) return
      if (made!.plants!.form !== form) {
        mesh.geometry.dispose()
        mesh.geometry = grow(form = made!.plants!.form)
      }
      leaf.value.set(made!.plants!.leaf)
      stem.value.set(made!.plants!.stem)
      mesh.count = Math.min(GROVE, data!.length / 16)
      mesh.instanceMatrix.array.set(data!.subarray(0, 16 * GROVE))
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}
