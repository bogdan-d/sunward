import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Mesh, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { paint } from './paint.ts'

const shadow = 0x182637, graphite = 0x394857, steel = 0x728396, pearl = 0xc3cbd2, bronze = 0xae6332
const ice = 0x48ceff, ember = 0xff9942, white = 0xfff0ce

/** Bake the plates, ribs and running lights together. Each view costs one draw per eye. */
function parts() {
  const pieces: BufferGeometry[] = []
  function add(g: BufferGeometry, tint: number) {
    const light = tint === ice || tint === ember || tint === white
    const c = new Color(tint).multiplyScalar(light ? 1.65 : 1)
    const n = g.getAttribute('position').count
    const color = new BufferAttribute(new Float32Array(4 * n), 4)
    for (let i = 0; i < n; i++) color.setXYZW(i, c.r, c.g, c.b, light ? 1 : 0)
    g.setAttribute('tint', color)
    pieces.push(g)
  }
  const box = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, pitch = 0, yaw = 0) =>
    add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).rotateY(yaw).translate(x, y, z), c)
  const oval = (c: number, x: number, y: number, z: number, w: number, h: number, d: number) =>
    add(new SphereGeometry(1, 32, 16).scale(w, h, d).translate(x, y, z), c)
  const mesh = (exterior: boolean) => new Mesh(mergeGeometries(pieces), paint({
    uniforms: { sun: { value: new Vector3() }, exterior: { value: exterior }, power: { value: 0 } },
    vertexShader: `
      attribute vec4 tint;
      varying vec4 coat;
      varying vec3 at, n;
      void main() {
        at = position;
        n = normal;
        coat = tint;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec4 coat;
      varying vec3 at, n;
      uniform vec3 sun;
      uniform bool exterior;
      uniform float power;
      void main() {
        vec3 N = normalize(n);
        float key = max(0., dot(N, sun));
        float fill = dot(N, vec3(-0.45,0.68,0.5)) * .5 + .5;
        vec3 light = vec3(.46,.69,1.) * (.08 + .52 * fill) + vec3(1.,.86,.68) * key;
        float gloss = pow(max(0., dot(N, normalize(sun + vec3(0.,0.,1.)))), 24.);
        vec3 hull = coat.rgb * light + vec3(.22) * gloss;
        if (exterior && abs(n.y) > .25) {
          vec2 p = (at.xz + vec2(0.,.71)) * vec2(1.,1.14);
          vec2 tile = vec2(length(p)*21., atan(p.y,p.x)*15.2789);
          vec2 band = abs(fract(tile)-.5);
          vec2 line = smoothstep(vec2(.47)-fwidth(tile)*.4,vec2(.5),band);
          float panel = fract(sin(dot(floor(tile), vec2(43.,67.)))*934.8);
          hull *= .92 + .16 * panel - .27 * max(line.x,line.y);
        }
        if (!exterior) {
          float wash = exp(-14. * abs(at.y+.42)) + .5 * exp(-24. * abs(abs(at.x)+.4*at.y-1.05));
          hull += wash * vec3(.006,.036,.059);
          hull *= .72 + .26 * smoothstep(-1.,.4,at.y);
        }
        vec3 lamp = coat.rgb;
        if (exterior && at.z > 1.7) lamp *= 1. + power * 5.;
        gl_FragColor = vec4(mix(hull,lamp,coat.a),1.);
      }`,
  }))
  return { add, box, oval, mesh }
}

