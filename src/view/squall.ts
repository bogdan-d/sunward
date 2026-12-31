import { Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix4, Mesh, PlaneGeometry, Quaternion, RingGeometry, Vector3, Vector4, type Camera, type WebGLRenderer } from 'three'
import { gust, windAt } from '../sim/rift.ts'
import type { Ship } from '../sim/ship.ts'
import { QUEST } from './headset.ts'
import { lightsAt, starColor } from './lighting.ts'
import { noiseGlsl } from './noise.ts'
import { disposeModel, paint } from './paint.ts'

const { smoothstep } = MathUtils
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const sheets = 36, grains = QUEST ? 700 : 1400
const wide = 46, deep = 38 // metres across the repeating field of drifts
const speed = 11 // m/s
const visorDepth = 1.4 // the same plane as the helmet's rim

const downwind = new Vector3(), up = new Vector3(), across = new Vector3(), basis = new Matrix4()
const eye = new Vector3(), offset = new Vector3(), point = new Vector3(), sun = new Vector3(), tint = new Color()
const toBody = new Quaternion(), toView = new Quaternion(), turn = new Quaternion()
const wrap = (x: number, span: number) => x - span * Math.round(x / span)

/** Metres swept since the start: the exact integral of the gusts, so that a pause or a late frame never makes the dust jump. */
const swept = (t: number) => speed * (.62 * t - .25 / .71 * Math.cos(.71 * t) - .13 / 1.73 * Math.cos(1.73 * t + 1.3))

function field() {
  const plane = new PlaneGeometry(2, 2), geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.attributes = plane.attributes
  geometry.instanceCount = sheets + grains
  const seeds = new Float32Array((sheets + grains) * 4)
  let seed = 1214
  for (let i = 0; i < seeds.length; i++) seeds[i] = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4))
  return geometry
}

function curtain() {
  const plane = new PlaneGeometry(1, 1, 40, 12), geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.attributes = plane.attributes
  geometry.instanceCount = 3
  return geometry
}

/**
 * A dust squall around someone on foot or in the rover, in three draws. Grit and low drifts blow past a few steps away and
 * beyond, a bank of dust closes in behind every site of the expedition, and some of it settles around the edge of the visor.
 * The ground at one's feet and the middle of the view always stay clear.
 */
export class Squall {
  readonly root = new Group()
  private readonly uniforms = {
    uSheets: { value: Array.from({ length: sheets }, () => new Vector4()) },
    uShift: { value: [new Vector3(), new Vector3(), new Vector3()] },
    uFlow: { value: new Vector3() }, uHaze: { value: new Color() }, uDirect: { value: new Color() },
    uBeam: { value: new Vector4() }, uBeamAt: { value: new Vector3() },
    uTime: { value: 0 }, uGust: { value: 0 }, uDust: { value: 0 }, uLamp: { value: 0 }, uShare: { value: 1 },
    uSettled: { value: 0 }, uAspect: { value: 1 },
  }

  /** Metres from the eye: x downwind, y up, z across. Level with the ground however the pilot turns. */
  private readonly frame = new Group()

