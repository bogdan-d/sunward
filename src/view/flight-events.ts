import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedBufferGeometry, MathUtils,
  Matrix4, Mesh, PlaneGeometry, Quaternion, type ShaderMaterial, Sphere, SphereGeometry, TorusGeometry, TubeGeometry, CatmullRomCurve3, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Stage } from './stage.ts'
import { calm } from './camera.ts'
import { additive, blend, paint } from './paint.ts'

/*
 * What the crew sees through the windows when something happens in flight. Every sighting is modelled in cabin metres
 * about its own middle, with the pilot towards +Z, and nothing in it reaches within 25 m of the pilot's eye.
 */

const uniforms = () => ({ uTime: { value: 0 }, uShow: { value: 0 }, uSun: { value: new Vector3() } })
type Uniforms = ReturnType<typeof uniforms>

/** Where the eye is in the model's own space, so that a turn of the head moves no highlight. */
const EYE = 'vec3 pilot() { return -(modelViewMatrix[3].xyz * mat3(modelViewMatrix)) / dot(modelViewMatrix[0], modelViewMatrix[0]); }'

const HASH = 'float hash(float n, float k) { return fract(sin(n*12.9898 + k*78.233)*43758.5453); }'

/**
 * Many glowing strands in one draw, as ribbons that face each eye. `strand` gives `vec3 path(float s, float n)`,
 * `float width(float s, float n)` and `vec4 tone(float s, float n)`. The picture then has `at`, across the ribbon from −1
 * to 1 and along it from 0 to 1, with `ink`, the tone. Strands thinner than a pixel dim instead of breaking up.
 */
function strands(count: number, steps: number, reach: number, u: Uniforms, strand: string, light: string) {
  const plane = new PlaneGeometry(2, 1, 1, steps), geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.attributes = plane.attributes
  geometry.instanceCount = count
  geometry.boundingSphere = new Sphere(new Vector3(), reach)
  const mesh = new Mesh(geometry, paint({
    uniforms: u, ...additive, side: DoubleSide, forceSinglePass: true,
    vertexShader: `
      uniform float uTime;
      varying vec2 at;
      varying vec4 ink;
      varying float dim;
      flat varying float which;
      ${HASH}
      ${strand}
      void main() {
        float s = uv.y, n = float(gl_InstanceID), unit = length(modelViewMatrix[0].xyz);
        at = vec2(position.x, s);
        ink = tone(s, n);
        which = n;
        vec3 p = path(s, n);
        // Work in metres: the scene's own units are too small to multiply together.
        vec3 eye = (modelViewMatrix * vec4(p,1.)).xyz / unit;
        vec3 along = mat3(modelViewMatrix) * (path(s+.004,n) - path(s-.004,n)) / unit;
        vec3 across = cross(eye, along);
        float w = width(s, n), least = .0017*length(eye), wide = max(w, least);
        dim = w / wide;
        eye += across * (position.x * wide / max(length(across), 1e-6));
        gl_Position = projectionMatrix * vec4(eye*unit, 1.);
      }`,
    fragmentShader: `
      uniform float uTime, uShow;
      varying vec2 at;
      varying vec4 ink;
      varying float dim;
      flat varying float which;
      ${HASH}
      float line(float sharp) { return max(0., exp(-sharp*at.x*at.x) - exp(-sharp)); }
      ${light}
      void main() { gl_FragColor = vec4(glow() * (uShow*dim), 1.); }`,
  }))
  mesh.renderOrder = 8
  return mesh
}

// ——— Meteors ———

/** Parallel tracks that seem to spread from one point. Each burns up along its length and leaves a cooling train. */
const meteors = (u: Uniforms) => [strands(56, 1, 46, u, `
  float turn(float n) { return uTime/mix(4.6,9.,hash(n,1.)) + hash(n,2.); }
  float span(float n) { float a = hash(n,3.); return mix(6.,30.,a*a); }
  vec3 path(float s, float n) {
    float lap = floor(turn(n)), k = mod(lap,64.)*3.;
    vec3 way = normalize(vec3(.8,-.43,.3) + .035*(vec3(hash(n,4.),hash(n,5.),hash(n,6.))-.5));
    vec3 from = vec3(54.,34.,40.) * (vec3(hash(n,7.+k),hash(n,8.+k),hash(n,9.+k))-.5) + vec3(0.,1.,-8.);
    return from + way * span(n) * (s-.5);
  }
  float width(float s, float n) { return mix(.2,.62,(span(n)-6.)/24.); }
  vec4 tone(float s, float n) { return vec4(fract(turn(n)), span(n), mix(4.6,9.,hash(n,1.)), hash(n,10.)); }`, `
  vec3 glow() {
    float life = ink.x, reach = ink.y, big = (reach-6.)/24.;
    float burn = mix(.22,.36,big), head = 1.04*life/burn; // the share of a turn spent alight
    float behind = (head-at.y)*reach, age = (head-at.y)*burn*ink.z;
    if (behind < -.5) return vec3(0.);
    float body = smoothstep(0.,.3,at.y)*(1.-smoothstep(.82,1.,at.y));
    float y = at.x / mix(.34, 1., exp(-.9*max(0.,behind)));
    float lead = smoothstep(-.4,.05,behind);
    float core = exp(-30.*y*y), halo = max(0.,exp(-4.*y*y)-.0183);
    vec3 hot = vec3(4.4,3.8,2.9)*core + vec3(.8,1.15,.95)*halo;
    vec3 wake = mix(vec3(.2,1.1,.82), vec3(.95,.34,.16), ink.w*ink.w)*(core*1.3+halo*.5);
    // Sodium and oxygen keep a faint train alight after the grain itself has gone.
    vec3 train = mix(vec3(.13,.42,.4),vec3(.34,.15,.3),smoothstep(.4,3.,age))*halo;
    float fade = 1.-smoothstep(burn,.96,life);
    return body*lead*(hot*exp(-1.25*max(0.,behind)) + wake*exp(-1.9*max(0.,age)) + 1.1*train*exp(-.5*max(0.,age))*fade)*mix(.75,1.3,big);
  }`)]