/** Asteria, a survey cruiser with a terraced forward deck and split drive booms. Bow points down −Z. */
export function cruiser() {
  const { add, box, oval, mesh } = parts()
  const deck = (c: number, r: number, y: number, h: number) =>
    add(new CylinderGeometry(r * 0.96, r, h, 80).scale(1, 1, 0.88).translate(0, y, -0.71), c)
  deck(steel, 0.98, 0, 0.102)
  deck(shadow, 0.991, 0.028, 0.045)
  deck(pearl, 1, 0.068, 0.041)
  oval(pearl, 0, 0.076, -0.71, 0.955, 0.099, 0.836)
  for (const [radius, height, color] of [[0.88, 0.116, graphite], [0.83, 0.126, bronze], [0.58, 0.154, steel], [0.3, 0.178, shadow]] as const) {
    add(new TorusGeometry(radius, 0.008, 6, 80).rotateX(Math.PI / 2).scale(1, 1, 0.88).translate(0, height, -0.71), color)
  }
  deck(steel, 0.29, 0.185, 0.04)
  deck(graphite, 0.215, 0.22, 0.037)
  deck(ice, 0.19, 0.239, 0.012)
  oval(pearl, 0, 0.24, -0.71, 0.203, 0.062, 0.16)
  for (let i = 0; i < 96; i++) {
    if (i % 6 === 0) continue
    const a = i * Math.PI / 48
    box(i % 4 ? white : ice, 0.978 * Math.sin(a), 0.024, -0.71 + 0.858 * Math.cos(a), 0.026, 0.012, 0.014, 0, 0, a)
  }
  oval(graphite, 0, -0.095, 0.31, 0.29, 0.22, 1.05)
  oval(pearl, 0, -0.04, 0.3, 0.245, 0.235, 0.97)
  oval(steel, 0, 0.115, 0.11, 0.145, 0.1, 0.66)
  box(bronze, 0, 0.213, 0.12, 0.076, 0.007, 0.42)
  for (const side of [-1, 1]) {
    const x = 0.88 * side
    for (const [w, y, tint] of [[0.98, 0.005, graphite], [0.95, 0.044, pearl], [0.84, 0.081, bronze]] as const)
      box(tint, side * 0.47, y, 0.68, w, 0.065, tint === bronze ? 0.05 : 0.255, side * 0.36, 0, -side * 0.34)
    oval(steel, x, 0.25, 0.825, 0.151, 0.15, 0.952)
    oval(shadow, x, 0.25, 0.89, 0.157, 0.118, 0.89)
    oval(pearl, x, 0.307, 0.78, 0.144, 0.114, 0.861)
    oval(ember, x, 0.26, 0.018, 0.107, 0.101, 0.188)
    for (const offset of [-1, 1]) {
      box(graphite, x + offset * 0.118, 0.253, 0.897, 0.066, 0.055, 1.02)
      box(ice, x + offset * 0.147, 0.257, 0.897, 0.022, 0.032, 0.92)
      box(graphite, x + offset * 0.096, 0.332, 0.93, 0.035, 0.042, 1.27)
    }
    for (let i = 0; i < 9; i++) box(graphite, x, 0.416 - 0.0016 * (i - 3) ** 2, 0.59 + i * 0.074, 0.117, 0.019, 0.039)
    for (const [r, z, c] of [[0.131, 1.56, graphite], [0.125, 1.63, steel], [0.102, 1.699, shadow], [0.084, 1.753, ice], [0.057, 1.788, white]] as const)
      add(new CylinderGeometry(r, r, 0.084, 24).rotateX(Math.PI / 2).translate(x, 0.25, z), c)
    box(ember, side * 0.147, 0.045, 1.087, 0.104, 0.03, 0.073)
    for (let i = 0; i < 5; i++) box(ice, side * 0.17, 0.142, 0.29 + 0.069 * i, 0.032, 0.012, 0.027)
  }
  return mesh(true)
}

