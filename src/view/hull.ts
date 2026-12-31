import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, Matrix4, Mesh, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Surface } from '../sim/surface.ts'
import { STAND } from '../sim/surface.ts'
import { additive, paint } from './paint.ts'
import lamps from './glsl/lamps.glsl?raw'

const ink = 0x0d1523, pad = 0x283646, bronzeEdge = 0xdd9c5d
const shadow = 0x182637, graphite = 0x394857, steel = 0x728396, pearl = 0xc3cbd2, bronze = 0xae6332
const ice = 0x48ceff, ember = 0xff9942, white = 0xfff0ce
const lens = 0x1c5a4e, beam = 0xd7f0ff, flood = 0xfff3cf
const vane = 0x647987, annunciator = 0xffad48, heatSink = 0x3fe3ff

/** Bake the plates, ribs and running lights together. Each view costs one draw per eye. */
export function parts() {
  const pieces: BufferGeometry[] = []
  function add(g: BufferGeometry, tint: number) {
    // The fourth tint component tags the finish. Negative values are unlit by the lamp circuit.
    const finish = tint === vane ? -1 : tint === pad ? -2 : tint === annunciator ? 4 : tint === heatSink ? 5 :
      tint === beam ? 2 : tint === flood ? 3 : tint === ice || tint === ember || tint === white ? 1 : 0
    const c = new Color(tint).multiplyScalar(finish > 0 ? 1.65 : 1)
    const n = g.getAttribute('position').count
    const color = new BufferAttribute(new Float32Array(4 * n), 4)
    for (let i = 0; i < n; i++) color.setXYZW(i, c.r, c.g, c.b, finish)
    g.setAttribute('tint', color)
    pieces.push(g)
  }
  const box = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, pitch = 0, yaw = 0) =>
    add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).rotateY(yaw).translate(x, y, z), c)
  const oval = (c: number, x: number, y: number, z: number, w: number, h: number, d: number) =>
    add(new SphereGeometry(1, 32, 16).scale(w, h, d).translate(x, y, z), c)
  const geometry = () => mergeGeometries(pieces)
  /** The same, with the middle of every piece and a random number on its vertices, for a hull that can come apart. */
  function loose() {
    for (const [i, g] of pieces.entries()) {
      g.computeBoundingSphere()
      const { x, y, z } = g.boundingSphere!.center, n = g.getAttribute('position').count, part = new BufferAttribute(new Float32Array(4 * n), 4)
      for (let k = 0; k < n; k++) part.setXYZW(k, x, y, z, (i * .618034 + .13) % 1)
      g.setAttribute('part', part)
    }
    return geometry()
  }
  const mesh = (exterior: boolean) => new Mesh(geometry(), paint({
    uniforms: {
      sun: { value: new Vector3() }, tintSun: { value: new Color() }, exterior: { value: exterior },
      power: { value: 0 }, time: { value: 0 }, alert: { value: 0 }, metres: { value: 17.5 },
      shutters: { value: 0 }, ripple: { value: 1 },
      headlights: { value: false }, landingLights: { value: false },
    },
    vertexShader: `
      attribute vec4 tint;
      uniform float shutters;
      varying vec4 coat;
      varying vec3 at, n;
      varying vec2 trim;
      void main() {
        at = position;
        n = normal;
        coat = tint;
        trim = uv;
        if (tint.w == -1.) {
          // Both banks of air vanes hinge on the same axis above the instrument strip.
          float a = shutters * 1.14;
          mat2 pivot = mat2(cos(a), sin(a), -sin(a), cos(a));
          vec2 axle = vec2(-.406,-1.041);
          at.yz = axle + pivot * (at.yz - axle);
          n.yz = pivot * n.yz;
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.);
      }`,
    fragmentShader: lamps + `
      varying vec4 coat;
      varying vec3 at, n;
      varying vec2 trim;
      uniform vec3 sun, tintSun;
      uniform bool exterior, headlights, landingLights;
      uniform float power, time, alert, metres, shutters, ripple;
      void main() {
        vec3 N = normalize(n);
        float key = max(0., dot(N, sun));
        float fill = dot(N, vec3(-0.45,0.68,0.5)) * .5 + .5;
        vec3 light = vec3(.46,.69,1.) * (.08 + .52 * fill) + vec3(1.,.86,.68) * key * tintSun;
        if (exterior && uFlashlight) light += flashlight(at*metres, N);
        float gloss = pow(max(0., dot(N, normalize(sun + vec3(0.,0.,1.)))), 24.);
        vec3 hull = coat.rgb * light + .18 * tintSun * gloss;
        if (exterior && abs(n.y) > .25) {
          vec2 p = (at.xz + vec2(0.,.71)) * vec2(1.,1.14);
          vec2 tile = vec2(length(p)*21., atan(p.y,p.x)*15.2789);
          vec2 band = abs(fract(tile)-.5);
          vec2 line = smoothstep(vec2(.47)-fwidth(tile)*.4,vec2(.5),band);
          float panel = fract(sin(dot(floor(tile), vec2(43.,67.)))*934.8);
          hull *= .92 + .16 * panel - .27 * max(line.x,line.y);
        }
        vec3 lamp = coat.rgb;
        if (!exterior) {
          vec2 edge = min(trim, 1.-trim) / max(fwidth(trim),vec2(.0001));
          float bevel = 1.-smoothstep(.15,1.7,min(edge.x,edge.y));
          float lines = dot(at,vec3(41.,535.,231.));
          float grain = (1.-smoothstep(.35,2.4,fwidth(lines))) * sin(lines);
          if (coat.a == -2.) {
            // Padded inserts have a soft welt and a recessed double seam.
            vec2 inset = abs(abs(trim-.5)-.44);
            float seam = 1.-smoothstep(.004,.012,min(inset.x,inset.y));
            hull *= 1.1 + .10*grain - .4*seam;
            hull += vec3(.022,.031,.048)*bevel;
          } else {
            hull *= .97 + .038*grain;
            hull += (.004 + .048*bevel) * (vec3(.62,.79,1.) + coat.rgb) * fill;
            if (coat.a == -1.) {
              float vent = smoothstep(.3,.48,abs(trim.x-.5));
              hull = .67*hull + vec3(.022,.24,.31) * shutters * vent;
            }
          }
          float wash = exp(-14. * abs(at.y+.42)) + .5 * exp(-24. * abs(abs(at.x)+.4*at.y-1.05));
          hull += wash * vec3(.006,.036,.059);
          hull *= .64 + .32 * smoothstep(-1.,.4,at.y);
          hull += vec3(.025,.013,.003) * exp(-9. * abs(at.y-.7));
          float pulse = .8 + .2*ripple*sin(time*3.4);
          vec3 warning = alert > 1.5 ? vec3(1.,.035,.011) : vec3(1.,.32,.035);
          if (coat.a == 5.) lamp *= .05 + shutters*1.6;
          if (coat.a == 4.) lamp = alert > .5 ? warning*2.7*pulse : vec3(.035,.058,.079);
          if (alert > .5) {
            hull += warning * (.09 * wash * pulse);
            if (alert > 1.5) {
              hull = hull * vec3(1.08,.27,.25) + warning * (.028 + .08*wash) * pulse;
              if (coat.a == 1.) lamp = mix(lamp*.13,warning*1.75,pulse);
            }
          }
        } else if (coat.a > 1.5) lamp *= (coat.a > 2.5 ? landingLights : headlights) ? 4. : .017;
        else if (coat.a > .5 && abs(at.x) > .67 && at.z > .18) {
          float wave = pow(.5+.5*sin(at.z*25. - time*12.),3.);
          lamp *= (at.z > 1.7 ? 1. + power * 6. : .7 + power * (1. + 2. * wave));
        }
        gl_FragColor = vec4(coat.a > .5 ? lamp : hull,1.);
      }`,
  }))
  return { add, box, oval, geometry, loose, mesh }
}