// ——— Solar storm ———

/** A slack rope of field lines, which both the bright filaments and the ions follow. */
const ROPE = `
  vec3 rope(float s, float r, float a) {
    float x = 2.*s-1., t = uTime;
    vec3 c = vec3(45.*x, 6.-12.*x*x + 2.6*sin(2.6*x+t*.13), -13.*x*x + 2.*sin(1.7*x-t*.09));
    // Gathered off centre, and frayed towards the ends where the lines run out into the solar wind.
    float swell = r*(.42 + .9*(x+.22)*(x+.22)) * (1.+.24*sin(3.1*x+a*5.-t*.17));
    float turn = a + 2.1*x + .5*sin(2.3*x+a*3.+t*.08) + t*.04;
    return c + swell*vec3(.34*x*sin(turn), sin(turn), cos(turn));
  }`

const storm = (u: Uniforms) => [strands(30, 60, 60, u, `
  ${ROPE}
  // The first six are broad sheets of thin plasma, the others fine lines through it.
  float shell(float n) { return n < 6. ? 5. : mix(1.2,10.5,hash(n,1.)); }
  vec3 path(float s, float n) { return rope(s, shell(n), n*2.39996); }
  float width(float s, float n) { return n < 6. ? 4.6 : mix(.1,.3,hash(n,2.)); }
  vec4 tone(float s, float n) {
    float r = (shell(n)-1.2)/9.3;
    vec3 c = r < .5 ? mix(vec3(1.35,.8,.36),vec3(1.05,.26,.14),r*2.) : mix(vec3(1.05,.26,.14),vec3(.3,.2,.72),r*2.-1.);
    return vec4(c, n < 6. ? -1. : hash(n,3.));
  }`, `
  vec3 glow() {
    float ends = smoothstep(.03,.42,at.y)*(1.-smoothstep(.58,.97,at.y));
    if (ink.a < -.5) {
      float grain = .5+.5*sin(at.y*21.+at.x*2.4+which*2.+uTime*.11);
      float soft = 1.-at.x*at.x;
      return mix(vec3(.5,.13,.07),vec3(.12,.11,.4),fract(which*.37))*(.07+.13*grain*grain)*soft*soft*ends;
    }
    // Knots of brightness drift along each line, slowly enough never to flicker.
    float knot = .5+.5*sin(at.y*mix(9.,17.,ink.a) - uTime*mix(.35,.8,ink.a) + which);
    return ink.rgb*ends*(line(22.)*(.16+1.7*knot*knot*knot) + line(3.2)*(.04+.24*knot*knot));
  }`), strands(130, 3, 60, u, `
  ${ROPE}
  vec3 path(float s, float n) {
    float h = fract(hash(n,1.) + uTime*mix(.018,.042,hash(n,2.)));
    float r = mix(1.,10.5,hash(n,3.)), a = hash(n,4.)*6.2832;
    float x = h + (s-.5)*mix(.006,.017,hash(n,5.));
    vec3 p = rope(x, r, a);
    // Charged particles gyrate about the line that carries them.
    float w = x*150. + n;
    return p + .32*vec3(0.,sin(w),cos(w));
  }
  float width(float s, float n) { return mix(.09,.2,hash(n,6.)); }
  vec4 tone(float s, float n) {
    float h = fract(hash(n,1.) + uTime*mix(.018,.042,hash(n,2.)));
    return vec4(mix(vec3(1.7,1.15,.7),vec3(.62,.8,1.9),hash(n,7.)), smoothstep(.04,.34,h)*(1.-smoothstep(.66,.96,h)));
  }`, `
  vec3 glow() { return ink.rgb*ink.a*(line(18.)*1.5+line(3.)*.3)*smoothstep(0.,.75,at.y)*(1.-smoothstep(.82,1.,at.y)); }`)]

// ——— Wreckage ———