/** The helm is built around a seated pilot, in metres. Leave the sides clear for the two XR panels. */
export function bridge() {
  const { box, mesh } = parts()
  box(shadow, 0, -0.89, -1.25, 3.8, 0.69, 0.135, 0, 0.37)
  box(graphite, 0, -0.56, -1.087, 2.26, 0.33, 0.08, 0, 0.37)
  box(graphite, 0, -0.834, -0.993, 1.83, 0.234, 0.227)
  box(shadow, 0, -0.813, -0.856, 1.73, 0.13, 0.057)
  box(steel, 0, -0.735, -0.844, 1.78, 0.009, 0.031)
  for (let i = -17; i <= 17; i++)
    box(i % 9 === 0 ? ice : graphite, i * 0.048, -0.817, -0.823, 0.022, 0.078, 0.01, 0.37)
  box(shadow, 0, -0.557, -1.066, 2.18, 0.31, 0.08, 0, 0.37)
  box(steel, 0, -0.407, -1.127, 2.13, 0.008, 0.05)
  box(ice, 0, -0.405, -1.104, 0.26, 0.004, 0.009)
  box(shadow, 0, 0.77, -0.88, 3.7, 0.34, 0.3)
  box(graphite, 0, 0.619, -1.006, 2.04, 0.09, 0.12)
  box(bronze, 0, 0.58, -0.94, 0.54, 0.005, 0.016)
  box(shadow, 0, 0.94, 0.16, 3.75, 0.09, 2.35)
  box(graphite, 0, -1.13, 0, 3.6, 0.1, 2.6)
  box(shadow, 0, -0.06, 1.36, 3.62, 2.21, 0.18)
  for (const side of [-1, 1]) {
    const rib = (c: number, x: number, z: number, w: number, d: number) =>
      box(c, side * x, 0.12, z, w, 1.34, d, side * 0.395)
    rib(graphite, 1.11, -1.06, 0.126, 0.17)
    rib(shadow, 1.075, -0.965, 0.079, 0.061)
    rib(steel, 1.014, -1.095, 0.021, 0.092)
    rib(ice, 1.005, -1.054, 0.004, 0.012)
    rib(bronze, 1.112, -0.935, 0.008, 0.017)
    box(graphite, side * 0.885, 0.584, -1.012, 0.56, 0.122, 0.196, -side * 0.33)
    box(shadow, side * 0.885, 0.571, -0.959, 0.53, 0.09, 0.107, -side * 0.33)
    box(steel, side * 0.91, 0.511, -1.075, 0.51, 0.012, 0.04, -side * 0.33)
    for (let i = 0; i < 7; i++)
      box(i === 0 ? ember : steel, side * (0.742 + 0.031 * i), 0.605 - i * 0.011, -0.9, 0.017, 0.015, 0.013, -side * 0.33)
    box(shadow, 1.57 * side, -0.74, -0.34, 0.46, 0.8, 2.48)
    box(graphite, 1.26 * side, -0.408, -1.318, 0.52, 0.135, 0.51, 0, 0, side * 0.46)
    box(shadow, 1.24 * side, -0.362, -1.33, 0.45, 0.08, 0.37, 0, 0, side * 0.46)
    for (let i = 0; i < 7; i++)
      box(i < 2 ? ice : steel, side * (1.102 + i * 0.045), -0.317, -1.26 - i * 0.023, 0.024, 0.012, 0.19, 0, 0, side * 0.46)
    for (let i = 0; i < 4; i++) {
      const z = i * 0.43 - 0.92
      box(graphite, 1.31 * side, -0.605, z, 0.11, 0.416, 0.41)
      box(shadow, 1.248 * side, -0.598, z, 0.024, 0.306, 0.334)
      for (let j = 0; j < 5; j++) box(j === i ? ember : steel, 1.232 * side, -0.487, z - 0.128 + j * 0.055, 0.012, 0.022, 0.041)
    }
    box(steel, 1.335 * side, -0.351, -0.34, 0.05, 0.07, 2.48)
    box(ice, 1.321 * side, -0.34, -0.34, 0.016, 0.007, 2.48)
    box(graphite, 1.58 * side, 0.18, 0.58, 0.17, 1.52, 0.25)
    box(steel, 1.49 * side, 0.18, 0.57, 0.024, 1.52, 0.14)
    box(shadow, 0.8 * side, 0.07, 1.22, 0.95, 1.98, 0.16)
    box(ice, 0.28 * side, 0.07, 1.23, 0.008, 1.69, 0.022)
    box(graphite, 0.79 * side, -0.47, -1.11, 0.7, 0.12, 0.15, side * 0.074)
    for (let i = 0; i < 13; i++)
      box(i < 4 ? ember : steel, side * (0.544 + 0.038 * i), -0.404 + i * 0.0028, -1.093, 0.024, 0.01, 0.04)
  }
  return mesh(false)
}
