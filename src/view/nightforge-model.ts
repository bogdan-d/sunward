import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Mesh, SphereGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { paint } from './paint.ts'

/** Middle of the captive star on the axis, km. The lance leaves the ring of blades ahead of it. */
export const STAR = -58
const BLADES = 7
/** What a vertex is made of: hull, trim, amber lamp, violet lamp, captive star. */
const HULL = 0, TRIM = 1, AMBER = 2, VIOLET = 3, FIRE = 4

/**
 * An original weapon platform: a dark spire threaded through three broken rings, with seven curved blades cupping a small
 * captive star. Everything is one draw. `part` holds the finish, how fast it turns about the axis, and how far a blade
 * has opened at that point. Units are km, with the lance along −Z.
 */
export function stationModel() {
  const pieces: BufferGeometry[] = []
  const add = (g: BufferGeometry, finish: number, turn = 0, open?: (z: number) => number) => {
    const at = g.getAttribute('position'), part = new Float32Array(at.count * 3)
    for (let i = 0; i < at.count; i++) part.set([finish, turn, open?.(at.getZ(i)) ?? 0], 3 * i)
    g.setAttribute('part', new BufferAttribute(part, 3))
    g.deleteAttribute('uv')
    pieces.push(g.index ? g.toNonIndexed() : g)
  }
  const shaft = (front: number, back: number, from: number, to: number, sides: number, finish = HULL) =>
    add(new CylinderGeometry(back, front, to - from, sides, 1).rotateX(Math.PI / 2).translate(0, 0, (from + to) / 2), finish)
  // The spire narrows to a needle astern, stepped like a stack of collars.
  shaft(6.2, 7.4, -38, -20, 14)
  shaft(4.6, 4.6, -20, 26, 10)
  shaft(5.6, 3.4, 26, 44, 10)
  shaft(2.6, .25, 44, 84, 7)
  for (const [z, r] of [[-31, 8.1], [-14, 6.1], [-3, 5.7], [9, 5.7], [21, 6.1], [35, 5.4], [50, 3], [62, 2.2]] as const) shaft(r, r, z - .7, z + .7, 14, TRIM)
  for (const z of [-26, -8.5, 3, 15, 29.5, 41]) shaft(z < -20 ? 7.5 : 5.8, z < -20 ? 7.5 : 5.8, z - .16, z + .16, 14, z % 2 ? VIOLET : AMBER)

  /** A broken ring with a rectangular section, ribs across its face and a lamp line along the inside. */
  const ring = (z: number, radius: number, width: number, depth: number, from: number, sweep: number, turn: number) => {
    const steps = Math.round(sweep * 13)
    const band = (r0: number, r1: number, d: number, finish: number) => {
      const position: number[] = []
      const corner = (i: number, k: number) => {
        const a = from + sweep * i / steps, [r, dz] = [[r0, -d], [r1, -d], [r1, d], [r0, d]][k % 4]!
        return [r! * Math.cos(a), r! * Math.sin(a), z + dz!]
      }
      for (let i = 0; i < steps; i++) for (let k = 0; k < 4; k++)
        for (const [p, q] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]] as const) position.push(...corner(i + p, k + q))
      for (const [i, order] of [[0, [0, 3, 2, 0, 2, 1]], [steps, [0, 1, 2, 0, 2, 3]]] as const) for (const k of order) position.push(...corner(i, k))
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
      g.computeVertexNormals()
      add(g, finish, turn)
    }
    band(radius - width, radius, depth, HULL)
    band(radius - width - .22, radius - width + .02, depth * .3, turn > 0 ? AMBER : VIOLET)
    band(radius - .02, radius + .5, depth * .45, TRIM)
    for (let a = from + .16; a < from + sweep - .1; a += .31)
      add(new BoxGeometry(width * 1.25, .8, depth * 2.5).translate(radius - width / 2, 0, z).rotateZ(a), TRIM, turn)
    // Three spokes run on a hub around the spire.
    for (const share of [.12, .5, .88]) {
      const reach = radius - width - 4.5
      add(new BoxGeometry(reach, .7, .9).translate(4.5 + reach / 2, 0, z).rotateZ(from + sweep * share), HULL, turn)
    }
  }
  ring(-4, 27, 3.4, 1.9, .4, 4.9, .07)
  ring(14, 37, 4.4, 2.3, 2.1, 4.1, -.045)
  ring(33, 21, 2.6, 1.5, 4.4, 4.6, .11)

  // Blades leave the bow collar, swell around the star and close to a narrow mouth.
  const profile = (t: number) => 7 + 15.5 * Math.sin(Math.PI * Math.min(1, t * 1.06)) ** .8 - 3.4 * t
  const open = (z: number) => Math.max(0, (-34 - z) / 60) ** 1.7
  for (let blade = 0; blade < BLADES; blade++) {
    const steps = 16, position: number[] = [], edge: number[] = []
    const point = (i: number, k: number) => {
      const t = i / steps, r = profile(t), half = .23 * (1 - t) ** .55 * (.55 + 1.2 * t) + .012
      const a = blade * 2 * Math.PI / BLADES + .5 * t * t + [-half, 0, half, 0][k % 4]!
      const thick = r + [0, 1.25, 0, -1.05][k % 4]! * (1.1 - .7 * t)
      return [thick * Math.cos(a), thick * Math.sin(a), -33 - 60 * t]
    }
    for (let i = 0; i < steps; i++) for (let k = 0; k < 4; k++)
      for (const [p, q] of [[0, 0], [1, 1], [0, 1], [0, 0], [1, 0], [1, 1]] as const) position.push(...point(i + p, k + q))
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    g.computeVertexNormals()
    add(g, HULL, 0, open)
    // A lit seam follows the inner spine of each blade.
    for (let i = 1; i < steps; i++) {
      const [a, b] = [point(i, 3), point(i + 1, 3)].map(p => new Vector3(p[0]! * .985, p[1]! * .985, p[2]!))
      const side = new Vector3(-a!.y, a!.x, 0).setLength(.24 * (1 - i / steps) + .07)
      const quad = [a!.clone().sub(side), a!.clone().add(side), b!.clone().add(side), b!.clone().sub(side)]
      for (const k of [0, 1, 2, 0, 2, 3]) edge.push(...quad[k]!.toArray())
    }
    const seam = new BufferGeometry()
    seam.setAttribute('position', new BufferAttribute(new Float32Array(edge), 3))
    seam.computeVertexNormals()
    add(seam, VIOLET, 0, open)
  }
  // Three long keels astern keep the outline from being symmetrical.
  for (const [a, length] of [[.9, 46], [2.7, 33], [4.6, 58]] as const) {
    add(new BoxGeometry(9, .7, length).translate(8.5, 0, 34 + length / 2).rotateZ(a), HULL)
    add(new BoxGeometry(.5, .95, length * .8).translate(13.2, 0, 34 + length / 2).rotateZ(a), AMBER)
  }
  add(new SphereGeometry(1, 28, 18).scale(6.4, 6.4, 6.4).translate(0, 0, STAR), FIRE)

  const mesh = new Mesh(mergeGeometries(pieces), paint({
    uniforms: {
      sun: { value: new Vector3(0, 0, 1) }, light: { value: new Vector3(1, 1, 1) },
      time: { value: 0 }, charge: { value: 0 }, firing: { value: 0 },
    },
    vertexShader: `
      attribute vec3 part;
      uniform float time, charge;
      varying vec3 at, n;
      varying float finish;
      void main() {
        float a = part.y * time;
        mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
        vec3 p = position;
        n = normal;
        p.xy = turn * p.xy;
        n.xy = turn * n.xy;
        p.xy += normalize(p.xy + 1e-4) * part.z * 13. * charge;
        if (part.x > 3.5) p = vec3(0., 0., ${STAR}.) + (p - vec3(0., 0., ${STAR}.)) * (.72 + .5 * charge);
        at = position;
        finish = part.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      varying vec3 at, n;
      varying float finish;
      uniform vec3 sun, light;
      uniform float time, charge, firing;
      float cell(vec2 p) { return fract(sin(dot(floor(p), vec2(43.1, 67.7))) * 934.8); }
      void main() {
        vec3 N = normalize(n);
        if (finish > 3.5) {
          float boil = .5 + .5 * sin(at.x * 2.1 + time * 1.3 + 2. * sin(at.y * 1.7 - time)) * sin(at.z * 1.9 - time * .9);
          gl_FragColor = vec4(mix(vec3(2.6, .9, .22), vec3(5., 3.9, 2.7), clamp(boil * .5 + charge * .7, 0., 1.)) * (.8 + 1.6 * charge), 1.);
          return;
        }
        if (finish > 1.5) {
          vec3 lamp = finish > 2.5 ? vec3(.85, .3, 2.5) : vec3(2.7, .95, .2);
          float run = .5 + .5 * sin(at.z * .32 + time * (1.5 + 3. * charge));
          gl_FragColor = vec4(lamp * (.35 + .35 * run + 1.5 * charge), 1.);
          return;
        }
        vec3 coat = finish > .5 ? vec3(.33, .19, .095) : vec3(.075, .068, .078);
        // Plates and a scatter of lit windows on the hull. Both fade out before they can shimmer.
        vec2 q = vec2(atan(at.y, at.x) * 9., at.z * .75);
        float wide = max(fwidth(at.z) * .75, .0001), near = 1. - smoothstep(.25, .8, wide);
        vec2 border = abs(fract(q) - .5);
        coat *= 1. + near * (.3 * cell(q) - .15 - .4 * smoothstep(.44, .5, max(border.x, border.y)));
        float key = max(dot(N, sun), 0.);
        vec3 shade = coat * (light * key * 1.25 + vec3(.05, .055, .085) * (1.2 + N.y));
        // The captive star lights whatever faces it.
        vec3 to = vec3(0., 0., ${STAR}.) - at;
        float range = length(to);
        shade += coat * vec3(5., 2.2, .7) * (.55 + 2.6 * charge) * max(dot(N, to / range), 0.) * 90. / (90. + range * range);
        vec2 w = q * vec2(3., 4.);
        float lit = step(.93, cell(w)) * step(finish, .5) * near * near * step(max(abs(fract(w.x) - .5), abs(fract(w.y) - .5)), .28);
        shade += vec3(1.5, .85, .38) * lit;
        gl_FragColor = vec4(shade, 1.);
      }`,
  }))
  mesh.frustumCulled = false
  return mesh
}