const bone = 0xb7b9b4, slate = 0x46525c, steel = 0x76848e, ink = 0x10161d, rust = 0x9c4726, char = 0x1b1a1b, amber = 0xff9a3a
const FINISH = { plate: 0, cell: 1, foil: 2, inside: 3, lamp: 4 } as const

/** Repeatable scatter: the wreck looks the same to everyone who finds it. */
const scatter = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

function salvage() {
  const pieces: BufferGeometry[] = []
  const pivot = new Vector3()
  let spin = 0
  /** Everything added after this hangs about one point. A positive spin turns freely, a negative one only sways. */
  const hang = (x: number, y: number, z: number, rate: number) => { pivot.set(x, y, z); spin = rate }
  function add(g: BufferGeometry, color: number, finish: keyof typeof FINISH = 'plate') {
    const n = g.getAttribute('position').count, c = new Color(color)
    const tint = new Float32Array(n * 4), hinge = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      tint.set([c.r, c.g, c.b, FINISH[finish]], i * 4)
      hinge.set([pivot.x, pivot.y, pivot.z, spin], i * 4)
    }
    g.setAttribute('tint', new BufferAttribute(tint, 4))
    g.setAttribute('hinge', new BufferAttribute(hinge, 4))
    pieces.push(g)
  }
  const box = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, finish?: keyof typeof FINISH, roll = 0, yaw = 0) =>
    add(new BoxGeometry(w, h, d).rotateZ(roll).rotateY(yaw).translate(x, y, z), color, finish)
  /** A drum along X. `a` is the radius at the +X end. */
  const drum = (color: number, x: number, y: number, z: number, a: number, b: number, length: number, finish?: keyof typeof FINISH, sides = 24) =>
    add(new CylinderGeometry(a, b, length, sides).rotateZ(-Math.PI / 2).translate(x, y, z), color, finish)
  /** An open tube along X, torn at its +X end, or at the other for a negative length. */
  function torn(color: number, x: number, radius: number, length: number, rip: number, finish: keyof typeof FINISH) {
    const g = new CylinderGeometry(radius, radius, Math.abs(length), 32, 4, true).rotateZ(length > 0 ? -Math.PI / 2 : Math.PI / 2)
    const p = g.getAttribute('position'), end = length / 2
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getX(i) - end) > .01) continue
      const k = i % 33 % 32, out = scatter(k * 3.1 + rip)
      p.setX(i, end + Math.sign(length) * rip * (out - .55))
      const flare = 1 + .22 * (scatter(k + 40) - .35)
      p.setY(i, p.getY(i) * flare)
      p.setZ(i, p.getZ(i) * flare)
    }
    g.computeVertexNormals()
    add(g.translate(x, 0, 0), color, finish)
  }
  const cable = (color: number, r: number, ...points: [number, number, number][]) =>
    add(new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), 18, r, 5), color)
  return { pieces, hang, add, box, drum, torn, cable }
}