  private readonly drift = new Mesh(field(), paint({
    uniforms: this.uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      #define SHEETS ${sheets}
      attribute vec4 aSeed;
      uniform vec4 uSheets[SHEETS], uBeam;
      uniform vec3 uShift[3], uHaze, uDirect, uBeamAt;
      uniform float uTime, uGust, uDust, uLamp, uShare;
      varying vec4 vPuff, vColor;
      const vec3 BOX = vec3(27.,7.6,23.);
      void main() {
        float unit = length(modelViewMatrix[0].xyz);
        if (gl_InstanceID < SHEETS) {
          vec4 sheet = uSheets[gl_InstanceID];
          if (sheet.w == 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
          // Upright and turned to the middle of the head, so both eyes agree. Longest when seen from the side.
          vec2 aside = normalize(vec2(-sheet.z,sheet.x));
          bool cloud = gl_InstanceID % 4 == 3;
          float span = mix(1.2,4.4,abs(aside.x)) * (.75+.5*aSeed.x);
          float tall = cloud ? 2.4+1.9*aSeed.y : .5+.6*aSeed.y;
          vec2 q = vec2(position.x*span, .5+.5*position.y);
          vec3 at = sheet.xyz + vec3(aside.x*q.x, q.y*tall-.06, aside.y*q.x);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at,1.);
          vPuff = vec4(position.x, q.y, q.x*sign(aside.x)*(cloud ? .4 : .62), aSeed.z*40.+uTime*.33);
          vColor = vec4(uHaze*(1.3+.4*aSeed.w) + .6*uDirect*vec3(1.,.72,.5), sheet.w*(cloud ? .34 : 1.15));
          return;
        }
        vec3 q = fract(aSeed.xyz + uShift[gl_InstanceID % 3]) - .5;
        vec3 at = q*BOX + vec3(0.,1.1,0.);
        float sway = aSeed.w*6.283 + at.x*.55 + uTime*1.1;
        at.yz += vec2(.22*sin(sway),.16*cos(sway));
        vec3 wind = normalize(vec3(1.,.121*cos(sway),-.088*sin(sway)));
        vec4 centre = modelViewMatrix*vec4(at,1.);
        float range = length(centre.xyz)/unit;
        vec3 axis = normalize(mat3(modelViewMatrix)*wind);
        vec3 side = cross(-centre.xyz,axis);
        side /= max(length(side),1e-3*range*unit);
        float seed = fract(aSeed.w*7.13);
        float zoom = max(1.,projectionMatrix[1][1]/1.5);
        // Never narrower than about a pixel and a half, or the grit would flicker.
        float thin = max(.0011+.0015*seed, range*.0015/projectionMatrix[1][1]);
        centre.xyz += unit * (axis*position.x*(.05+.1*seed)*(.45+.65*uGust) + side*position.y*thin);
        gl_Position = projectionMatrix*centre;
        float inside = (1.-smoothstep(.37,.5,max(abs(q.x),abs(q.z)))) * (1.-smoothstep(.35,.5,abs(q.y)));
        // Nothing streaks past the face, and more of the grit joins in as the squall grows.
        inside *= smoothstep(1.3*zoom,3.2*zoom,range);
        inside *= smoothstep(0.,.2,uDust*uShare*(.75+.45*uGust)-.92*fract(aSeed.w*3.77));
        vec3 light = uHaze + .5*uDirect;
        float cone = smoothstep(.8,.97,-normalize(centre.xyz).z);
        light += uLamp*cone*vec3(.92,.86,.76)/(1.+.05*range*range);
        vec3 ray = at-uBeamAt;
        float reach = length(ray);
        light += uBeam.w*smoothstep(.78,.96,dot(ray,uBeam.xyz)/max(reach,.01))*vec3(1.,.92,.78)/(1.+.03*reach*reach);
        vPuff = vec4(position.xy,0.,-1.);
        vColor = vec4(mix(vec3(.3,.16,.1),vec3(1.12,.84,.6),seed)*light, .58*inside);
      }`,
    fragmentShader: noiseGlsl + `
      varying vec4 vPuff, vColor;
      void main() {
        float density;
        if (vPuff.w < 0.) {
          vec2 q = 1.-vPuff.xy*vPuff.xy;
          density = q.x*q.y;
        } else {
          float eddy = noise(vec3(vPuff.z,vPuff.y*1.9,vPuff.w));
          #ifndef LEAN
            eddy += .45*noise(vec3(vPuff.z*2.6,vPuff.y*4.3,vPuff.w*1.4));
          #endif
          float ends = 1.-smoothstep(.3,1.,abs(vPuff.x));
          density = ends * smoothstep(0.,.17,vPuff.y) * (1.-vPuff.y) * (1.-.4*vPuff.y) * 1.5 * smoothstep(-.42,.42,eddy);
        }
        gl_FragColor = vColor*vec4(1.,1.,1.,density);
      }`,
  }))

  /** Three open shells from just below the horizon, the farthest reaching overhead. Everything on the route stands inside them. */
  private readonly bank = new Mesh(curtain(), paint({
    uniforms: this.uniforms, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
    vertexShader: `
      varying vec4 vRay;
      void main() {
        float layer = float(gl_InstanceID);
        float a = uv.x*6.2831853, e = mix(-.1,layer > 0. ? .52 : 1.5707963,uv.y*uv.y);
        // An uneven face, so that it never cuts a slope along a circle.
        float r = (470.-105.*layer) * (1.+.06*sin(3.*a+1.7*layer)+.035*sin(8.*a+layer));
        vRay = vec4(r*vec3(cos(e)*cos(a),sin(e),cos(e)*sin(a)),layer);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(vRay.xyz,1.);
      }`,
    fragmentShader: noiseGlsl + `
      varying vec4 vRay;
      uniform vec3 uFlow, uHaze;
      uniform float uDust;
      void main() {
        vec3 ray = normalize(vRay.xyz);
        vec3 at = (vRay.xyz+uFlow)*vec3(.0125,.021,.0125);
        float billow = noise(at);
        #ifndef LEAN
          billow += .42*noise(at*2.7);
        #endif
        // It rises upwind first, then spreads around the horizon.
        float arrive = smoothstep(0.,1.,1.9*uDust-.45*(1.+ray.x));
        float top = mix(.03,1.15,arrive);
        float wall = 1.-smoothstep(.1*top,top,ray.y+.17*billow*(.25+arrive));
        float foot = smoothstep(-.1,-.004,ray.y);
        float lid = 1.-min(1.,vRay.w)*smoothstep(.3,.48,ray.y);
        float cover = (.58-.16*vRay.w)*wall*foot*lid*smoothstep(0.,.22,arrive);
        gl_FragColor = vec4(uHaze*vec3(1.,.9,.8)*(.86+.36*billow),clamp(cover*(.94+.2*billow),0.,.8));
      }`,
  }))

  /** Follows the head, not the seat: the group it hangs in only knows which way the body faces. */
  private readonly visor = new Mesh(new RingGeometry(.76, 1.25, 48, 1), paint({
    uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 p; void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: noiseGlsl + `
      varying vec2 p;
      uniform vec3 uHaze, uDirect;
      uniform float uSettled, uAspect;
      void main() {
        // The rounded opening in visor.frag. Dust lies thickest on the lower lip.
        vec2 q = p-vec2(0.,.012);
        float r = sqrt(length(q*q));
        float lie = .4+.6*smoothstep(.55,-.8,q.y);
        float patchy = noise(vec3(q*3.4,4.7));
        float coat = smoothstep(.83,1.,r+.06*patchy)*lie*(.75+.6*patchy);
        vec2 grid = q*vec2(uAspect,1.)*47.;
        vec3 seed = random3(ivec3(floor(grid),7));
        float size = .11+.19*seed.z*seed.z;
        float speck = 1.-smoothstep(.45*size,size,length(fract(grid)-.5-.28*seed.xy));
        // Each speck appears in its turn and then stays where it is.
        float chance = uSettled*lie*smoothstep(.8,.99,r+.05*patchy);
        speck *= smoothstep(0.,.07,chance*.72-fract(abs(seed.x)*57.3));
        vec3 dust = vec3(.72,.61,.53)*uHaze + .06*uDirect;
        gl_FragColor = vec4(dust*(1.-.3*speck),clamp(.36*uSettled*coat+.72*speck,0.,.8));
      }`,
  }))

  constructor() {
    // After the sky dome and the dust devils, before anything on the visor.
    this.bank.renderOrder = 6.4
    this.drift.renderOrder = 6.5
    this.visor.renderOrder = 90.5
    for (const mesh of [this.bank, this.drift, this.visor]) mesh.frustumCulled = false
    this.visor.matrixAutoUpdate = this.visor.matrixWorldAutoUpdate = false
    this.visor.onBeforeRender = (renderer, _, camera) => this.wear(renderer, camera)
    this.frame.add(this.bank, this.drift)
    this.root.add(this.frame, this.visor)
  }

  /** Place the ring before the point between the eyes. Three works out the rest for each eye afterwards. */
  private wear({ xr }: WebGLRenderer, camera: Camera) {
    const { visor } = this
    const [left, right] = xr.isPresenting ? xr.getCamera().cameras : []
    const head = left ?? camera
    point.setFromMatrixPosition(head.matrixWorld)
    if (right) point.lerp(offset.setFromMatrixPosition(right.matrixWorld), .5)
    turn.setFromRotationMatrix(head.matrixWorld)
    const metre = offset.setFromMatrixScale(this.root.matrixWorld).x
    const lens = camera.projectionMatrix.elements
    point.addScaledVector(offset.set(0, 0, -1).applyQuaternion(turn), visorDepth * metre)
    if (left) offset.setScalar(visorDepth * 1.1)
    else offset.set(visorDepth / lens[0]!, visorDepth / lens[5]!, 1)
    visor.matrixWorld.compose(point, turn, offset.multiplyScalar(metre))
    // Uniforms upload after this callback.
    this.uniforms.uAspect.value = offset.x / offset.y
  }

  update(ship: Ship) {
    const { walker } = ship
    if (!walker) return
    const { ground, vehicle } = walker, { host } = ground
    const { time, dust } = ship.lost
    const u = this.uniforms

    // Measure from the parked ship, which never moves on the ground. The dust then stays put as the pilot walks through it.
    up.copy(ground.local)
    windAt(up, downwind)
    across.crossVectors(downwind, up)
    basis.makeBasis(downwind, up, across)
    toBody.copy(host.spin).invert()
    eye.subVectors(walker.position, host.position).applyQuaternion(toBody)
    offset.set(eye.dot(downwind), eye.dot(up) - host.body.radius, eye.dot(across)).multiplyScalar(1000)
    this.frame.quaternion.setFromRotationMatrix(basis).premultiply(host.spin).premultiply(toView.copy(ship.view).invert())

    const wind = gust(time), travel = swept(time)
    u.uTime.value = time % 3600
    u.uGust.value = wind
    u.uDust.value = dust
    u.uShare.value = calm.matches ? .3 : 1
    u.uFlow.value.set(offset.x - travel, offset.y - .7 * time, offset.z)
    // Reduce large distances in double precision before sending them to the GPU.
    for (const [i, shift] of u.uShift.value.entries()) {
      shift.set((travel * (.8 + .2 * i) - offset.x) / 27 % 1, -offset.y / 7.6 % 1, (travel * .05 * (i - 1) - offset.z) / 23 % 1)
    }

    this.illuminate(ship)
    const power = dust ** .7
    for (const [i, sheet] of u.uSheets.value.entries()) {
      const pace = .6 + .24 * (i * .618 % 1)
      const x = wrap(wide * (i * .7549 % 1) + travel * pace - offset.x, wide)
      const z = wrap(deep * (i * .5698 % 1) + 1.6 * Math.sin(time * .27 + i) - offset.z, deep)
      const edge = Math.max(Math.abs(x) / wide, Math.abs(z) / deep) * 2
      // Gusts run through the field with the wind, and the ground nearby stays bare.
      const level = power * smoothstep(gust(time - (x + offset.x) / speed), .12, .95)
        * smoothstep(Math.hypot(x, z), 5, 10) * (1 - smoothstep(edge, .72, 1))
      if (level < .01) { sheet.w = 0; continue }
      point.copy(eye).addScaledVector(downwind, x * .001).addScaledVector(across, z * .001)
      const r = point.length()
      // Follow the real terrain, a rise or a hollow at a time.
      sheet.set(x, (ground.radius(point.divideScalar(r)) - r) * 1000, z, level)
    }

    const lights = vehicle?.lights && vehicle.charge ? 1 : 0
    u.uLamp.value = !vehicle && ship.suit.lamp ? .8 : 0
    u.uBeam.value.w = lights
    if (vehicle && lights) {
      const { forward, centre } = vehicle
      u.uBeam.value.set(forward.dot(downwind), forward.dot(up), forward.dot(across), lights)
      point.copy(centre).multiplyScalar(.001).sub(eye)
      u.uBeamAt.value.set(point.dot(downwind), point.dot(up), point.dot(across)).multiplyScalar(1000)
    }

    // Matches the rim of the helmet, which the rover, the binoculars and the map all put away.
    this.visor.visible = ship.suit.visor && !vehicle && !walker.map && walker.magnification === 1
    u.uSettled.value = dust * (.3 + .7 * smoothstep(time, 0, 180))
  }

  /** The horizon colour of the Martian sky in weather.ts, darkened by the dust, and what is left of the sunlight. */
  private illuminate(ship: Ship) {
    const { uHaze: { value: haze }, uDirect: { value: direct }, uDust: { value: dust } } = this.uniforms
    const { position, ground } = ship.walker!
    const lamp = lightsAt(ship.world, position)[0]
    haze.set(0xe3936a)
    direct.setScalar(0)
    if (!lamp) return haze.multiplyScalar(.009)
    point.subVectors(position, ground.host.position).normalize()
    const height = sun.subVectors(lamp.source.position, position).normalize().dot(point)
    const day = smoothstep(height, -.19, .32)
    const dusk = (1 - smoothstep(Math.abs(height), .015, .34)) * smoothstep(height, -.17, -.01)
    haze.lerp(tint.set(0xa95840), dusk).multiplyScalar((.009 + .77 * day + .18 * dusk) * (1 - .22 * dust))
    starColor(lamp.kelvin, direct).multiplyScalar(Math.min(1.5, lamp.intensity) * smoothstep(height, -.08, .06) * (1 - .7 * dust))
  }

  dispose() {
    disposeModel(this.root)
  }
}