// Port and starboard share a mount. Keep the emitter faces registered with the beams in chase view.
export const banks = {
  Asteria: new Vector3(0.59, 0.116, -1.417),
  Kestrel: new Vector3(0.41, 0.107, -1.314),
}

/** The muzzle of each railgun and the four belly tubes, in the same units. */
export const barrel = new Vector3(0.075, 0.028, -0.27)
export const tubes = [new Vector3(-0.2, -0.13, -1.06), new Vector3(0.2, -0.13, -1.06), new Vector3(-0.31, -0.12, -0.98), new Vector3(0.31, -0.12, -0.98)]

/** A laser telescope beside a railgun: two bare rails with the slug between them, held apart by insulated clamps. */
function emitters({ x, y, z }: Vector3, { add, box }: ReturnType<typeof parts>) {
  for (const sign of [-1, 1]) {
    const gun = sign * (x + barrel.x), rise = y + barrel.y
    for (const side of [-1, 1]) {
      box(steel, gun + side * 0.0165, rise, z - 0.055, 0.0125, 0.03, 0.43)
      box(bronzeEdge, gun + side * 0.009, rise, z - 0.055, 0.004, 0.018, 0.426)
    }
    for (let i = 0; i < 5; i++) box(i % 2 ? graphite : shadow, gun, rise, z + 0.13 - i * 0.083, 0.062, 0.052, 0.021)
    box(graphite, gun, rise - 0.008, z + 0.2, 0.098, 0.085, 0.17)
    box(bronze, gun, rise + 0.037, z + 0.2, 0.05, 0.012, 0.12)
  }
  for (const sign of [-1, 1]) {
    box(graphite, sign * x, y - 0.023, z + 0.104, 0.14, 0.076, 0.236)
    box(steel, sign * x, y + 0.01, z + 0.13, 0.1, 0.066, 0.18)
    for (const [radius, depth, tint] of [[0.048, 0.078, bronze], [0.041, 0.046, ink], [0.03, 0.026, lens]] as const) {
      add(new CylinderGeometry(radius, radius, 0.055, 12).rotateX(Math.PI / 2).translate(sign * x, y, z + depth), tint)
    }
  }
}