/** A small survey tug, broken amidships: the crew module to port, the tanks and engine to starboard. */
function* hulk() {
  const { pieces, hang, add, box, drum, torn, cable } = salvage()

  hang(-6.6, .2, 0, -.055)
  torn(bone, -5.6, 1.72, 4.6, 1.5, 'plate')
  torn(slate, -5.7, 1.56, 4.3, 1.1, 'inside')
  yield
  drum(slate, -4.2, 0, 0, .1, 1.55, .12, 'inside')
  drum(rust, -7.35, 0, 0, 1.755, 1.755, .34)
  drum(steel, -7.95, 0, 0, 1.72, 1.66, .22)
  drum(bone, -8.85, 0, 0, 1.66, 1.02, 1.6)
  drum(slate, -9.75, 0, 0, 1.02, .82, .24)
  drum(steel, -10.05, 0, 0, .74, .74, .42)
  drum(ink, -10.29, 0, 0, .56, .56, .08)
  yield
  // The windows of the flight deck, raked over the nose, with a sill above and below.
  for (let i = -2; i <= 2; i++) {
    const a = i * .4
    add(new BoxGeometry(.72, .1, .46).rotateZ(.39).translate(-8.85, 1.36, 0).rotateX(a + .5), ink, 'inside')
    add(new BoxGeometry(.82, .06, .05).rotateZ(.39).translate(-8.85, 1.37, .29).rotateX(a + .5), steel)
  }
  for (let i = 0; i < 4; i++) add(new CylinderGeometry(.2, .2, .08, 14).rotateX(Math.PI / 2).translate(-6.6 + i * .72, .28, 1.71), ink, 'inside')
  box(rust, -5.6, -1.7, 0, 2.6, .12, .9)
  box(slate, -6.4, -1.86, 0, 1.4, .3, .6)
  yield
  // A high-gain dish knocked off its axis.
  add(new CylinderGeometry(.05, .05, 1.5, 6).rotateZ(-.3).translate(-6.3, 2.35, -.3), steel)
  add(new SphereGeometry(1.15, 20, 6, 0, Math.PI * 2, 0, .85).rotateX(-1.9).rotateZ(.5).translate(-6.0, 2.3, .55), bone)
  box(amber, -7.35, 1.82, .3, .16, .12, .16, 'lamp')
  yield
  cable(ink, .05, [-4.3, .7, .3], [-3, 1.2, .8], [-2.2, .3, 1.2], [-1.7, -.5, .9])
  yield
  cable(rust, .04, [-4.4, -.6, .5], [-3.2, -1.4, .9], [-2.5, -1.2, .4], [-2.1, -2, .1])

  yield
  hang(4.5, -.4, 0, -.035)
  torn(bone, 1.5, 1.62, -2.6, 1.7, 'plate')
  torn(slate, 1.6, 1.47, -2.4, 1.2, 'inside')
  drum(steel, 2.86, 0, 0, 1.68, 1.68, .28)
  yield
  // An open truss carries what is left of the tanks.
  for (const [y, z] of [[.95, .95], [.95, -.95], [-.95, .95], [-.95, -.95]] as const) {
    box(steel, 5.3, y, z, 4.8, .13, .13)
    for (let i = 0; i < 3; i++) box(slate, 3.75 + i * 1.55, 0, z, .09, 2.3, .09, 'plate', (i % 2 ? 1 : -1) * .66)
  }
  for (let i = 0; i < 4; i++) for (const y of [-.95, .95]) box(slate, 3 + i * 1.55, y, 0, .11, .11, 1.95)
  yield
  add(new SphereGeometry(1.02, 24, 14).translate(4.15, .1, 0), 0xc99a4a, 'foil')
  // The after tank burst. The hole in its side is where the frost comes from.
  add(new SphereGeometry(1.06, 24, 12, 2.74, 4.6).translate(6.35, .05, 0), 0xc99a4a, 'foil')
  yield
  drum(slate, 7.95, 0, 0, 1.32, 1.5, .7)
  drum(rust, 8.42, 0, 0, 1.36, 1.36, .22)
  drum(steel, 8.95, 0, 0, .62, 1.05, .85)
  add(new CylinderGeometry(1.3, .42, 1.9, 28, 5, true).rotateZ(-Math.PI / 2).translate(10.2, 0, 0), char, 'inside')
  yield
  add(new TorusGeometry(1.3, .05, 6, 28).rotateY(Math.PI / 2).translate(11.15, 0, 0), steel)
  for (const s of [-1, 1]) {
    drum(steel, 9.45, s * 1.05, .65, .26, .1, .62, 'plate', 12)
    // Radiators edge-on to the hull.
    box(slate, 7.7, 0, s * 2.35, 1.5, .06, 1.9)
    for (let i = 0; i < 4; i++) box(bone, 7.7, .045, s * (1.75 + i * .4), 1.4, .03, .05)
  }

  /** One rigid leaf of an array, hinge edge at the bottom. */
  const leaf = (x: number, y: number, z: number, roll = 0, yaw = 0) => {
    const place = new Matrix4().makeRotationZ(roll).premultiply(new Matrix4().makeRotationY(yaw)).setPosition(x, y, z)
    const put = (w: number, h: number, d: number, dx: number, dy: number, dz: number, color: number, finish?: keyof typeof FINISH) =>
      add(new BoxGeometry(w, h, d).translate(dx, dy, dz).applyMatrix4(place), color, finish)
    put(2.7, 1.9, .05, 0, 1, 0, 0x17386f, 'cell')
    for (const s of [-1, 1]) {
      put(.07, 2, .11, s * 1.38, 1, 0, steel)
      put(2.8, .07, .11, 0, 1 + s * .98, 0, steel)
    }
  }
  yield
  // The upper wing is whole but bent where the blow folded it. The lower one snapped off after its first leaf.
  box(steel, 5.3, 1.6, 0, .2, 1.5, .2)
  drum(slate, 5.3, 1.95, 0, .26, .26, .7)
  leaf(5.3, 2.35, 0, 0, .3)
  leaf(5.3, 4.4, 0, 0, .3)
  yield
  leaf(5.27, 6.45, .04, -.22, .38)
  leaf(5.72, 8.42, .1, -.46, .55)
  box(steel, 5.3, -1.6, 0, .2, 1.5, .2)
  leaf(5.3, -2.35, 0, Math.PI, .3)
  yield
  cable(ink, .035, [5.9, -4.3, 0], [6.4, -5, .5], [5.8, -5.7, .8], [6.3, -6.3, .4])

  yield
  hang(3.4, -6.8, 1.5, .05)
  leaf(3.4, -6.8, 1.5, 2.5, .7)
  hang(-.9, 4.9, -2, .038)
  leaf(-.9, 4.9, -2, .8, -.6)
  yield
  hang(-1, -3.3, 1.2, .07)
  add(new CylinderGeometry(1.72, 1.72, 2.3, 9, 1, true, 0, 1.35).rotateZ(-Math.PI / 2).translate(-1, -4.6, .3), bone, 'inside')
  // Plating, struts and insulation that the break threw clear.
  for (let i = 0; i < 38; i++) {
    if (!(i % 6)) yield
    const r = 1.6 + 6.2 * scatter(i), a = scatter(i + 50) * Math.PI * 2, x = -1 + 7 * (scatter(i + 100) - .5)
    const y = r * Math.sin(a), z = r * Math.cos(a) * .8, size = .14 + .5 * scatter(i + 150) ** 3
    hang(x, y, z, .06 + .22 * scatter(i + 200))
    if (i % 4 === 0) box(steel, x, y, z, size * 3.4, .06, .08)
    else {
      const g = new CylinderGeometry(size, size * 1.2, .035, 3 + i % 3)
      add(g.scale(1, 1, .5 + scatter(i + 250)).rotateX(a).rotateZ(i).translate(x, y, z), [bone, slate, 0xc99a4a][i % 3]!, i % 3 === 2 ? 'foil' : 'plate')
    }
  }
  yield
  const g = mergeGeometries(pieces)
  g.boundingSphere = new Sphere(new Vector3(), 17)
  return g
}

