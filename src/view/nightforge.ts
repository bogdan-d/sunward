import { BackSide, BufferAttribute, BufferGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide, FrontSide, Group, InstancedMesh, MathUtils, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, Quaternion, Vector3, type IUniform, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { LOOKS } from '../data/looks.ts'
import { templateOf } from '../sim/experiment.ts'
import { LANCES, MELTDOWN, MUZZLE, type Nightforge, type Wreck } from '../sim/nightforge.ts'
import { starTemperature } from '../sim/thermal.ts'
import { AU, type World } from '../sim/world.ts'
import { ROUND } from './ball.ts'
import { calm } from './camera.ts'
import { trackEye } from './eye.ts'
import { QUEST } from './headset.ts'
import { lightsAt, starColor } from './lighting.ts'
import { order } from './loader.ts'
import { noiseGlsl } from './noise.ts'
import { STAR, stationModel } from './nightforge-model.ts'
import { additive, paint } from './paint.ts'
import { UNITS_PER_AU } from './scale.ts'
import { pieces, type Fracture } from './shards.ts'
import type { Stage } from './stage.ts'

const { clamp, damp, smoothstep } = MathUtils
/** Scene units per kilometre in flight, where everything is drawn to scale. */
export const UNIT = UNITS_PER_AU / AU
const veil = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const

/** Cooling from white through gold and orange to a dull red. */
const EMBER = `
  vec3 ember(float t) {
    t = clamp(t, 0., 1.);
    return vec3(1., .03 + .72 * t * t, .006 + .52 * t * t * t * t) * t * (.3 + 1.75 * t * t);
  }
  // Plasma runs from violet through blue to a pale gold heart.
  vec3 plasma(float t) {
    t = clamp(t, 0., 1.);
    return mix(vec3(.3, .16, 1.), mix(vec3(.35, .75, 1.6), vec3(1.7, 1.4, 1.05), smoothstep(.55, 1., t)), smoothstep(.12, .6, t)) * t * (.25 + 1.5 * t);
  }`

/** The beam as one ribbon, turned towards each eye. Its points crowd towards the near end. */
export function lance() {
  const mesh = new Mesh(new PlaneGeometry(1, 2, 40, 1), paint({
    ...additive,
    uniforms: {
      from: { value: new Vector3() }, to: { value: new Vector3() }, width: { value: new Vector3() }, reach: { value: 1 }, head: { value: 0 },
      power: { value: 0 }, time: { value: 0 }, core: { value: new Color() }, strand: { value: new Color() },
    },
    vertexShader: `
      uniform vec3 from, to, width;
      uniform float reach, head;
      varying float across, along;
      void main() {
        float k = log(1. + reach), share = (exp(k * uv.x) - 1.) / reach * head;
        vec3 a = (modelViewMatrix * vec4(from, 1.)).xyz, b = (modelViewMatrix * vec4(to, 1.)).xyz;
        vec3 at = mix(a, b, share), side = cross(b - a, at);
        across = position.y;
        along = share * reach;
        float w = max(mix(width.x, width.y, share), -at.z * .0028);
        at += normalize(side) * w * across * 2.6;
        gl_Position = projectionMatrix * vec4(at, 1.);
      }`,
    fragmentShader: `
      uniform float power, time;
      uniform vec3 core, strand;
      varying float across, along;
      void main() {
        float r = abs(across) * 2.6, phase = along * 2.4 - time * 21.;
        float fine = 1. - smoothstep(.5, 2.4, fwidth(phase));
        float middle = exp(-7. * r * r), halo = exp(-2.3 * r) * smoothstep(2.6, 1.4, r);
        // Two filaments wind around the core. Far away they blur into the sheath.
        float one = exp(-26. * square(across * 2.6 - .82 * sin(phase))), two = exp(-26. * square(across * 2.6 + .82 * sin(phase)));
        float wound = mix(.34 * smoothstep(1.3, .2, r), one * (.6 + .4 * cos(phase)) + two * (.6 - .4 * cos(phase)), fine);
        float pulse = 1. + .16 * sin(along * .7 - time * 13.);
        gl_FragColor = vec4(power * pulse * (core * (middle + .16 * halo) + strand * (wound + .3 * halo)), 1.);
      }`.replaceAll('square(', 'sq(').replace('void main', 'float sq(float x) { return x * x; }\n      void main'),
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  return mesh
}

/** Glows that face each eye, all in one draw: where they are, how large, and the colour. */
export function flares(most = 6) {
  const mesh = new InstancedMesh(new PlaneGeometry(2, 2), paint({
    ...additive,
    vertexShader: `
      varying vec2 p;
      varying vec3 tint;
      void main() {
        p = position.xy;
        tint = instanceColor;
        vec4 at = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
        float size = instanceMatrix[0].x;
        // Step towards the eye, so a glow on a surface is not cut in half by it.
        at.xyz *= 1. - min(.5, size * instanceMatrix[1].y / max(length(at.xyz), 1e-12));
        at.xy += p * size;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec3 tint;
      void main() {
        float r = length(p), fall = max(0., 1. - r);
        float light = .3 * fall * fall + 1.3 * pow(fall, 6.) + 3. * pow(fall, 26.);
        gl_FragColor = vec4(tint * light + vec3(dot(tint, vec3(.4))) * pow(fall, 14.), 1.);
      }`,
  }), most)
  mesh.frustumCulled = false
  mesh.renderOrder = 7
  mesh.setColorAt(0, new Color()) // the shader is compiled before the first glow, and three only declares colours that exist
  const matrix = new Matrix4(), color = new Color()
  let count = 0
  return {
    mesh,
    begin() { count = 0 },
    draw(at: Vector3, size: number, tint: Color, strength: number, lift = .5) {
      if (strength <= .002 || count === mesh.instanceMatrix.count) return
      matrix.makeScale(size, lift, 1).setPosition(at)
      mesh.setMatrixAt(count, matrix)
      mesh.setColorAt(count++, color.copy(tint).multiplyScalar(strength))
    },
    end() {
      mesh.visible = count > 0
      mesh.count = count
      if (count) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
    },
  }
}

/** Fractures that spread from the wound over the living surface until the light inside comes through everywhere. */
function wounds() {
  const mesh = new Mesh<BufferGeometry, ShaderMaterial>(ROUND.at(200), paint({
    ...veil, side: FrontSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6,
    uniforms: { site: { value: new Vector3(0, 1, 0) }, heat: { value: 0 }, melt: { value: 0 }, time: { value: 0 }, firing: { value: 0 }, star: { value: 0 } },
    vertexShader: `
      uniform float melt;
      varying vec3 at, n, eye;
      void main() {
        at = normalize(position);
        n = normalMatrix * normal;
        float heave = sin(at.x * 5. + 2. * at.y) * sin(at.z * 6. - at.x * 3.);
        vec4 p = modelViewMatrix * vec4(position * (1.0008 + melt * melt * (.045 + .03 * heave)), 1.);
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: noiseGlsl + EMBER + `
      uniform vec3 site;
      uniform float heat, melt, time, firing, star;
      varying vec3 at, n, eye;
      void main() {
        vec3 p = normalize(at);
        float facing = max(dot(normalize(n), normalize(eye)), 0.);
        float away = acos(clamp(dot(p, site), -1., 1.));
        float low = noise(p * 2.6 + 3.);
        // The front runs ahead along weak seams and reaches the far side just before the core gives way.
        float front = heat * 3.7 + .5 * low - away;
        float reached = smoothstep(0., .8, front);
        vec3 q = p * 4.2 + .5 * low;
        float a = noise(q), b = noise(q * 2.7 + 7.);
        float wide = .02 + .055 * reached * heat + .3 * melt;
        float px = fwidth(a) + .002;
        float seam = 1. - smoothstep(wide * .35, wide + px, abs(a + .24 * b));
        float hair = (1. - smoothstep(.03, .1 + 2. * px, abs(b + .3 * a))) * smoothstep(.25, .9, reached * heat);
        float slow = .86 + .14 * sin(time * 2.2 + 5. * low);
        // Light from below: first in the cracks, then through the thinning crust itself.
        float deep = heat * heat * reached * (.32 + .5 * low);
        float glow = reached * (seam * (.55 + .45 * heat) + .5 * hair) * slow + .4 * max(deep, 0.) + melt * (.34 + .55 * a + .3 * b);
        float strike = firing * exp(-away * away * 90.) * 1.3 + exp(-away * away * 14.) * (.25 * firing + .7 * heat);
        float ripple = firing * exp(-6. * away) * (.5 + .5 * sin(away * 52. - time * 9.)) * .4;
        float opposite = 3.14159 - away;
        float exit = smoothstep(.55, 1., heat) * exp(-opposite * opposite * 26.);
        float t = glow * .8 + strike + ripple + exit;
        vec3 light = ember(t);
        // A star has no crust to darken. It tears open into blue-white instead.
        light = mix(light, plasma(t * .8), star);
        float rim = pow(max(0., 1. - facing), 3.) * heat * reached;
        light += mix(vec3(1.2, .32, .06), vec3(.4, .7, 1.8), star) * rim * (.5 + 1.6 * melt);
        float scorch = clamp(reached * heat * (.35 + .45 * (1. - seam)) + melt * 1.5, 0., 1.) * (1. - .75 * star * (1. - melt));
        gl_FragColor = vec4(light, scorch);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  return mesh
}

/** The crust itself, map and all, coming apart into plates and then into chunks. */
function crust(cut: Fracture) {
  const { geometry, sort } = pieces(cut)
  const mesh = new Mesh(geometry, paint({
    side: FrontSide,
    uniforms: {
      age: { value: 0 }, site: { value: new Vector3(0, 1, 0) }, sun: { value: new Vector3() }, light: { value: new Color() },
      map: { value: null }, tint: { value: new Color(1, 1, 1) }, gas: { value: 0 }, star: { value: 0 }, axes: { value: new Vector3(1, 1, 1) },
    },
    vertexShader: `
      attribute vec3 chunk, plate;
      attribute vec2 kind;
      uniform float age, gas;
      uniform vec3 site, axes;
      varying vec3 home, at, n;
      varying vec2 what;
      vec3 turn(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1. - cos(a)); }
      float random(float x) { return fract(sin(x * 91.7 + 4.1) * 4375.8); }
      void main() {
        home = position;
        what = kind;
        float s = kind.y, axial = dot(plate, site);
        float lead = fract(dot(plate, vec3(7.13, 3.71, 5.37)));
        // Plates lift slowly at first, fastest around both ends of the lance, then coast to a halt as a loose shell.
        float t = max(0., age - .5 * (1. - abs(axial)) * (1. - gas));
        float ease = t * t / (t + .9);
        float out1 = (.9 + 1.5 * lead + 1.5 * axial * axial) * (1. - exp(-ease / 11.)) * 1.7 + .004 * t;
        float part = smoothstep(1.2 + 4. * lead, 12. + 5. * s, age);
        vec3 spread = (chunk - plate * dot(chunk, plate)) * part * (1.3 + 2.4 * s) + chunk * part * (1.6 * random(s) - .5);
        // Each piece turns about its own middle, plates together before they split.
        vec3 middle = chunk * .86;
        vec3 spinA = normalize(cross(plate, vec3(.31, .89, .34)) + 1e-3), spinB = normalize(vec3(random(s) - .5, random(s + .3) - .5, random(s + .7) - .5) + 1e-3);
        float a1 = (.02 + .05 * lead) * ease * (lead > .5 ? 1. : -1.), a2 = part * age * (.03 + .16 * random(s + .1));
        vec3 local = turn((position - middle) * mix(1., .86, smoothstep(0., 3., age)), spinB, a2);
        vec3 p = turn(middle - plate * .85 + local, spinA, a1) + plate * .85;
        n = turn(turn(normal, spinB, a2), spinA, a1);
        p += plate * out1 + spread;
        at = p * axes;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.);
      }`,
    fragmentShader: noiseGlsl + EMBER + `
      varying vec3 home, at, n;
      varying vec2 what;
      uniform sampler2D map;
      uniform vec3 sun, light, tint;
      uniform float age, gas, star;
      void main() {
        vec3 p = normalize(home), N = normalize(n);
        float depth = length(home), grain = noise(home * 9.), fine = noise(home * 27. + grain);
        // Clouds and plasma have no plates. They tear into rags and thin out.
        if (gas > .5 && grain * .9 + .35 * fine + .42 < smoothstep(.3, 9. + 5. * what.y, age) * 1.45) discard;
        float cool = exp(-age * (.045 + .05 * what.y));
        float key = max(dot(N, sun), 0.);
        float range = length(at), fire = max(dot(N, -at / max(range, .01)), 0.) * exp(-age / 9.) * 2.4 / (.35 + range * range);
        vec3 shade;
        if (what.x > .5) {
          float u = atan(-p.z, p.x) / 6.2831853 + .5, w = fract(u + .5) - .5;
          // Two ways around the globe, so the seam of the map is never minified across a whole turn.
          vec2 st = vec2(fwidth(u) < fwidth(w) ? u : w, .5 + asin(clamp(p.y, -1., 1.)) / 3.14159265);
          vec3 ground = texture2D(map, st).rgb * tint;
          float line = 1. - smoothstep(.02, .08 + .1 * cool, abs(noise(p * 4.2 + .5 * noise(p * 2.6 + 3.)) + .24 * noise(p * 11.3 + 7.)));
          shade = ground * (1. - .55 * line) * (light * key + vec3(1.5, .5, .13) * fire + .012) + ember(line * cool * .95 + .22 * cool * cool * (1. + grain));
        } else {
          // The broken face shows a glowing section, hottest at its root, with a skin of cooling rock.
          float layer = smoothstep(1., .74, depth);
          float vein = 1. - smoothstep(0., .34, abs(grain + .5 * fine));
          float hot = cool * (.24 + .72 * layer) + .34 * cool * vein - .12 * (1. - cool);
          vec3 stone = mix(vec3(.17, .12, .1), vec3(.07, .05, .05), layer) * (1. + .5 * fine);
          shade = stone * (light * key + vec3(1.5, .5, .13) * fire + .01) + ember(hot);
        }
        shade = mix(shade, plasma(cool * (.62 + .5 * grain + .3 * fine)) * 1.4, star);
        gl_FragColor = vec4(shade, 1.);
      }`,
  }))
  mesh.frustumCulled = false
  return { mesh, sort }
}

/** The core let loose: a hollowing cloud of fire marched through a sphere that grows around it. */
function fireball() {
  const mesh = new Mesh<BufferGeometry, ShaderMaterial>(ROUND.at(60), paint({
    ...veil, side: BackSide, defines: { STEPS: QUEST ? 5 : 18 },
    uniforms: { eye: { value: new Vector3() }, age: { value: 0 }, heat: { value: 0 }, fade: { value: 1 }, star: { value: 0 }, tint: { value: new Color() } },
    vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: noiseGlsl + EMBER + `
      varying vec3 at;
      uniform vec3 eye, tint;
      uniform float age, heat, fade, star;
      void main() {
        vec3 d = normalize(at - eye);
        float b = dot(eye, d), disc = b * b - dot(eye, eye) + 1.;
        if (disc <= 0.) discard;
        float s = sqrt(disc), near = max(0., -b - s), far = -b + s, stride = (far - near) / float(STEPS);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        float through = 1., hollow = smoothstep(1., 15., age) * .82;
        vec3 sum = vec3(0.);
        for (int i = 0; i < STEPS; i++) {
          vec3 p = eye + d * (near + stride * (float(i) + jitter));
          float r = length(p);
          vec3 q = p * 3.1 - p * (age * .05) + vec3(0., age * .07, 2.);
          float n = noise(q);
        #ifndef LEAN
          n += .48 * noise(q * 2.3 + n);
        #else
          n *= 1.35;
        #endif
          float dense = smoothstep(.95, .62, r + .62 * n) * smoothstep(hollow - .2, hollow + .12, r - .45 * n) * smoothstep(-.5, .25, n + .55 * (1. - age / 14.));
          if (dense <= .003) continue;
          float t = heat * (1.16 - .82 * r - .8 * n);
          vec3 glow = mix(ember(t) + tint * .1 * heat, plasma(t), star);
          float stop = exp(-dense * stride * 5.5);
          sum += through * (1. - stop) * glow;
          through *= stop;
          if (through < .04) break;
        }
        gl_FragColor = vec4(sum * fade, (1. - through) * fade * .85);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  return mesh
}

/** A thin shell of light that outruns everything else. */
function shock() {
  const mesh = new Mesh(ROUND.at(200), paint({
    ...additive, side: FrontSide,
    uniforms: { power: { value: 0 }, tint: { value: new Color() }, spread: { value: 0 } },
    vertexShader: `
      varying vec3 at, n, eye;
      void main() {
        at = position;
        n = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: noiseGlsl + `
      varying vec3 at, n, eye;
      uniform vec3 tint;
      uniform float power, spread;
      void main() {
        float rim = max(0., 1. - abs(dot(normalize(n), normalize(eye))));
        float fold = noise(at * 5.5 + spread * .3);
        float light = pow(rim, 9.) * 1.5 + pow(rim, 3.) * .16 * exp(-9. * abs(fold));
        gl_FragColor = vec4(tint * light * power, 1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  return mesh
}

/** Plumes along the axis of the lance, out of the wound and out of the far side. */
function plumes() {
  const cone = (sign: number) => {
    const g = new CylinderGeometry(.42, .035, 1, 28, 10, true).translate(0, .5, 0)
    if (sign < 0) g.rotateX(Math.PI)
    return g
  }
  const mesh = new Mesh(mergeGeometries([cone(1), cone(-1)]), paint({
    ...additive, side: DoubleSide, forceSinglePass: true,
    uniforms: { age: { value: 0 }, length: { value: 1 }, power: { value: new Vector3() }, star: { value: 0 } },
    vertexShader: `
      uniform float length;
      varying vec3 at, n, eye;
      void main() {
        at = position;
        vec3 p = vec3(position.xz * (.4 + .6 * length), position.y * length + sign(position.y) * .93).xzy;
        n = normalMatrix * normal;
        vec4 view = modelViewMatrix * vec4(p, 1.);
        eye = -view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: noiseGlsl + EMBER + `
      varying vec3 at, n, eye;
      uniform float age, star;
      uniform vec3 power;
      void main() {
        float up = abs(at.y), soft = abs(dot(normalize(n), normalize(eye)));
        vec3 q = vec3(at.x * 7., up * 5. - age * 1.9, at.z * 7.);
        float flow = noise(q);
        float t = (1. - up) * (1. - up) * smoothstep(0., .05, up) * smoothstep(.02, .75, soft) * (.55 + .8 * flow);
        t *= at.y > 0. ? power.x : power.y;
        gl_FragColor = vec4(mix(ember(t), plasma(t), star), 1.);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  return mesh
}

/** Sparks that cool into a haze of dust around the pieces. */
function sparks() {
  let seed = 40503
  const data = new Float32Array((QUEST ? 1500 : 6500) * 3)
  for (let i = 0; i < data.length; i++) data[i] = (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  const points = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(data, 3)), paint({
    ...additive,
    uniforms: { age: { value: 0 }, site: { value: new Vector3() }, light: { value: new Color() }, star: { value: 0 }, pixel: { value: 1 } },
    vertexShader: EMBER + `
      uniform float age, star, pixel;
      uniform vec3 site, light;
      varying vec3 fire;
      void main() {
        float a = position.x * 6.2831853, y = 2. * position.y - 1., r = sqrt(1. - y * y);
        vec3 dir = vec3(r * cos(a), y, r * sin(a));
        float axial = dot(dir, site), quick = position.z * position.z;
        float late = .7 * fract(position.x * 371.) * (1. - abs(axial)), t = max(0., age - late);
        float reach = .55 + (.9 + 4.6 * quick + 2.6 * axial * axial * position.z) * (1. - exp(-t / (5. + 5. * position.z))) + .012 * t * quick;
        vec4 p = modelViewMatrix * vec4(dir * reach, 1.);
        gl_Position = projectionMatrix * p;
        float coarse = pow(fract(position.y * 917.), 6.);
        float screen = length(modelViewMatrix[1].xyz) * projectionMatrix[1].y / max(-p.z, 1e-12);
        gl_PointSize = clamp((2.6 + 9. * coarse) * screen * pixel, 1.2 * pixel, 9. * pixel);
        float temp = exp(-t * (.05 + .16 * fract(position.z * 57.)));
        fire = mix(ember(temp), vec3(.8, .9, 1.4) * temp * 2.4, star) * (.3 + 1.3 * coarse) + light * .05 * (1. - temp);
        fire *= smoothstep(0., .25, t) * min(1., screen * 3.);
      }`,
    fragmentShader: `
      varying vec3 fire;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        gl_FragColor = vec4(fire * exp(-3.4 * dot(p, p)), 1.);
      }`,
  }))
  points.frustumCulled = false
  points.renderOrder = 5
  return points
}

const from = new Vector3(), to = new Vector3(), at = new Vector3(), local = new Vector3(), sun = new Vector3()
const inverse = new Quaternion(), north = new Vector3(0, 1, 0)
const gold = new Color(5.6, 4.1, 2.1), violet = new Color(1.5, .42, 4.4), pearl = new Color(2.6, 4.2, 4.8), coral = new Color(3.4, .75, .3)
const amber = new Color(2.6, 1.05, .3), white = new Color(1.6, 1.35, 1.1), ice = new Color(1, 1.25, 1.9)
const lamp = new Color()

/** Everything about the lance that is too large for the cockpit: the station, the beam and the end of a world. */
export class ForgeView {
  readonly group = new Group()
  private readonly station = stationModel()
  private readonly beam = lance()
  private readonly glows = flares()
  private readonly wound = wounds()
  /** What moves with the debris, one unit to the radius of the lost world. */
  private readonly debris = new Group()
  private readonly pieces: ReturnType<typeof crust>
  private readonly fire = fireball()
  private readonly shell = shock()
  private readonly jets = plumes()
  private readonly motes = sparks()
  private readonly eye = new Vector3()
  private time = 0
  private charge = 0
  private power = 0
  private head = 0
  private dressed?: Wreck

  /** Break the globe on another thread, well before it is needed. */
  static async make() {
    return new ForgeView(await order({ kind: 'fracture', url: '', cut: QUEST ? [9, 26, 96] : [14, 34, 170] }))
  }

  private constructor(cut: Fracture) {
    this.pieces = crust(cut)
    this.debris.add(this.pieces.mesh, this.motes)
    this.group.add(this.station, this.beam, this.glows.mesh, this.wound, this.debris, this.fire, this.shell, this.jets)
    // The march starts from each eye in turn, seen from the fire's own middle.
    trackEye(this.fire, this.fire.material.uniforms.eye!.value)
  }

  /** Leave the pieces compiled but out of sight. */
  hide() { this.group.visible = false }

  update(stage: Stage, world: World, forge: Nightforge, pixel: number, dt: number) {
    const { rig, headset } = stage, { station, shot, wound, wreck } = forge, ship = rig.ship!
    const place = (km: Vector3, out: Vector3) => out.copy(km).multiplyScalar(UNIT).sub(rig.target)
    if (ship.paused) dt = 0
    this.time += dt
    this.group.visible = true
    this.eye.copy(headset.on ? headset.eye : rig.eye)
    const own = shot?.source === 'Asteria'
    this.charge = damp(this.charge, shot && !own ? shot.time / LANCES.Nightforge.charge : 0, 2.2, dt)
    this.power = damp(this.power, forge.firing ? 1 : 0, forge.firing ? 9 : 5, dt)
    this.head = forge.firing ? Math.min(1, this.head + dt * 1.9) : 0
    this.glows.begin()

    this.station.visible = !!station
    if (station) {
      const u = this.station.material.uniforms
      place(station.position, this.station.position)
      this.station.scale.setScalar(UNIT)
      this.station.quaternion.copy(station.attitude)
      const key = lightsAt(world, station.position)[0]
      if (key) {
        u.sun!.value.subVectors(key.source.position, station.position).normalize().applyQuaternion(inverse.copy(station.attitude).invert())
        starColor(key.kelvin, lamp).multiplyScalar(world.sandbox ? key.intensity : 1.6 * key.intensity)
        u.light!.value.set(lamp.r, lamp.g, lamp.b)
      } else u.light!.value.setScalar(0)
      u.time!.value = this.time
      u.charge!.value = this.charge
      at.set(0, 0, STAR).applyQuaternion(station.attitude).add(station.position)
      this.glows.draw(place(at, at), (24 + 30 * this.charge) * UNIT, amber, .22 + .75 * this.charge, .1)
      if (!own) {
        at.set(0, 0, -MUZZLE).applyQuaternion(station.attitude).add(station.position)
        this.glows.draw(place(at, at), 42 * UNIT, violet, .35 * this.charge * this.charge + .8 * this.power, .1)
      }
    }

    this.beam.visible = this.power > .01 && forge.beam(from, to)
    if (this.beam.visible && shot) {
      const u = this.beam.material.uniforms, { radius } = shot.target.body, { localKm } = rig
      if (own) {
        // Leave from under the bow of whichever hull the camera shows.
        from.copy(rig.observer)
        if (ship.external) from.add(at.copy(rig.hullOffset).applyQuaternion(ship.view).multiplyScalar(localKm))
        const h = ship.external ? rig.hullScale : 1
        from.add(at.set(0, ship.external ? -.06 * h : -.62, ship.external ? -.62 * h : -1.5).applyQuaternion(ship.attitude).multiplyScalar(localKm))
      }
      const reach = from.distanceTo(to), start = own ? .03 * localKm : 2.4
      place(from, u.from!.value)
      place(to, u.to!.value)
      u.width!.value.set(start * UNIT, Math.max(start, radius * .009) * UNIT, 0)
      u.reach!.value = Math.max(1, reach / (own ? 4 * localKm : 60))
      u.head!.value = smoothstep(this.head, 0, 1)
      u.power!.value = this.power
      u.time!.value = this.time
      u.core!.value.copy(own ? pearl : gold)
      u.strand!.value.copy(own ? coral : violet)
      if (own) this.glows.draw(place(from, at), .34 * localKm * UNIT, pearl, .16 * this.power, .05)
    }

    this.wound.visible = this.jets.visible = false
    if (wound?.target.exists) this.burn(stage, forge, place)
    this.debris.visible = this.fire.visible = this.shell.visible = false
    if (wreck) this.shatter(stage, world, wreck, pixel, place)
    this.glows.end()
  }

  private burn(stage: Stage, forge: Nightforge, place: (km: Vector3, out: Vector3) => Vector3) {
    const wound = forge.wound!, { target, heat, site } = wound, { body } = target, drawn = stage.get(body.id)
    const melt = wound.collapse / MELTDOWN, star = starTemperature(body) == null ? 0 : 1
    if (drawn.pixels > .8 && body.kind !== 'craft') {
      const u = this.wound.material.uniforms, view = stage.planets.get(body.id)
      this.wound.visible = true
      this.wound.geometry = view?.skin ?? ROUND.at(drawn.pixels)
      this.wound.position.copy(drawn.rel)
      this.wound.scale.set(1, view ? 1 - (body.flattening ?? 0) : 1, 1).multiplyScalar(drawn.size)
      if (view && LOOKS[templateOf(body)]?.shape) this.wound.scale.setScalar(drawn.size)
      this.wound.quaternion.copy(target.spin)
      u.site!.value.copy(site).applyQuaternion(inverse.copy(target.spin).invert())
      u.heat!.value = heat
      u.melt!.value = smoothstep(melt, .1, 1)
      u.time!.value = this.time
      u.firing!.value = this.head * this.power
      u.star!.value = star
    }
    at.copy(site).multiplyScalar(body.radius * 1.01).add(target.position)
    place(at, at)
    const lit = star ? ice : amber
    this.glows.draw(at, drawn.size * (.2 + .16 * heat), white, this.power * smoothstep(this.head, .8, 1) * 1.5, .7)
    this.glows.draw(at, drawn.size * (.55 + .4 * heat), lit, this.power * smoothstep(this.head, .8, 1) * .5, .7)
    // A halo builds around the whole disc once nothing can stop it.
    if (melt) this.glows.draw(drawn.rel, drawn.size * (1.7 + .9 * melt), lit, .3 * melt * melt, 1.05)
    this.spout(drawn.rel, drawn.size, site, .25 + 1.7 * melt, .5 * smoothstep(heat, .25, 1) + .5 * melt, smoothstep(heat, .72, 1) + .35 * melt, star)
  }

  /** Put the lost world's own map on its pieces. An added world takes its view along, so borrow from what it was modelled on. */
  private dress(stage: Stage, wreck: Wreck) {
    this.dressed = wreck
    const { world: body } = wreck, id = templateOf(body), u = this.pieces.mesh.material.uniforms
    const view = stage.planets.get(body.id) ?? stage.planets.get(id)
    if (view) {
      void view.load().catch(() => {})
      return void Object.assign(u, view.coat)
    }
    const look = LOOKS[id], map: IUniform = { value: null }
    Object.assign(u, { map, tint: { value: new Color(...(look?.tint ?? [1, 1, 1])) } })
    if (look?.map) void stage.textures.lo(look.map, 'color').then(t => { map.value = t }).catch(() => {})
  }

  private spout(centre: Vector3, size: number, site: Vector3, length: number, near: number, far: number, star: number) {
    this.jets.visible = near + far > .01
    const u = this.jets.material.uniforms
    this.jets.position.copy(centre)
    this.jets.scale.setScalar(size)
    this.jets.quaternion.setFromUnitVectors(north, site)
    u.age!.value = this.time
    u.length!.value = length
    u.power!.value.set(near, far, 0)
    u.star!.value = star
  }

  private shatter(stage: Stage, world: World, wreck: Wreck, pixel: number, place: (km: Vector3, out: Vector3) => Vector3) {
    const { world: body, age, site, spin } = wreck
    const look = LOOKS[templateOf(body)], star = starTemperature(body) == null ? 0 : 1, gas = star || look?.shader === 'gas' ? 1 : 0
    const size = body.radius * UNIT, centre = place(wreck.position, local)
    const range = local.distanceTo(this.eye) / size
    if (range > 2500) return
    inverse.copy(spin).invert()
    const key = lightsAt(world, wreck.position)[0]
    if (key) {
      sun.subVectors(key.source.position, wreck.position).normalize().applyQuaternion(inverse)
      starColor(key.kelvin, lamp).multiplyScalar(key.intensity)
    } else lamp.setScalar(0)

    this.debris.visible = true
    this.debris.position.copy(centre)
    this.debris.scale.setScalar(size)
    this.debris.quaternion.copy(spin)
    // Probes and other small craft go up in sparks alone.
    this.pieces.mesh.visible = body.kind !== 'craft' && !(gas && age > 16)
    if (this.pieces.mesh.visible) {
      const u = this.pieces.mesh.material.uniforms
      if (this.dressed !== wreck) this.dress(stage, wreck)
      this.pieces.sort(at.subVectors(this.eye, centre).normalize().applyQuaternion(inverse))
      u.age!.value = age
      u.site!.value.copy(site).applyQuaternion(inverse)
      u.sun!.value.copy(sun)
      u.light!.value.copy(lamp)
      u.gas!.value = gas
      u.star!.value = star
      u.axes!.value.set(1, 1 - (body.flattening ?? 0), 1)
    }
    const dust = (this.motes.material as ShaderMaterial).uniforms as Record<string, IUniform>
    dust.age!.value = age
    dust.site!.value.copy(site).applyQuaternion(inverse)
    dust.light!.value.copy(lamp)
    dust.star!.value = star
    dust.pixel!.value = pixel

    const spread = .62 + (gas ? 3.6 : 2.7) * (1 - Math.exp(-age / 5.5)), heat = Math.exp(-age / (gas ? 10 : 7.5))
    // From within, a cloud that fills both eyes is only fog, and the dearest thing here to draw. Let it part around the pilot.
    const fade = (1 - smoothstep(age, gas ? 6 : 9, gas ? 19 : 25)) * smoothstep(range / spread, .75, 1.25)
    this.fire.visible = fade > .01
    if (this.fire.visible) {
      const u = this.fire.material.uniforms
      this.fire.position.copy(centre)
      this.fire.scale.setScalar(size * spread)
      u.age!.value = age
      u.heat!.value = heat
      u.fade!.value = fade
      u.star!.value = star
      u.tint!.value.copy(gas && !star ? stage.planets.get(body.id)?.coat.tint.value ?? white : white)
    }
    const wave = 1 + 1.7 * age
    // Let the front thin out before it reaches the eye, instead of filling the view with one bright frame.
    const pass = 1 - smoothstep(wave / range, .5, .88)
    this.shell.visible = age < 6 && pass > .01
    if (this.shell.visible) {
      const u = this.shell.material.uniforms
      this.shell.position.copy(centre)
      this.shell.scale.setScalar(size * wave)
      this.shell.quaternion.copy(spin)
      u.power!.value = (1 - age / 6) ** 2 * smoothstep(age, 0, .3) * pass
      u.spread!.value = age
      u.tint!.value.copy(star ? ice : violet).lerp(white, .45)
    }
    // One flash, eased in and out, and gentler for anyone who wears a headset or asks for less motion.
    const flash = smoothstep(age, -.35, .12) * Math.exp(-age * 2.6)
    this.glows.draw(centre, size * (2.6 + 1.4 * Math.min(age, 2)), star ? ice : white, flash * (calm.matches ? .7 : 1.5), 1.1)
    this.glows.draw(centre, size * 3.4, star ? ice : amber, .2 * heat * (1 - smoothstep(age, 8, 20)) * smoothstep(range, 1.5, 3.5), 0)
    const vent = clamp(1 - age / 11, 0, 1) * smoothstep(range, 2, 3.6)
    this.spout(centre, size, site, 1.95 + 6 * (1 - Math.exp(-age / 3)), 1.15 * vent * vent, 1.45 * vent * vent, star)
  }
}