/** Asteria, a survey cruiser with a terraced forward deck and split drive booms. Bow points down −Z. */
export function cruiser() {
  const hull = parts()
  const { add, box, oval, mesh } = hull
  emitters(banks.Asteria, hull)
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
  // Split ventral sensor array, docking collar and observation gallery.
  oval(steel, 0, -0.035, -0.71, 0.88, 0.084, 0.76)
  deck(shadow, 0.368, -0.113, 0.036)
  deck(bronze, 0.284, -0.137, 0.022)
  deck(steel, 0.224, -0.156, 0.035)
  deck(ink, 0.177, -0.175, 0.016)
  deck(ice, 0.112, -0.184, 0.011)
  for (const [r, y] of [[0.805, -0.072], [0.561, -0.103], [0.148, -0.184]] as const) {
    add(new TorusGeometry(r, 0.008, 5, 64).rotateX(Math.PI / 2).scale(1, 1, 0.88).translate(0, y, -0.71), graphite)
  }
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24
    const x = Math.sin(a), z = Math.cos(a) * 0.88
    box(i % 4 === 0 ? ice : graphite, 0.35 * x, -0.131, -0.71 + 0.35 * z, 0.026, 0.014, 0.041, 0, 0, a)
    if (i % 6 > 2) continue
    box(i % 6 === 1 ? bronze : graphite, x * 0.73, 0.137, -0.71 + z * 0.73, 0.038, 0.011, 0.104, 0, 0, a)
    box(white, x * 0.208, 0.22, -0.71 + z * 0.208, 0.014, 0.014, 0.021, 0, 0, a)
  }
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
    box(graphite, side * 0.456, -0.042, -1.469, 0.156, 0.06, 0.107)
    box(beam, side * 0.456, -0.054, -1.519, 0.119, 0.024, 0.017, 0, -0.22)
    const x = 0.88 * side
    for (const [w, y, tint] of [[0.98, 0.005, graphite], [0.95, 0.044, pearl], [0.84, 0.081, bronze]] as const)
      box(tint, side * 0.47, y, 0.68, w, 0.065, tint === bronze ? 0.05 : 0.255, side * 0.36, 0, -side * 0.34)
    box(graphite, side * 0.45, -0.04, 0.624, 0.895, 0.07, 0.094, side * 0.36, 0, -side * 0.34)
    for (let i = 0; i < 8; i++) {
      const along = i * 0.076
      box(i === 0 ? ice : graphite, side * (0.25 + 0.91 * along), 0.033 + 0.35 * along, 0.525 + 0.32 * along, 0.03, 0.015, 0.087, side * 0.36, 0, -side * 0.34)
    }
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
    for (const [r, z, tint] of [[0.115, 0.089, bronzeEdge], [0.134, 0.308, graphite], [0.151, 0.59, bronze], [0.15, 1.14, steel], [0.123, 1.49, graphite], [0.126, 1.66, bronze], [0.107, 1.73, steel], [0.079, 1.79, graphite]] as const) {
      add(new TorusGeometry(r, 0.009, 5, 28).translate(x, 0.25, z), tint)
    }
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI / 6
      box(steel, x + Math.sin(a) * 0.103, 0.25 + Math.cos(a) * 0.103, 1.728, 0.019, 0.012, 0.099, -a)
      box(j % 3 ? steel : ember, x + Math.sin(a) * 0.109, 0.25 + Math.cos(a) * 0.109, 0.06, 0.024, 0.017, 0.087, -a)
    }
    box(graphite, side * 0.14, 0.044, 1.055, 0.139, 0.072, 0.124)
    box(ember, side * 0.14, 0.044, 1.119, 0.108, 0.027, 0.01)
    for (let j = 0; j < 9; j++)
      box(j % 3 ? white : bronze, side * (0.29 - j * j * 0.001), -0.074, 0.25 + 0.079 * j, 0.018, 0.016, 0.047)
    for (let i = 0; i < 5; i++) box(ice, side * 0.17, 0.142, 0.29 + 0.069 * i, 0.032, 0.012, 0.027)
  }
  add(new CylinderGeometry(0.138, 0.17, 0.17, 32).rotateX(Math.PI / 2).translate(0, -0.095, 1.225), graphite)
  for (const [r, z, tint] of [[0.142, 1.28, steel], [0.128, 1.308, bronze], [0.093, 1.314, ice]] as const)
    add(new TorusGeometry(r, 0.01, 6, 32).translate(0, -0.095, z), tint)
  for (let i = -3; i <= 3; i++) box(steel, 0, -0.1 + i * 0.021, 1.315, 0.158 - i * i * 0.006, 0.01, 0.016)
  return mesh(true)
}