const wreck = (u: Uniforms, geometry: BufferGeometry) => {
  const hull = new Mesh(geometry, paint({
    uniforms: u, side: DoubleSide,
    vertexShader: `
      attribute vec4 tint, hinge;
      uniform float uTime;
      varying vec4 coat;
      varying vec3 at, n;
      varying vec2 skin;
      varying vec3 view;
      ${HASH}
      ${EYE}
      void main() {
        coat = tint;
        at = position;
        skin = uv;
        float k = hinge.x + 3.*hinge.y + 7.*hinge.z;
        vec3 axis = normalize(vec3(hash(k,1.),hash(k,2.),hash(k,3.)) - .5);
        float a = hinge.w > 0. ? uTime*hinge.w : -hinge.w*sin(uTime*.11 + k);
        vec3 p = position - hinge.xyz, c = vec3(cos(a),sin(a),1.-cos(a));
        p = p*c.x + cross(axis,p)*c.y + axis*dot(axis,p)*c.z;
        n = normal*c.x + cross(axis,normal)*c.y + axis*dot(axis,normal)*c.z;
        p += hinge.xyz + (hinge.w > 0. ? .35*sin(uTime*.05 + k)*axis : vec3(0.));
        view = pilot() - p;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      uniform vec3 uSun;
      uniform float uTime, uShow;
      varying vec4 coat;
      varying vec3 at, n;
      varying vec2 skin;
      varying vec3 view;
      float cell(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float seam(vec2 p, float w) {
        vec2 px = fwidth(p), d = .5-abs(fract(p)-.5), l = 1.-smoothstep(vec2(w),w+px*1.3,d);
        return max(l.x,l.y) * (1.-smoothstep(.3,.9,max(px.x,px.y)));
      }
      void main() {
        vec3 N = normalize(gl_FrontFacing ? n : -n), V = normalize(view), H = normalize(uSun+V), base = coat.rgb;
        float key = max(0.,dot(N,uSun)), gloss = pow(max(0.,dot(N,H)),26.);
        float shine = .22, rim = pow(1.-abs(dot(N,V)),3.);
        // Soot spreads from the break in the hull, and the inside of a broken shell gets little light.
        float soot = (1.-smoothstep(1.2,4.6,abs(at.x+1.1)+.5*sin(at.y*2.3+at.z*1.7))) * (1.-smoothstep(2.,3.4,length(at.yz)));
        if (coat.a < .5) {
          vec2 q = vec2(at.x*1.15, atan(at.y,at.z)*2.55);
          base *= .86 + .2*cell(floor(q)) - .42*seam(q,.012);
        } else if (coat.a < 1.5) {
          vec2 q = skin*vec2(6.,4.);
          float lost = step(.86,cell(floor(q)+floor(at.xy*.45)));
          base = mix(base*(.8+.5*cell(floor(q)+9.)), vec3(.012,.014,.02), lost);
          base += vec3(.26,.27,.25)*seam(q,.025)*(1.-lost);
          shine = lost > .5 ? .02 : .9;
        } else if (coat.a < 2.5) {
          N = normalize(N + .5*sin(at.yzx*9. + 2.*sin(at.zxy*7.)));
          key = max(0.,dot(N,uSun));
          gloss = pow(max(0.,dot(N,H)),12.);
          shine = 1.1;
        } else if (coat.a < 3.5) {
          base *= gl_FrontFacing ? .8 : .35;
          shine = .3;
        }
        base *= 1.-.82*soot;
        vec3 light = base*(vec3(1.5,1.38,1.2)*key + vec3(.1,.14,.2)*(.62+.38*N.y));
        light += vec3(1.,.93,.8)*gloss*shine*(1.-soot) + vec3(.035,.055,.085)*rim;
        // The last battery still turns over one beacon, slow and never quite dark.
        if (coat.a > 3.5) light = coat.rgb*(1.1+.9*sin(uTime*.9));
        gl_FragColor = vec4(light*uShow, 1.);
      }`,
  }))
  // Frozen propellant glitters as it leaves the burst tank.
  const frost = strands(64, 1, 20, u, `
    vec3 path(float s, float n) {
      float h = fract(hash(n,1.) + uTime*mix(.012,.026,hash(n,2.)));
      vec3 way = normalize(vec3(-.25,.55,.45) + .75*(vec3(hash(n,3.),hash(n,4.),hash(n,5.))-.5));
      return vec3(6.35,.4,.5) + way*(h*11. + (s-.5)*.16);
    }
    float width(float s, float n) { return mix(.035,.09,hash(n,6.)); }
    vec4 tone(float s, float n) {
      float h = fract(hash(n,1.) + uTime*mix(.012,.026,hash(n,2.)));
      return vec4(vec3(.72,.92,1.15)*(.45+.4*sin(uTime*.7+n*2.)), smoothstep(0.,.06,h)*(1.-h));
    }`, `
    vec3 glow() { float y = 2.*at.y-1.; return ink.rgb*ink.a*line(5.)*max(0.,1.-y*y); }`)
  return [hull, frost]
}

