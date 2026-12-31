import { BackSide, BoxGeometry, BufferGeometry, CircleGeometry, CylinderGeometry, Float32BufferAttribute, FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, CustomBlending, SphereGeometry, Vector2, Vector3, Vector4, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { AXES, BANDS, FULL, POLES, RADIUS, WINDOW } from '../sim/climb.ts'
import { CELL, REPEAT, ROW, type Collectors } from '../sim/collectors.ts'
import { AU, SECONDS_PER_DAY, type World } from '../sim/world.ts'
import { body } from '../data/bodies.ts'
import { noiseGlsl } from './noise.ts'
import { infrared } from './infrared.ts'
import { additive, paint } from './paint.ts'
import { Quarry } from './quarry.ts'
import { UNITS_PER_AU } from './scale.ts'
import type { Stage } from './stage.ts'

const { clamp, smoothstep, euclideanModulo } = MathUtils
const UNIT = UNITS_PER_AU / AU
const TURN = 2 * Math.PI
/** Panels along one band. From afar each stands for a great many collectors. */
const PANELS = 540
/** Around the ship, this many cells of the honeycomb are solid models. */
const SOLID = 10
/** The hull that the shell is drawn on stands a little proud of it, so that its flat faces stay outside. */
const HULL = 1.003
/** Days a collector takes around the Sun. */
const YEAR = TURN * Math.sqrt(RADIUS ** 3 / body('sun').gm!) / SECONDS_PER_DAY

const veil = { transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const

const HONEYCOMB = noiseGlsl + `
  // The same number for a cell of the honeycomb wherever it is asked for. x counts half cells and y rows.
  vec3 lot(vec2 cell) { return .5 + .5 * random3(ivec3(ivec2(mod(cell, vec2(${2 * REPEAT}., ${REPEAT}.))), 7)); }`

/** Whether there are collectors in a direction from the Sun. The shell works the same out for itself, with soft edges. */
const LAID = `
  uniform vec4 uBands[${BANDS}], uWindow;
  uniform vec3 uAcross[${BANDS}], uAlong[${BANDS}];
  uniform vec2 uArcs[${BANDS}];
  bool laid(vec3 p) {
    if (dot(p, uWindow.xyz) > uWindow.w) return false;
    for (int i = 0; i < ${BANDS}; i++) {
      if (abs(dot(p, uBands[i].xyz)) < uBands[i].w && (uArcs[i].x >= 1. || fract(atan(dot(p, uAlong[i]), dot(p, uAcross[i])) / 6.2831853) < uArcs[i].x)) return true;
    }
    return false;
  }`

/** Gold foil on the sunny side, dark radiators on the other, both without any light of their own but heat. */
const METAL = `
  const vec3 GOLD = vec3(1., .52, .15), CELLS = vec3(.045, .085, .30), LEAK = vec3(1.7, 1.12, .52);
  vec3 ember(float h) { return vec3(.19, .024, .006) * h; }`

/**
 * The swarm from any distance: a ball around the Sun, met by each ray at a point worked out exactly. Its far half is drawn behind
 * the Sun and shows the lit inside. Its near half shows the outside, and is missing for anyone within.
 */
function shell(far: boolean, shared: Record<string, { value: unknown }>) {
  const mesh = new Mesh(new SphereGeometry(HULL, 96, 48), paint({
    ...veil, side: far ? BackSide : FrontSide, depthWrite: false, uniforms: shared,
    vertexShader: `
      uniform vec3 uEye;
      uniform float uInside;
      varying vec3 vRay;
      void main() {
        vRay = position - uEye;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        // From so close by that this hull is all around, put the near half in front of the Sun.
        if (${far ? 'false' : 'uInside > 0.'}) {
          float z = -uInside;
          gl_Position.z = (projectionMatrix[2][2] * z + projectionMatrix[3][2]) / (projectionMatrix[2][3] * z + projectionMatrix[3][3]) * gl_Position.w;
        }
      }`,
    fragmentShader: HONEYCOMB + METAL + `
      ${far ? '#define FAR' : ''}
      uniform vec3 uEye, uAcross[${BANDS}], uAlong[${BANDS}], uEast, uNorth;
      uniform vec4 uBands[${BANDS}], uWindow;
      uniform vec2 uArcs[${BANDS}], uPhase;
      uniform float uGap, uCover, uHeat, uCells, uFill, uTime, uSun;
      varying vec3 vRay;
      const float TURN = 6.2831853, SIZE = TURN / ${PANELS}.;
      void main() {
        vec3 d = normalize(vRay);
        float b = dot(uEye, d), square = b * b - uGap;
        if (square < 0.) discard;
        #ifdef FAR
          // A headset's depth cannot tell this from the Sun in front of it.
          if (b < 0. && b * b - dot(uEye, uEye) + uSun * uSun > 0.) discard;
        #endif
        float root = sqrt(square), q = -(b + (b < 0. ? -root : root)), other = uGap / q;
        #ifdef FAR
          float t = max(q, other);
        #else
          float t = min(q, other);
        #endif
        if (t <= 0.) discard;
        vec3 p = normalize(uEye + t * d);
        // Pixels stretch towards the rim. Their size follows from the geometry, as neighbours there may have met nothing at all.
        float mu = abs(dot(p, d)), px = t * max(length(dFdx(d)), length(dFdy(d))) / max(mu, .003) + 1e-7, blur = min(px, .004);

        // The band that reaches furthest past this place.
        float inside = -9.;
        int k = 0;
        for (int i = 0; i < ${BANDS}; i++) {
          float reach = uBands[i].w - abs(dot(p, uBands[i].xyz));
          if (reach > inside) { inside = reach; k = i; }
        }
        float around = fract(atan(dot(p, uAlong[k]), dot(p, uAcross[k])) / TURN);
        float laid = uArcs[k].x, ahead = around - laid;
        float solid = smoothstep(-px, px, inside);
        if (laid < 1.) solid *= smoothstep(0., .5 * px, -ahead);
        // Work goes on at the end of an unfinished ring.
        float work = laid < 1. && laid > 0. ? exp(-abs(ahead) * TURN / (.012 + 1.5 * blur)) * smoothstep(-.01 - 2. * blur, 0., inside) : 0.;

        // Panels, one row shifted against the next, sliding along the band.
        vec2 grid = vec2(around * ${PANELS}. + uArcs[k].y, dot(p, uBands[k].xyz) / SIZE);
        grid.x += .5 * mod(floor(grid.y), 2.);
        float fine = 1. - smoothstep(.16, .55, px / SIZE);
        vec2 at = abs(fract(grid) - .5);
        vec3 luck = .5 + .5 * random3(ivec3(int(mod(floor(grid.x), ${PANELS}.)), int(floor(grid.y)) + 2048, k));
        float frame = max(at.x, at.y), soft = px / SIZE;
        float plate = 1. - smoothstep(.465 - soft, .465 + soft, frame);
        float fill = mix(.80, 1.02, smoothstep(.05, .9, uCover));
        plate *= step(luck.x, fill);
        float body = mix(.86 * min(fill, 1.), plate, fine);
        float seam = 1. - body;
        float tone = mix(.5, luck.y, fine);

        // Close to the ship the honeycomb of single collectors shows.
        float reachAway = t * uCells;
        if (uCells > 0.) {
          float combs = (px * uCells);
          float sharp = 1. - smoothstep(.12, .5, combs);
          vec2 g = vec2(dot(t * d, uEast), dot(t * d, uNorth)) * uCells + uPhase;
          const vec2 r = vec2(1., 1.7320508);
          vec2 a = mod(g, r) - .5 * r, c = mod(g - .5 * r, r) - .5 * r, h = dot(a, a) < dot(c, c) ? a : c;
          vec2 id = g - h;
          vec3 own = lot(vec2(floor(2. * id.x + .5), floor(id.y / ${ROW} + .5)));
          vec2 e = abs(h);
          float rim = max(e.x, dot(e, vec2(.5, .8660254)));
          float comb = (1. - smoothstep(.475 - combs, .475 + combs, rim)) * step(own.x, uFill);
          float zone = 1. - smoothstep(300., 900., reachAway);
          body = mix(body, mix(.9 * uFill, comb, sharp), zone);
          tone = mix(tone, mix(.5, own.y, sharp), zone);
          seam = 1. - body;
          body *= mix(1., smoothstep(${SOLID - 2}., ${SOLID}., reachAway), step(abs(uGap) * .5 * uCells, ${SOLID}.));
        }

        // The gap that lets daylight through to Earth.
        float toward = dot(p, uWindow.xyz), open = smoothstep(uWindow.w - px, uWindow.w + px, toward);
        float lip = uWindow.w < 1. ? exp(-abs(toward - uWindow.w) / (.0006 + .13 * blur)) * smoothstep(.3, .95, uCover) : 0.;
        solid *= 1. - open;

        // These glows are for the view from afar. Close by they would fill it.
        float distant = smoothstep(.004, .04, t);
        lip *= distant;
        work *= distant;
        float edge = distant * exp(-max(inside, 0.) / (.0016 + blur)) * solid;
        float alpha = solid * body;
        vec3 light;
        #ifdef FAR
          // Every collector here faces the Sun, and so do we, more or less.
          vec3 tilt = (vec3(luck.y, luck.z, luck.x) - .5) * .22 * fine;
          float glint = pow(max(dot(normalize(p + tilt), d), 0.), 90.);
          light = mix(mix(GOLD, CELLS, .38), mix(GOLD, CELLS, .08 + .84 * step(.62, tone)), fine) * (.15 + .33 * mu) * (.72 + .56 * tone);
          // Solar cells keep what the foil would throw back.
          light += mix(GOLD, CELLS * 1.6, .9 * fine * step(.62, tone)) * (.5 * pow(mu, 7.) + 1.3 * glint * (.3 + .7 * tone) + .14 * uCover);
          light *= alpha;
        #else
          light = vec3(.010, .013, .021) * (.5 + 1.1 * tone) * (.45 + .55 * mu);
          light += ember(uCover * (.10 + .55 * tone * tone * tone) * (.35 + .65 * mu));
          light *= alpha;
          // Light from inside comes out between the panels and along every edge.
          // The more there are, the less gets past them, and looking straight at the Sun it is brightest.
          float past = 1. - uCover * uCover;
          light += LEAK * solid * seam * (.024 + .35 * past) * (.12 + .5 * mu * mu + 1.1 * pow(mu, 14.));
          light += LEAK * edge * (.10 + .45 * past) * (.3 + .7 * mu);
          // A few lamps, blinking slowly.
          light += vec3(.5, .8, 1.3) * solid * fine * step(.988, luck.z) * exp(-90. * dot(at, at)) * (.5 + .5 * sin(uTime * 1.3 + 40. * luck.y));
        #endif
        // To a heat camera both faces of every collector shine alike, and nothing else about them shows.
        light = mix(light, vec3(.55 + .5 * tone) * alpha, uHeat);
        light += vec3(1.5, 1.7, 2.1) * work + LEAK * lip * .8;
        alpha = clamp(alpha + .5 * work, 0., 1.);
        if (alpha < .004 && dot(light, vec3(1.)) < .002) discard;
        gl_FragColor = vec4(light, alpha);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = far ? -6 : -5
  return mesh
}

/** Collectors near the ship as solid things: a mirror as wide as a country, on a frame with a hub and radiators behind it. */
function field(shared: Record<string, { value: unknown }>) {
  const wide = 0.472 * 2 / Math.sqrt(3)
  const flat = (g: BufferGeometry, part: number) => {
    const plain = g.toNonIndexed()
    plain.deleteAttribute('uv')
    return plain.setAttribute('part', new Float32BufferAttribute(new Float32Array(plain.getAttribute('position').count).fill(part), 1))
  }
  const parts: BufferGeometry[] = [
    flat(new CircleGeometry(wide, 6, Math.PI / 6).rotateY(Math.PI), 0),
    flat(new CircleGeometry(wide, 6, Math.PI / 6).translate(0, 0, 0.012), 1),
    flat(new CylinderGeometry(wide, wide, 0.012, 6, 1, true, 0).rotateX(Math.PI / 2).translate(0, 0, 0.006), 2),
    flat(new CylinderGeometry(0.045, 0.07, 0.07, 6).rotateX(Math.PI / 2).translate(0, 0, 0.045), 3),
  ]
  for (let i = 0; i < 3; i++) {
    const a = i * TURN / 3
    parts.push(flat(new BoxGeometry(0.30, 0.004, 0.05).translate(0.22, 0, 0.037).rotateZ(a), 4))
  }
  const model = mergeGeometries(parts), g = new InstancedBufferGeometry()
  for (const name of ['position', 'normal', 'part']) g.setAttribute(name, model.getAttribute(name))
  const cells: number[] = []
  for (let y = -SOLID - 2; y <= SOLID + 2; y++) for (let x = -2 * SOLID - 2; x <= 2 * SOLID + 2; x++) {
    if ((x + y) % 2 === 0 && Math.hypot(x / 2, y * ROW) < SOLID + 0.5) cells.push(x, y)
  }
  g.setAttribute('cell', new InstancedBufferAttribute(new Float32Array(cells), 2))
  g.instanceCount = cells.length / 2
  const mesh = new Mesh(g, paint({
    uniforms: { base: { value: new Vector2() }, eye: { value: new Vector3() }, fill: { value: 1 }, light: { value: 1 }, cover: { value: 0 }, time: { value: 0 },
      ...shared, here: { value: new Vector3() }, masked: { value: false } },
    vertexShader: HONEYCOMB + LAID + `
      attribute float part;
      attribute vec2 cell;
      uniform vec2 base;
      uniform vec3 eye, here, uEast, uNorth;
      uniform float fill;
      uniform bool masked;
      varying vec3 at, n, ray;
      varying float what, tone;
      void main() {
        vec3 own = lot(base + cell);
        vec3 middle = vec3(cell.x * .5, cell.y * ${ROW}, (own.z - .5) * .10);
        // Beyond this the shell takes over.
        float grow = step(own.x, fill) * (1. - smoothstep(${SOLID - 1.6}, ${SOLID}., distance(middle, eye)));
        // At the edge of a band, or of the gap for Earth, only some of these cells belong to it.
        if (masked && !laid(normalize(here + (uEast * middle.x + uNorth * middle.y) * ${(CELL / RADIUS).toExponential(6)}))) grow = 0.;
        vec2 lean = (own.yz - .5) * .05;
        vec3 p = position;
        p.z += dot(p.xy, lean);
        at = position;
        n = normalize(vec3(normal.xy - lean * normal.z, normal.z));
        what = part;
        tone = own.y;
        vec3 place = middle + p * grow;
        ray = place - eye;
        gl_Position = grow > 0. ? projectionMatrix * modelViewMatrix * vec4(place, 1.) : vec4(0., 0., -2., 1.);
      }`,
    fragmentShader: METAL + `
      uniform float light, cover, time;
      varying vec3 at, n, ray;
      varying float what, tone;
      // A line of the grid every so many cells, thinner than a pixel at the least and gone once they would blur together.
      float ruled(vec2 p, float every, float width) {
        vec2 g = p / every, w = fwidth(g), l = abs(fract(g - .5) - .5);
        vec2 s = 1. - smoothstep(vec2(width), vec2(width) + 1.5 * w, l);
        return max(s.x, s.y) * (1. - smoothstep(.15, .5, max(w.x, w.y)));
      }
      void main() {
        vec3 v = normalize(ray), normal = normalize(n);
        // The Sun stands straight below, on the -z side.
        float key = max(-normal.z, 0.) * light;
        vec2 e = abs(at.xy);
        float rim = max(e.x, dot(e, vec2(.5, .8660254))) / .472;
        // Six petals, folded out from the hub.
        float a = atan(at.y, at.x), petal = abs(fract(a / 1.0471976) - .5) * 2.;
        float fold = 1. - smoothstep(.0, .012 + fwidth(petal), 1. - petal);
        float lines = .5 * ruled(at.xy, .05, .02) + .35 * ruled(at.xy, .0083, .035) + .3 * ruled(at.xy, .00083, .05);
        vec3 c;
        if (what < .5) {
          vec3 foil = mix(GOLD, CELLS * 1.25, .06 + .88 * step(.62, tone));
          foil *= 1. - .55 * lines;
          foil = mix(foil, GOLD * .35, max(fold, smoothstep(.965, .985, rim)));
          // Mirrors all around hand the light on, so even a shallow look finds it bright.
          float gleam = pow(max(dot(reflect(v, normal), vec3(0., 0., -1.)), 0.), 24.);
          c = foil * (.62 * key + .10 * light * cover) + GOLD * 1.6 * gleam * light;
        } else if (what < 1.5) {
          float vein = max(fold, ruled(at.xy, .05, .03));
          c = vec3(.010, .012, .018) * (1. + 1.4 * lines) + ember(.35 + .9 * vein + .5 * exp(-30. * dot(at.xy, at.xy)));
          c += LEAK * .22 * smoothstep(.975, 1., rim) * light;
          float lamp = step(.93, rim) * exp(-900. * petal * petal) ;
          c += vec3(.35, .7, 1.4) * lamp * (.4 + .6 * step(.8, fract(time * .5 + tone * 9.)));
        } else if (what < 2.5) c = GOLD * .30 * light;
        else c = (what < 3.5 ? vec3(.030, .033, .040) : ember(1.5) + vec3(.02)) * (.5 + .5 * abs(dot(normal, v))) + ember(.6) * step(3.5, what);
        gl_FragColor = vec4(c, 1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.onBeforeRender = (_r, _s, camera) => {
    // From each eye, in cells.
    mesh.material.uniforms.eye!.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse.copy(mesh.matrixWorld).invert())
  }
  return mesh as Mesh<InstancedBufferGeometry, ShaderMaterial>
}

/** Dust in the daylight that comes out through the gap. Far thinner in reality than could ever be seen. */
function daylight() {
  const mesh = new Mesh(new CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0), paint({
    ...additive, side: BackSide, uniforms: { from: { value: 1 }, to: { value: 2 }, spread: { value: Math.tan(WINDOW) }, strength: { value: 0 } },
    vertexShader: `
      uniform float from, to, spread;
      varying vec3 n, v;
      varying float along;
      void main() {
        along = position.y;
        float r = mix(from, to, along);
        vec4 at = modelViewMatrix * vec4(position.x * r * spread, r, position.z * r * spread, 1.);
        n = normalMatrix * vec3(position.x, -spread, position.z);
        v = at.xyz;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      uniform float strength;
      varying vec3 n, v;
      varying float along;
      void main() {
        float thick = abs(dot(normalize(n), normalize(v)));
        gl_FragColor = vec4(vec3(1., .86, .62) * strength * thick * thick * pow(max(1. - along, 0.), 1.6) * smoothstep(0., .02, along), 1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  return mesh
}

const inverse = new Matrix4(), basis = new Matrix4(), v = new Vector3(), up = new Vector3(0, 1, 0)

export class SwarmView {
  /** the whole swarm, and below it the collectors around the ship in the scene's own axes */
  readonly group = new Group()
  private readonly beam = daylight()
  private readonly eye = new Vector3()
  private readonly uniforms = {
    uEye: { value: this.eye }, uGap: { value: 0 }, uInside: { value: 0 },
    uAcross: { value: AXES.map(([a]) => a) }, uAlong: { value: AXES.map(([, b]) => b) },
    uBands: { value: POLES.map((p) => new Vector4(p.x, p.y, p.z, 0)) }, uArcs: { value: POLES.map(() => new Vector2()) },
    uWindow: { value: new Vector4(0, 0, 0, 1) }, uCover: { value: 0 }, uHeat: { value: 0 }, uTime: { value: 0 },
    uCells: { value: 0 }, uFill: { value: 1 }, uSun: { value: 0 }, uEast: { value: new Vector3() }, uNorth: { value: new Vector3() }, uPhase: { value: new Vector2() },
  }
  readonly field = field(this.uniforms)
  private readonly far = shell(true, this.uniforms)
  private readonly near = shell(false, this.uniforms)
  readonly quarry = new Quarry()
  private turn = 0
  private last = 0

  constructor() {
    this.group.add(this.far, this.near, this.beam)
    for (const part of [this.far, this.near]) part.onBeforeRender = (_r, _s, camera) => {
      this.eye.setFromMatrixPosition(camera.matrixWorld).sub(this.group.position).divideScalar(this.group.scale.x)
      // How far this eye is from the swarm needs more digits than a graphics chip keeps.
      this.uniforms.uGap.value = this.eye.lengthSq() - 1
    }
  }

  hide() { this.group.visible = this.field.visible = this.quarry.group.visible = false }

  update(stage: Stage, world: World, dots: number, dt: number) {
    const { uniforms: u, group } = this, { rig, headset } = stage, { ut, climb } = world, { ship } = rig
    const sun = stage.get('sun'), earth = stage.get('earth'), bands = climb?.bands(ut) ?? []
    group.visible = !!climb && world.get('sun').exists && bands.some((b) => b.half)
    this.field.visible = false
    this.quarry.group.visible = !!climb && world.get('sun').exists
    if (this.quarry.group.visible) this.quarry.update(stage, world, climb!.coverage(ut) / FULL, dots, dt)
    if (!group.visible) return
    group.position.copy(sun.rel)
    const size = stage.scale.distance(body('sun'), RADIUS)
    group.scale.setScalar(size)
    const share = u.uCover.value = climb!.coverage(ut) / FULL
    u.uTime.value += dt
    u.uHeat.value = infrared.value
    // As fast as they really go round, but never so fast that the eye loses them.
    this.turn += clamp((ut - this.last) / YEAR, -0.006 * dt, 0.006 * dt)
    this.last = ut
    const { turn } = this
    bands.forEach(({ arc, half }, k) => {
      u.uBands.value[k]!.w = half || -9
      u.uArcs.value[k]!.set(arc, euclideanModulo(-turn * PANELS, PANELS))
    })
    const open = climb!.choices.window && world.get('earth').exists
    v.subVectors(world.get('earth').position, world.get('sun').position).normalize()
    u.uWindow.value.set(v.x, v.y, v.z, open ? Math.cos(WINDOW) : 2)

    v.copy(headset.on ? headset.eye : rig.eye).sub(group.position).divideScalar(size)
    const range = v.length(), within = range < HULL * 1.002
    this.near.visible = range > 1
    this.near.material.side = within ? BackSide : FrontSide
    u.uInside.value = within ? size / 2 : 0
    // A little less than its disc, whose rim the depth buffer takes care of on a screen.
    u.uSun.value = sun.size / size * 0.99
    // Once it is closed, hide the orbits and marks behind it.
    this.near.material.depthWrite = share > 0.7 && !within

    this.beam.visible = open && !ship && stage.scale.realism < 0.5 && share > 0.3
    if (this.beam.visible) {
      const b = this.beam.material.uniforms, reach = earth.at.distanceTo(sun.at) / size
      this.beam.quaternion.setFromUnitVectors(up, v.subVectors(earth.at, sun.at).normalize())
      b.to!.value = reach * 1.7
      b.strength!.value = 0.34 * smoothstep(share, 0.3, 1)
    }
    const near = ship?.collectors
    u.uCells.value = 0
    if (near?.anchor) this.surround(stage, world, near, share)
  }

  private surround(stage: Stage, world: World, near: Collectors, share: number) {
    const { uniforms: u, field } = this, { rig } = stage, { anchor, phase, east, north, out } = near
    const eye = v.copy(rig.ship!.position).sub(anchor!.position)
    // The honeycomb at the eye. The view from a headset or a chase camera leans out by far less than one cell.
    const x = eye.dot(east) / CELL + phase.x, y = eye.dot(north) / CELL + phase.y, height = eye.dot(out)
    u.uCells.value = RADIUS / CELL
    u.uFill.value = field.material.uniforms.fill!.value = clamp(0.62 + 0.5 * share, 0, 0.985)
    u.uPhase.value.set(euclideanModulo(x, REPEAT), euclideanModulo(y, REPEAT * ROW))
    u.uEast.value.copy(east)
    u.uNorth.value.copy(north)
    const direction = v.subVectors(rig.ship!.position, world.get('sun').position).normalize(), patch = (SOLID + 4) * CELL / RADIUS
    field.visible = Math.abs(height) < CELL * (SOLID + 1) && world.climb!.covers(world, direction, patch)
    if (!field.visible) return
    // Cells are counted in rows, and every other row is shifted by half a cell.
    const row = Math.round(y / ROW), column = 2 * Math.round(x - (row % 2) / 2) + (row % 2)
    const f = field.material.uniforms
    f.masked!.value = !world.climb!.covers(world, direction, -patch)
    f.here!.value.copy(direction).addScaledVector(east, (column / 2 - x) * CELL / RADIUS).addScaledVector(north, (row * ROW - y) * CELL / RADIUS)
    f.base!.value.set(euclideanModulo(column, 2 * REPEAT), euclideanModulo(row, REPEAT))
    const here = rig.ship!.position
    field.position.copy(here).addScaledVector(east, (column / 2 - x) * CELL).addScaledVector(north, (row * ROW - y) * CELL).addScaledVector(out, -height)
      .multiplyScalar(UNIT).sub(rig.target)
    field.quaternion.setFromRotationMatrix(basis.makeBasis(east, north, out))
    field.scale.setScalar(CELL * UNIT)
    f.cover!.value = share
    f.time!.value = u.uTime.value
  }
}