/** A short lifting body with canted stabilizers and a pressure hatch between the drives. */
export function kestrel() {
  const hull = parts()
  const { add, oval, box, mesh } = hull
  emitters(banks.Kestrel, hull)
  const drum = (c: number, x: number, y: number, z: number, a: number, b: number, h: number) =>
    add(new CylinderGeometry(a, b, h, 24).rotateX(Math.PI / 2).translate(x, y, z), c)
  oval(graphite, 0, -0.02, 0, 0.646, 0.291, 1.585)
  oval(pearl, 0, 0.082, -0.069, 0.632, 0.32, 1.594)
  oval(ink, 0, 0.217, -0.634, 0.508, 0.308, 0.803)
  oval(0x326085, 0, 0.256, -0.647, 0.498, 0.281, 0.788)
  box(pearl, 0, 0.333, -1.094, 0.036, 0.056, 0.814, 0, -0.52)
  oval(pearl, 0, 0.202, 0.223, 0.525, 0.288, 0.921)
  box(steel, 0, 0.041, 1.079, 0.676, 0.486, 0.701)
  drum(graphite, 0, 0.026, 1.46, 0.303, 0.333, 0.236)
  drum(ink, 0, 0.026, 1.586, 0.242, 0.244, 0.029)
  for (const [radius, color] of [[0.299, steel], [0.26, bronzeEdge], [0.218, ice]] as const)
    add(new TorusGeometry(radius, 0.012, 6, 40).translate(0, 0.026, 1.601), color)
  for (let i = -3; i <= 3; i++) box(graphite, 0, 0.026 + 0.049 * i, 1.611, 0.359 - i * i * 0.012, 0.04, 0.01)
  for (const s of [-1, 1]) {
    const x = s * 0.88
    box(pearl, s * 0.41, 0.285, -0.653, 0.038, 0.366, 0.053, s * 0.54)
    box(beam, s * 0.205, -0.019, -1.501, 0.131, 0.042, 0.066)
    box(graphite, s * 0.68, 0.029, 0.37, 1.203, 0.113, 1.065, s * 0.117, 0, -s * 0.57)
    box(pearl, s * 0.734, 0.079, 0.402, 1.168, 0.046, 0.842, s * 0.117, 0, -s * 0.57)
    box(bronze, s * 0.898, 0.072, 0.273, 1.097, 0.044, 0.143, s * 0.119, 0, -s * 0.57)
    box(ember, s * 1.342, 0.119, 0.351, 0.046, 0.04, 0.155, 0, 0, -s * 0.57)
    box(pearl, s * 0.766, 0.44, 1.152, 0.094, 0.617, 0.574, -s * 0.42, 0.51)
    box(bronzeEdge, s * 0.885, 0.677, 1.282, 0.096, 0.071, 0.576, -s * 0.42, 0.51)
    drum(pearl, x, 0.25, 0.65, 0.181, 0.217, 1.55)
    drum(steel, x, 0.25, -0.263, 0.218, 0.126, 0.289)
    drum(ink, x, 0.25, -0.41, 0.102, 0.097, 0.018)
    drum(shadow, x, 0.25, 1.558, 0.158, 0.196, 0.323)
    drum(ice, x, 0.25, 1.748, 0.138, 0.136, 0.069)
    drum(white, x, 0.25, 1.794, 0.096, 0.102, 0.032)
    for (let j = 0; j < 5; j++) drum(j === 3 ? bronzeEdge : graphite, x, 0.25, 1.254 + j * 0.098, 0.201 - j * 0.005, 0.203 - j * 0.005, 0.033)
    for (let j = 0; j < 7; j++) {
      box(shadow, x, 0.451 - 0.001 * j, 0.14 + 0.088 * j, 0.143, 0.026, 0.043)
      box(j % 3 ? ice : steel, s * 0.326, 0.107, 1.434 - 0.031 * j, 0.027, 0.05, 0.02)
    }
    box(ice, x + s * 0.195, 0.248, 0.545, 0.036, 0.041, 1.35)
    box(bronze, s * 0.514, 0.19, 0.653, 0.114, 0.123, 1.066, 0, 0, -s * 0.107)
  }
  return mesh(true)
}