// ——— Unknown contact ———

/** One curved petal of a spindle, tapering to a point at both ends. The vertex shader bends it round the axis. */
function petal() {
  const high = 36, round = 10, points: number[] = [], faces: number[] = []
  for (let i = 0; i <= high; i++) for (let j = 0; j < round; j++) {
    const a = j / round * 2 * Math.PI
    points.push(Math.cos(a), i / high, Math.sin(a))
    if (i === high) continue
    const p = i * round + j, q = i * round + (j + 1) % round
    faces.push(p, p + round, q, q, p + round, q + round)
  }
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  g.setIndex(faces)
  g.instanceCount = 12
  g.boundingSphere = new Sphere(new Vector3(), 13)
  return g
}

const contact = (u: Uniforms) => [new Mesh(petal(), paint({
  uniforms: u,
  vertexShader: `
    uniform float uTime;
    varying vec3 n, view, at;
    ${EYE}
    // Seven outer petals and five inner ones turn against each other. The shell opens and closes like a slow breath.
    vec3 shape(vec3 p) {
      float id = float(gl_InstanceID), v = p.y, inner = step(6.5,id);
      float many = mix(7.,5.,inner), k = inner > .5 ? id-7. : id;
      float body = pow(max(0.,sin(3.14159*v)),.72), open = .5+.5*sin(uTime*.23 - 1.6*v - 1.2*inner);
      float a = 6.28318*k/many + mix(1.5,-2.1,inner)*(v-.5) + uTime*mix(.05,-.075,inner);
      float r = mix(3.1,1.65,inner)*body*(.86+.3*open) + .05;
      float half_ = 6.28318/many*mix(.34,.27,inner)*body;
      a += p.x*half_;
      r += p.z*.15*body + .24*body*p.x;
      return vec3(r*cos(a), (v-.5)*mix(20.,14.5,inner), r*sin(a));
    }
    void main() {
      vec3 p = position, o = shape(p);
      float t = atan(p.z,p.x);
      vec3 round_ = shape(vec3(cos(t+.05),p.y,sin(t+.05))) - shape(vec3(cos(t-.05),p.y,sin(t-.05)));
      float v = clamp(p.y,.02,.98);
      vec3 up = shape(vec3(p.x,v+.01,p.z)) - shape(vec3(p.x,v-.01,p.z));
      n = cross(up, round_);
      view = pilot() - o;
      at = vec3(o.xz, p.y);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(o,1.);
    }`,
  fragmentShader: `
    uniform float uTime, uShow;
    varying vec3 n, view, at;
    void main() {
      vec3 N = normalize(n), V = normalize(view);
      float face = max(0.,dot(N,V)), rim = pow(1.-face,3.);
      // Black glass under a film a few wavelengths thick, so its colour depends on where you look from.
      vec3 film = .5+.5*cos(6.28318*(vec3(.0,.3,.58) + 1.15*face + 1.4*at.z));
      film = mix(vec3(dot(film,vec3(.33))), film, .55);
      vec3 light = vec3(.012,.016,.026) + film*(.022+.95*rim)*vec3(.62,.76,1.);
      vec3 H = normalize(V + normalize(vec3(-.5,.75,.45)));
      light += vec3(.85,.93,1.)*pow(max(0.,dot(N,H)),70.)*.9;
      // One thin band of light climbs the shell.
      float band = abs(fract(at.z*1.5 - uTime*.045)-.5);
      light += vec3(.25,.95,.86)*exp(-9000.*band*band)*.8;
      gl_FragColor = vec4(light*uShow,1.);
    }`,
})), strands(4, 40, 14, u, `
  vec3 path(float s, float n) {
    float v = 2.*s-1., a = 2.0944*n + 5.*v + uTime*.3, r = n < 3. ? .55*(1.-v*v) : 0.;
    return vec3(r*cos(a), 11.5*v, r*sin(a));
  }
  float width(float s, float n) { return n < 3. ? .14 : 1.5; }
  vec4 tone(float s, float n) { return vec4(n < 3. ? vec3(2.6,2.,1.2) : vec3(.3,.62,.55), 1.); }`, `
  vec3 glow() { float v = 2.*at.y-1.; return ink.rgb*line(which < 2.5 ? 9. : 3.5)*pow(1.-v*v,2.)*(.85+.15*sin(9.*v-uTime*.8)); }`)]

// ——— Transmission ———

/** Wavefronts of 2, 3, 5, 7 and 11 arcs leave a point source, each with a faint echo. Nobody could mistake them for nature. */
const transmission = (u: Uniforms) => [strands(12, 96, 32, u, `
  const vec3 source = vec3(-13.,6.,-15.), way = vec3(.7526,-.3011,.5857);
  float gone(float n) { return fract(mod(n,5.)*.2 - .04*floor(n/5.) + uTime*.028); }
  vec3 path(float s, float n) {
    if (n > 10.5) return source + vec3(1.6*(s-.5),0.,0.);
    if (n > 9.5) return source + way*(36.*s);
    float d = gone(n), a = 6.28318*s + (mod(mod(n,5.),2.)-.5)*uTime*.07 + mod(n,5.);
    vec3 x = normalize(cross(way,vec3(0.,1.,0.))), y = cross(x,way);
    return source + way*(36.*d - 1.6*sin(3.14159*d)) + (.35+8.6*d)*(x*cos(a)+y*sin(a));
  }
  float width(float s, float n) { return n > 10.5 ? .8 : n > 9.5 ? .1 : .13+.55*gone(n); }
  vec4 tone(float s, float n) {
    if (n > 9.5) return vec4(.8,1.2,1.5,1.);
    float d = gone(n);
    return vec4(mix(vec3(.5,1.25,1.45),vec3(.72,.42,1.3),d), smoothstep(0.,.08,d)*pow(1.-d,1.1)*(n < 5. ? 1.25 : .4));
  }`, `
  vec3 glow() {
    if (which > 10.5) { float r2 = at.x*at.x + 4.*(at.y-.5)*(at.y-.5); return ink.rgb*(3.*exp(-60.*r2) + .5*max(0.,exp(-5.*r2)-.0067)); }
    if (which > 9.5) return ink.rgb*line(5.)*.35*pow(1.-at.y,2.);
    int k = int(mod(which,5.)+.5);
    float primes = k == 0 ? 2. : k == 1 ? 3. : k == 2 ? 5. : k == 3 ? 7. : 11.;
    float arc = abs(fract(at.y*primes)-.5)*2., soft = .035*primes;
    float on = 1.-smoothstep(.7-soft,.7+soft*.2,arc);
    return ink.rgb*ink.a*((line(26.)*1.7 + line(3.)*.3)*on + line(26.)*.09);
  }`)]

// ——— Anomaly ———

/**
 * Circles that link without ever touching: the fibres of a sphere in four dimensions, seen from just outside it. A slow
 * turn through the fourth folds the whole figure through itself, yet it never leaves a ball of eleven metres.
 */
const anomaly = (u: Uniforms) => [strands(33, 72, 13, u, `
  vec3 path(float s, float n) {
    float layer = mod(n,3.), base = 6.28318*floor(n/3.)/11., t = 6.28318*s;
    float eta = .42 + .37*layer + .05*sin(uTime*.17+layer);
    vec4 p = vec4(cos(eta)*cos(t+base), cos(eta)*sin(t+base), sin(eta)*cos(t), sin(eta)*sin(t));
    float a = uTime*.12, b = uTime*.071+.6;
    p.xw = mat2(cos(a),sin(a),-sin(a),cos(a))*p.xw;
    p.yz = mat2(cos(b),sin(b),-sin(b),cos(b))*p.yz;
    return p.xyz*(9.3/(1.36-p.w));
  }
  float width(float s, float n) { return .055 + .012*length(path(s,n)); }
  vec4 tone(float s, float n) {
    float layer = mod(n,3.);
    vec3 c = layer < .5 ? vec3(1.35,.78,.42) : layer < 1.5 ? vec3(.95,.24,.72) : vec3(.2,.5,1.25);
    return vec4(c*mix(.45,1.15,smoothstep(-9.,9.,path(s,n).z)), 1.);
  }`, `
  vec3 glow() {
    float run = .5+.5*cos(6.28318*(at.y - uTime*.05) + which*2.39996);
    return ink.rgb*(line(20.)*(.07+1.7*run*run*run*run) + line(3.)*(.03+.26*run*run));
  }`)]

// ——— A quiet mark on a real craft ———

/** A small breath of light behind the ship in trouble. It has no lines, so it cannot pass for an instrument. */
const ping = (tint: string) => (u: Uniforms) => [strands(1, 1, 4, u, `
  float swell() { return .5-.5*cos(uTime*1.4); }
  vec3 path(float s, float n) { return vec3((3.+1.6*swell())*(s-.5),0.,0.); }
  float width(float s, float n) { return 1.5+.8*swell(); }
  vec4 tone(float s, float n) { return vec4(${tint}, .55+.45*swell()); }`, `
  vec3 glow() {
    float r2 = at.x*at.x + 4.*(at.y-.5)*(at.y-.5);
    return ink.rgb*ink.a*(1.2*exp(-90.*r2) + .3*max(0.,exp(-5.*r2)-.0067));
  }`)]