/** A single pair of translucent exhaust cones with the hard cut at each nozzle hidden inside the hull. */
export function exhaust() {
  const shape = mergeGeometries([-1, 1].map((side) =>
    new CylinderGeometry(0.012, 0.091, 1, 20, 1, true).rotateX(Math.PI / 2).translate(side * 0.88, 0.25, 0.5)))
  const jets = new Mesh(shape, paint({
    ...additive,
    uniforms: { time: { value: 0 }, power: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      void main(){
        p = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float time, power;
      void main() {
        float plume = pow(1.-p.y,1.9) * power;
        float ripples = .83+.17*sin(p.y*44.-time*28.+sin(p.x*37.7));
        vec3 color = mix(vec3(.045,.31,1.),vec3(.5,1.2,2.),plume);
        gl_FragColor = vec4(color,plume*ripples);
      }`,
  }))
  jets.position.z = 1.795
  return jets
}

/** Four telescoping outriggers. Local hull units are 17.5 m, with the feet 10 m below the datum. */
export function undercarriage() {
  const { add, box, mesh } = parts()
  const pads: Vector3[] = []
  for (const [w, z, y] of [[0.56, -0.85, -0.076], [0.47, 0.665, -0.004]] as const) {
    for (const side of [-1, 1]) {
      const x = w * side
      pads.push(new Vector3(x * 0.0175, -STAND, z * 0.0175))
      box(graphite, x + 0.057 * side, -0.097, z, 0.09, 0.052, 0.092, side * 0.39)
      box(flood, x + 0.068 * side, -0.124, z, 0.068, 0.018, 0.071, side * 0.39)
      add(new CylinderGeometry(0.063, 0.048, 0.21, 12).translate(x, y - 0.08, z), graphite)
      add(new CylinderGeometry(0.027, 0.027, 0.31, 12).translate(x, -0.35, z), steel)
      box(bronze, x - 0.09 * side, -0.246, z, 0.026, 0.423, 0.05, side * 0.45)
      for (const h of [y - 0.18, -0.457]) add(new CylinderGeometry(0.044, 0.044, 0.026, 12).translate(x, h, z), bronze)
      add(new CylinderGeometry(0.038, 0.083, 0.075, 12).translate(x, -0.51, z), shadow)
      add(new CylinderGeometry(0.083, 0.114, 0.034, 12).translate(x, -0.5544, z), steel)
      add(new TorusGeometry(0.083, 0.004, 5, 16).rotateX(Math.PI / 2).translate(x, -0.54, z), ember)
    }
  }
  const legs = mesh(true), position = legs.geometry.getAttribute('position')
  const rest = position.array.slice()
  let parked: Surface['parked'] = null, extension = 1
  function settle(ground: Surface | null, deploy = 1) {
    const pose = ground?.parked ?? null
    if (pose === parked && extension === deploy) return
    parked = pose
    extension = deploy
    const strokes = pads.map((pad) => {
      if (!ground || !pose) return 0
      const p = pad.clone().multiplyScalar(ground.scale).applyQuaternion(pose).addScaledVector(ground.local, ground.radius(ground.local) + ground.stand)
      const r = p.length()
      return (ground.radius(p.normalize()) - r - 0.00006) / (0.0175 * ground.scale)
    })
    for (let i = 0; i < position.count; i++) {
      const foot = (position.getX(i) > 0 ? 1 : 0) + (position.getZ(i) > 0 ? 2 : 0)
      const y = rest[3 * i + 1]!
      const stroke = strokes[foot]! + (1 - deploy) * 0.33
      position.setY(i, y + stroke * Math.max(0, Math.min(1, (-y - 0.11) / 0.34)))
    }
    position.needsUpdate = true
  }
  return { mesh: legs, settle }
}

/** The helm is built around a seated pilot, in metres. Leave the sides clear for the two XR panels. */
export function bridge() {
  const { add, box, mesh } = parts()
  box(shadow, 0, -0.89, -1.25, 3.8, 0.69, 0.135, 0, 0.37)
  box(graphite, 0, -0.56, -1.087, 2.26, 0.33, 0.08, 0, 0.37)
  box(graphite, 0, -0.834, -0.993, 1.83, 0.234, 0.227)
  box(shadow, 0, -0.813, -0.856, 1.73, 0.13, 0.057)
  box(steel, 0, -0.735, -0.844, 1.78, 0.009, 0.031)
  for (let i = -17; i <= 17; i++)
    box(i % 9 === 0 ? ice : graphite, i * 0.048, -0.817, -0.823, 0.022, 0.078, 0.01, 0.37)
  box(shadow, 0, -0.557, -1.066, 2.18, 0.31, 0.08, 0, 0.37)
  box(steel, 0, -0.407, -1.127, 2.13, 0.008, 0.05)
  box(ink, 0, -0.397, -1.103, 0.342, 0.018, 0.036)
  box(shadow, 0, 0.82, -0.91, 4.65, 0.35, 0.3)
  box(graphite, 0, 0.619, -1.006, 2.04, 0.09, 0.12)
  box(bronze, 0, 0.58, -0.94, 0.54, 0.005, 0.016)
  // Raised circular command deck, a surrounding gallery and recessed ceiling lights.
  box(ink, 0, 1.04, 0.88, 5.2, 0.12, 3.94)
  box(shadow, 0, -1.305, 0.77, 5.2, 0.1, 4.23)
  box(graphite, 0, 0.948, 2.8, 5.2, 0.18, 0.15)
  for (const [r, y, h, tint] of [[1.14, -1.23, 0.085, graphite], [1.035, -1.182, 0.024, bronze], [1.01, -1.165, 0.021, pad],
    [0.41, -1.13, 0.06, ink], [0.34, -1.088, 0.034, steel], [0.221, -0.911, 0.34, graphite],
    [0.25, -0.838, 0.08, ink], [0.244, -0.831, 0.019, ice], [1.06, 0.95, 0.14, graphite], [0.9, 0.87, 0.036, shadow]] as const) {
    add(new CylinderGeometry(r, r, h, 48).translate(0, y, 0), tint)
  }
  for (const [r, y, tint] of [[0.915, 0.876, white], [0.721, 0.85, steel], [0.19, 0.849, bronze], [1.063, -1.189, ice]] as const)
    add(new TorusGeometry(r, 0.009, 5, 64).rotateX(Math.PI / 2).translate(0, y, 0), tint)
  // Captain's seat. The arm pads meet the pilot's relaxed elbows.
  box(ink, 0, -0.697, -0.022, 0.708, 0.133, 0.645)
  box(pad, 0, -0.61, -0.063, 0.586, 0.08, 0.548)
  box(ink, 0, -0.431, 0.234, 0.635, 0.52, 0.107, 0, 0.16)
  // The aft side of the chair faces the gallery.
  box(graphite, 0, -0.422, 0.298, 0.525, 0.538, 0.063, 0, 0.16)
  box(shadow, 0, -0.483, 0.329, 0.392, 0.409, 0.084, 0, 0.16)
  box(steel, 0, -0.666, 0.323, 0.245, 0.09, 0.081)
  box(pad, 0, -0.14, 0.301, 0.453, 0.138, 0.145, 0, 0.12)
  box(ice, 0, -0.141, 0.375, 0.173, 0.011, 0.006, 0, 0.12)
  for (const side of [-1, 1]) {
    box(bronze, side * 0.225, -0.421, 0.338, 0.021, 0.453, 0.038, 0, 0.16)
    box(steel, side * 0.272, -0.454, 0.306, 0.036, 0.35, 0.049, 0, 0.16)
    box(ice, side * 0.273, -0.441, 0.332, 0.008, 0.221, 0.009, 0, 0.16)
    for (let i = 0; i < 6; i++) box(graphite, side * 0.102, -0.559 + i * 0.04, 0.367 + i * 0.0064, 0.156, 0.016, 0.026, side * 0.06, 0.16)
  }
  for (let i = 0; i < 5; i++) box(pad, 0, -0.55 + i * 0.077, 0.148 + i * 0.012, 0.44, 0.072, 0.089, 0, 0.16)
  for (let i = 0; i < 6; i++) box(i % 2 ? graphite : pad, 0, 0.92, -0.5 + i * 0.59, 5.1, 0.13, 0.08)
  for (const side of [-1, 1]) {
    const rib = (c: number, x: number, z: number, w: number, d: number) =>
      box(c, side * x, 0.12, z, w, 1.34, d, side * 0.395)
    rib(graphite, 1.285, -1.06, 0.126, 0.17)
    rib(shadow, 1.25, -0.965, 0.079, 0.061)
    rib(steel, 1.189, -1.095, 0.021, 0.092)
    rib(ice, 1.18, -1.054, 0.004, 0.012)
    rib(bronze, 1.287, -0.935, 0.008, 0.017)
    box(ink, side * 0.329, -0.421, -1.063, 0.32, 0.021, 0.083)
    box(heatSink, side * 0.329, -0.412, -1.068, 0.299, 0.006, 0.012)
    for (let i = 0; i < 8; i++) box(vane, side * (0.196 + 0.038 * i), -0.406, -1.062, 0.033, 0.006, 0.057)
    for (let i = 0; i < 5; i++) {
      box(annunciator, side * (0.022 + 0.032 * i), -0.393, -1.084, 0.025, 0.012, 0.011)
      box(annunciator, side * (0.37 + 0.047 * i), 0.604, -0.942, 0.037, 0.014, 0.014)
    }
    const arm = side * 0.355
    box(graphite, side * 0.261, -0.399, 0.165, 0.08, 0.434, 0.12, 0, 0.16)
    box(bronze, side * 0.276, -0.415, 0.104, 0.009, 0.42, 0.021, 0, 0.16)
    box(graphite, arm, -0.588, -0.036, 0.094, 0.25, 0.422)
    box(steel, arm, -0.505, -0.171, 0.147, 0.089, 0.66)
    box(ink, arm, -0.447, -0.191, 0.174, 0.094, 0.699)
    box(pad, arm, -0.391, -0.043, 0.152, 0.023, 0.362)
    box(ice, arm + 0.08 * side, -0.401, -0.203, 0.004, 0.004, 0.565)
    box(bronzeEdge, arm - 0.08 * side, -0.401, -0.331, 0.004, 0.004, 0.35)
    box(steel, arm, -0.399, -0.324, 0.112, 0.009, 0.171)
    box(ink, arm, -0.39, -0.324, 0.096, 0.012, 0.168)
    for (let i = 0; i < 7; i++) box(i === 3 ? ember : steel, arm - 0.064 * side, -0.398, -0.255 - i * 0.022, 0.009, 0.006, 0.004)
    for (let i = 0; i < 3; i++) {
      box(shadow, arm + (i - 1) * 0.046, -0.394, -0.474, 0.04, 0.02, 0.058)
      box(i === 1 ? ice : ember, arm + (i - 1) * 0.046, -0.381, -0.499, 0.035, 0.006, 0.004)
    }
    // Aft airlock, wall workstations and rails.
    box(ink, side * 2.475, -0.09, 1.37, 0.122, 2.24, 2.83)
    box(graphite, side * 1.735, -0.1, 2.8, 1.73, 2.35, 0.15)
    box(steel, side * 0.878, -0.147, 2.562, 0.085, 2.23, 0.336)
    box(ice, side * 0.879, -0.142, 2.39, 0.008, 1.968, 0.016)
    box(ink, side * 1.47, 0.011, 2.515, 1.104, 0.989, 0.195, 0, 0, 0.18 * side)
    for (let i = 0; i < 8; i++) {
      const along = i * 0.128
      box(i % 3 ? graphite : bronze, side * (1.016 + along), -0.77, 2.51 - along * 0.181, 0.081, 0.56, 0.138)
      for (let j = 0; j < 5; j++) box((i + j) % 4 === 0 ? ice : (i + 2 * j) % 5 === 0 ? ember : steel, side * (1.016 + along), 0.31 - j * 0.151, 2.467 - along * 0.182, 0.103, 0.014 + 0.023 * ((i * j) % 3), 0.016)
    }
    for (let i = 0; i < 4; i++) {
      const aft = 0.105 + 0.686 * i
      box(graphite, 2.275 * side, 0.246, aft, 0.19, 1.741, 0.177, -0.24 * side)
      box(steel, 2.179 * side, 0.246, aft, 0.041, 1.731, 0.133, -0.24 * side)
      box(white, 2.151 * side, 0.246, aft, 0.013, 1.676, 0.02, -0.24 * side)
      box(shadow, 1.713 * side, -0.898, aft, 0.944, 0.763, 0.639)
      box(steel, 1.717 * side, -0.517, aft, 0.959, 0.019, 0.64)
      box(ink, 1.758 * side, -0.376, aft, 0.605, 0.09, 0.614, side * 0.396)
      for (let j = 0; j < 6; j++) box(j === 2 ? ember : ice, side * (1.502 + j * 0.079), -0.415 + j * 0.033, aft, 0.012, 0.019, 0.321 - j * 0.026, 0.396 * side)
    }
    for (let i = 0; i < 3; i++) box(i === 1 ? bronze : ink, side * (1.131 + i * 0.083), -1.248, 0.793, 0.046, 0.02, 3.7)
    box(graphite, side * 0.83, 0.729, -0.07, 0.162, 0.157, 2.878)
    box(white, side * 0.83, 0.641, -0.07, 0.033, 0.014, 2.867)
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
    box(graphite, 0.79 * side, -0.47, -1.11, 0.7, 0.12, 0.15, side * 0.074)
    for (let i = 0; i < 13; i++)
      box(i < 4 ? ember : steel, side * (0.544 + 0.038 * i), -0.404 + i * 0.0028, -1.093, 0.024, 0.01, 0.04)
  }
  const cabin = mesh(false)
  // Keep the gallery at the end of the same draw. A forward-looking eye can skip it entirely.
  const g = cabin.geometry, points = g.getAttribute('position'), faces = g.index!
  const behind = 0.08, front: number[] = [], aft: number[] = []
  for (let i = 0; i < faces.count; i += 3) {
    const a = faces.getX(i), b = faces.getX(i + 1), c = faces.getX(i + 2)
    const group = Math.min(points.getZ(a), points.getZ(b), points.getZ(c)) > behind ? aft : front
    group.push(a, b, c)
  }
  g.setIndex(front.concat(aft))
  const local = new Matrix4(), forward = front.length
  cabin.onBeforeRender = (_, __, eye) => {
    // Largest Z of the four corner rays in cabin coordinates, including asymmetric headset projections.
    const m = local.copy(cabin.matrixWorld).invert().multiply(eye.matrixWorld).elements, p = eye.projectionMatrix.elements
    const back = (Math.abs(m[2]) + m[2] * p[8]) / p[0] + (Math.abs(m[6]) + m[6] * p[9]) / p[5] - m[10]
    g.setDrawRange(0, m[14] < behind && back <= 0 ? forward : Infinity)
  }
  return cabin
}