/** How far off each one is, in cabin metres, and what it is made of. */
const SIGHTINGS = {
  meteors: [58, meteors], storm: [68, storm], wreck: [50, null], contact: [52, contact], transmission: [54, transmission], anomaly: [46, anomaly],
  distress: [48, ping('1.5,.75,.2')], failure: [48, ping('1.6,.42,.2')], evacuation: [48, ping('.35,1.25,1.05')],
} as const satisfies Record<string, readonly [number, null | ((u: Uniforms) => Mesh<BufferGeometry, ShaderMaterial>[])]>
type Sighting = keyof typeof SIGHTINGS
const known = (kind: string): kind is Sighting => Object.hasOwn(SIGHTINGS, kind)

/** Light on the wreck when nobody says where the Sun is: high over the pilot's left shoulder. */
const LAMP = new Vector3(-.5, .62, .6).normalize()
const inverse = new Quaternion(), turn = new Quaternion(), basis = new Matrix4()
const heading = new Vector3(), up = new Vector3(), origin = new Vector3()

/** At most one sighting shows at a time. Each is built once and kept, and costs one or two draws. */
export class Sightings {
  private readonly built = new Map<Sighting, { group: Group; meshes: Mesh<BufferGeometry, ShaderMaterial>[]; u: Uniforms }>()
  private readonly pending = (Object.keys(SIGHTINGS) as Sighting[]).filter(kind => kind !== 'wreck')
  private building: ReturnType<typeof hulk> | undefined = hulk()
  private shown?: Sighting
  /** Seconds this one has been in view, and the slower clock that moves it. */
  private age = 0
  private time = 0
  /** The sighting's own attitude in the world, so that a turning ship does not turn it too. */
  private readonly frame = new Quaternion()
  private readonly last = new Vector3()

  /** Spread geometry and program setup across frames before the first automatic call. */
  prepare(stage: Stage) {
    const kind = this.pending.pop()
    if (kind) {
      const u = uniforms()
      this.install(stage, kind, SIGHTINGS[kind][1](u), u)
      return
    }
    const part = this.building?.next()
    if (!part?.done) return
    this.building = undefined
    const u = uniforms()
    this.install(stage, 'wreck', wreck(u, part.value), u)
  }

  private install(stage: Stage, kind: Sighting, meshes: Mesh<BufferGeometry, ShaderMaterial>[], u: Uniforms) {
    const group = new Group()
    group.add(...meshes)
    group.visible = false
    group.name = kind
    const ready = () => this.built.set(kind, { group, meshes, u })
    const warm = stage.prepareModel(group)
    if (warm) void warm.then(ready, ready)
    else ready()
  }

  /** `direction` and `sun` are unit vectors in the world. `dt` is zero while the flight is paused. */
  update(root: Group, kind: string | undefined, direction: Vector3, dt: number, vr: boolean, sun?: Vector3) {
    const next = kind !== undefined && known(kind) && this.built.has(kind) ? kind : undefined
    if (next !== this.shown) {
      if (this.shown) this.built.get(this.shown)!.group.visible = false
      this.shown = next
      this.age = this.time = 0
      if (next) {
        // Set it upright as the pilot sees it, then leave it at rest among the stars.
        up.set(0, 1, 0).applyQuaternion(root.quaternion)
        this.frame.setFromRotationMatrix(basis.lookAt(origin, direction, up))
        this.last.copy(direction)
      }
    }
    if (!next) return
    const { group, meshes, u } = this.built.get(next)!
    if (group.parent !== root) root.add(group)
    group.visible = true
    this.age += dt
    this.time += dt * (vr || calm.matches ? .55 : 1)
    // Follow a moving bearing by the shortest turn, which has no pole to flip over.
    this.frame.premultiply(turn.setFromUnitVectors(this.last, direction)).normalize()
    this.last.copy(direction)

    inverse.copy(root.quaternion).invert()
    group.position.copy(heading.copy(direction).applyQuaternion(inverse)).multiplyScalar(SIGHTINGS[next][0])
    group.quaternion.multiplyQuaternions(inverse, this.frame)
    u.uTime.value = this.time
    u.uShow.value = MathUtils.smoothstep(this.age, 0, 2.5)
    for (const mesh of meshes) blend(mesh.material, vr)
    if (next !== 'wreck') return
    const hull = meshes[0]!
    hull.rotation.set(.32 + .1 * Math.sin(this.time * .031), -.42 + this.time * .011, .2 + this.time * .006)
    const light = u.uSun.value
    if (sun?.lengthSq()) light.copy(sun).applyQuaternion(turn.copy(this.frame).invert())
    else light.copy(LAMP)
    light.applyQuaternion(turn.copy(hull.quaternion).invert())
  }
}
