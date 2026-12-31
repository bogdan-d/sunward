import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix3, Matrix4, Mesh, PlaneGeometry, Quaternion, Sphere, SphereGeometry, Vector3, type Object3D, type ShaderMaterial } from 'three'
import { CHART, landmarks } from '../sim/shore.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, blend, exposure, paint } from './paint.ts'
import { cabin, piles, station } from './titan-craft.ts'
import { SUN, type Land, type Shape } from './titan-land.ts'

const { clamp, damp } = MathUtils

/** Metres with +Y up and the surface of the lake at zero. `position` is where the pilot's eyes are. */
export interface TitanScene {
  readonly position: Vector3
  readonly attitude: Quaternion
  readonly time: number
  /** 0..1 */
  readonly storm: number
  readonly submerged: boolean
  readonly depth: number
  readonly speed: number
}

const vec3 = (v: Vector3) => `vec3(${v.toArray().map(x => x.toFixed(5)).join()})`
const spot = ([x, z]: readonly [number, number], y: number) => vec3(new Vector3(x, y, z))

// Everything is worked out in the metres of the lake. Rays start at each eye, so that reflections have depth in a headset.
const common = noiseGlsl + `
  uniform vec3 uEye;
  uniform mat3 uTurn;
  uniform float uTime, uStorm, uLamp, uReveal, uSpeed;
  const vec3 SUN = ${vec3(SUN)};

  /** 0 where a surface faces the eye, 1 edge on. Rounding must never take it below zero. */
  float grazing(vec3 n, vec3 dir) { return clamp(1.+dot(n,dir),0.,1.); }

  // The sky without its clouds: brightest low down, where the sun is lost in the haze.
  vec3 haze(vec3 d) {
    float up = max(d.y,0.), to = max(0.,dot(d,SUN)), t2 = to*to, t8 = square(square(t2));
    vec3 c = mix(vec3(.57,.285,.094),vec3(.140,.057,.0185),1.-exp(-2.7*up));
    c += vec3(.34,.175,.058)*t2*t2*(1.-.5*up) + vec3(.62,.39,.17)*t8*t8 + vec3(1.1,.80,.46)*pow(to,150.);
    return mix(c,dot(c,vec3(.36,.4,.24))*vec3(.92,.60,.33),.72*uStorm)*(1.-.34*uStorm);
  }
  vec3 air(vec3 c, vec3 dir, float d) {
    float clear = exp(-d*mix(.0052,.0100,uStorm))*uReveal*(1.-smoothstep(0.,uReveal*uReveal*900.+4.,d*(1.-uReveal)));
    return mix(haze(vec3(dir.x,max(dir.y,0.),dir.z)),c,clear);
  }

  // Two lamps on the bow turn with the pilot's gaze.
  float beam(vec3 q) {
    float sum = 0.;
    for (int i = 0; i < 2; i++) {
      float side = float(i)*2.-1.;
      vec3 r = q - vec3(side*.74,-.72,-2.2);
      float along = dot(r,normalize(vec3(-side*.035,.02,-1.))), d2 = dot(r,r);
      float off = max(0.,d2-along*along)/max(.02,along*along);
      if (along > 0.) sum += (exp(-12.*off) + .08*exp(-2.2*off)) * exp(-.022*along) / (1.+.0055*d2);
    }
    return sum;
  }
  float flood(vec3 p) { return uLamp > 0. ? uLamp*beam((p-uEye)*uTurn) : 0.; }

  // Red carries furthest in this liquid. The daylight fades with depth.
  float day(float y) { return exp(.058*min(y,0.))*(1.-.42*uStorm); }
  vec3 sea(vec3 dir) {
    float up = .5+.5*dir.y, light = day(uEye.y), low = max(0.,dot(normalize(dir.xz+1e-4),normalize(SUN.xz)));
    return mix(vec3(.105,.034,.0055),vec3(.92,.42,.095),up*up*up*(.7+.3*low))*light + vec3(.0105,.0042,.0013)*(.6+up)*1.5;
  }
  vec3 through(vec3 c, vec3 dir, float d) {
    vec3 clear = exp(-d*vec3(.021,.030,.050))*(1.-smoothstep(85.,125.,d))*uReveal;
    return mix(sea(dir),c,clear);
  }
  vec3 pool(vec3 lamp, float power, vec3 tint, vec3 p, vec3 n) {
    vec3 to = lamp-p;
    float d2 = dot(to,to);
    return tint*power*(.25+.75*max(0.,dot(n,to)*inversesqrt(d2+.01)))/(4.+d2);
  }
`
const place = `
  varying vec3 ray;
  vec4 look(vec3 p) {
    vec4 v = modelViewMatrix*vec4(p,1.);
    ray = v.xyz*mat3(modelViewMatrix)/dot(modelViewMatrix[0].xyz,modelViewMatrix[0].xyz);
    return projectionMatrix*v;
  }`

// The same corners upside down show in the lake. They lie behind its surface, which leaves no depth for them to fail against.
const flip = `
  vec3 mirrored(vec3 p) {
    vec2 q = p.xz - uEye.xz;
    float d = length(q);
    p.y *= -1.;
    p.y += min(.012*d,.5)*(.4+1.4*uStorm)*(sin(q.x*.21+uTime*.9)+sin(q.y*.17+q.x*.09-uTime*.7))*(1.-smoothstep(-3.,0.,p.y));
    return p;
  }`
/** How much of a mirror image shows, from the place where its ray meets the lake. */
const reflection = `
  vec4 reflected(vec3 c, vec3 dir) {
    vec2 q = uEye.xz + dir.xz/max(-dir.y,1e-4)*uEye.y;
    float ripple = noise(vec3(q.x*.35,q.y*.9,uTime*.22));
    float mirror = .02+.98*pow(1.-clamp(-dir.y*(1.+.35*ripple),0.,1.),5.);
    return vec4(c*mirror + vec3(.012,.0052,.0018)*(1.-mirror),clamp((.93+.25*ripple)*(1.-.62*uStorm),0.,.96));
  }`

const landVertex = (mirror: boolean) => common + place + flip + `
  attribute vec4 bake;
  varying vec3 at, face;
  varying vec4 baked;
  void main() {
    at = position;
    face = normal;
    baked = bake;
    gl_Position = look(${mirror ? 'mirrored(position)' : 'position'});
  }`

const landFragment = (mirror: boolean) => common + reflection + `
  varying vec3 at, face, ray;
  varying vec4 baked;
  void main() {
    ${mirror ? 'if (at.y < 0.) discard;' : ''}
    float d = length(ray), cell = max(length(dFdx(at)),length(dFdy(at)));
    vec3 dir = ray/max(d,.01), c;
    if (baked.w > .5) {
      // a far range: a shape in the haze and no more
      vec3 back = haze(vec3(dir.x,abs(dir.y),dir.z));
      c = mix(back*vec3(.36,.31,.30),back,clamp(baked.w+.09*uStorm-.12*smoothstep(0.,90.,at.y),0.,1.))*uReveal + back*(1.-uReveal);
    } else {
      vec4 h = hills(at*vec3(.62,.95,.62),.3,cell*.8);
      float broad = noise(at*vec3(.075,.03,.075)+3.), ice = baked.z;
      vec3 n = normalize(face);
      float steep = smoothstep(.10,.42,1.-n.y);
      n = normalize(n - h.yzw*(1.15+.45*steep));
      // Beds of ice, stained by what falls from the sky, show in the cliffs. Dark grains lie on whatever is level.
      float bed = at.y*1.15 + 1.5*sin(at.y*.41+1.) + 1.7*broad + .45*h.x;
      float line = .62*sin(bed)*exp(-.35*cell) + .55*sin(bed*2.63+1.3)*exp(-1.1*cell) + .36*sin(bed*6.9)*exp(-3.*cell);
      vec3 sand = mix(vec3(.066,.032,.016),vec3(.175,.092,.043),smoothstep(-.35,.45,h.x+.45*broad));
      vec3 rock = mix(vec3(.105,.054,.029),vec3(.40,.272,.175),smoothstep(-1.15,1.35,line+.5*h.x+.8*broad));
      vec3 tone = mix(sand,rock,max(steep,.0));
      tone = mix(tone,mix(vec3(.20,.115,.066),vec3(.60,.47,.35),smoothstep(-.3,.42,h.x+.35*broad)),smoothstep(.2,.45,ice)*(.55+.45*smoothstep(-.2,.5,n.y)));
      // The lake has stood higher. It left a pale crust along the shore, thickest on one bank.
      vec2 bank = at.xz-vec2(${landmarks.crust.join('.,')}.);
      float salt = (1.-smoothstep(.0,.34,abs(at.y-.55-.4*broad)))*.34 + (1.-smoothstep(3.,9.5,length(bank)+3.*h.x))*smoothstep(.12,.4,at.y);
      float plates = 1.-exp(-14.*cell)*(1.-smoothstep(.0,.07,abs(noise(vec3(at.xz*2.9,3.))+.25*h.x)));
      tone = mix(tone,vec3(.70,.58,.43)*(.76+.24*plates),salt*smoothstep(-.45,.25,h.x+.6*broad+.35)*(1.-.6*steep));
      float wet = 1.-smoothstep(.04,.34+.12*h.x,at.y);
      wet = max(wet,.62*uStorm*(1.-.5*steep));
      tone *= 1.-.55*wet;
      vec3 low = haze(vec3(SUN.x,.12,SUN.z));
      vec3 light = baked.x*(vec3(.58,.36,.19)*(.52+.48*n.y)*(1.-.42*uStorm)) + low*baked.y*max(0.,dot(n,normalize(SUN+vec3(0.,.28,0.))))*1.15;
      light += pool(vec3(0.,5.6,8.),26.,vec3(1.,.66,.34),at,n) + pool(${spot(landmarks.beacon, 4.9)},9.,vec3(1.,.55,.2),at,n) + pool(vec3(13.,4.5,17.),16.,vec3(1.,.66,.34),at,n);
      vec2 below = at.xz-uEye.xz;
      light *= 1.-.68*exp(-.22*dot(below,below))*step(uEye.y,at.y+3.);
      float lamp = flood(at);
      light += vec3(.94,.97,1.)*6.*lamp*(.12+.88*max(0.,-dot(n,dir)));
      c = tone*light;
      // wet ground and clean ice shine
      vec3 r = reflect(dir,n);
      float rim = pow(grazing(n,dir),4.);
      c += haze(vec3(r.x,abs(r.y),r.z))*baked.x*(wet*(.05+.5*rim) + smoothstep(.2,.5,ice)*.09*rim);
      c = air(c,dir,d);
    }
    gl_FragColor = ${mirror ? 'reflected(c,dir)' : 'vec4(c,1.)'};
  }`

const lakeVertex = common + place + `
  varying vec3 at;
  varying float deep;
  void main() {
    deep = -position.y;
    at = vec3(position.x,0.,position.z);
    gl_Position = look(at);
  }`

const swell = `
  // slopes of the surface: long lazy ripples with calm patches between them
  vec2 ripples(vec2 p, float d, float cell) {
    float calm = smoothstep(-.32,.42,noise(vec3(p*.021,uTime*.015)))*(1.-.6*uStorm)+.0;
    vec4 a = hills(vec3(p.x*.30+.12*p.y,p.y*.62,uTime*.13),.3,cell*.6);
    float size = mix(.115,.24,uStorm)*(1.-.86*calm)*(1.-.4*smoothstep(60.,260.,d));
    vec2 slope = a.yz*size;
    vec2 from = p-uEye.xz;
    float r = length(from);
    // the craft pushes a ring of small waves ahead of it
    if (r < 15.) slope += from/max(r,.3)*sin(r*4.4-uTime*5.5)*exp(-.32*r)*(.010+.05*min(1.,uSpeed*.2))*step(abs(uEye.y),3.);
    vec2 seep = p-vec2(${landmarks.seep.map(v => v.toFixed(1)).join()});
    float s = length(seep);
    if (s < 13.) slope += .22*vec2(noise(vec3(p*2.3,uTime*1.4)),noise(vec3(p.yx*2.3+9.,uTime*1.4)))*(1.-smoothstep(2.,12.,s));
    if (uStorm > .02 && d < 24.) for (int i = 0; i < 2; i++) {
      // A drop is large and slow here. Each leaves a ring that widens and fades.
      vec2 q = p*(i > 0 ? 1.37 : 1.)*1.25 + float(i)*vec2(3.7,8.1), id = floor(q);
      vec3 pick = random3(ivec3(id,i));
      float t = uTime*(.62+.2*pick.x)+pick.y*7., age = fract(t);
      vec3 where = random3(ivec3(id,int(floor(t))+40));
      if (where.z*.5+.5 > uStorm) continue;
      vec2 off = fract(q)-.5-.24*where.xy;
      float l = length(off), wave = l-age*.40;
      slope += off/max(l,.02)*sin(wave*72.)*exp(-abs(wave)*34.)*square(1.-age)*.55*(1.-d/24.);
    }
    return slope;
  }`

const lakeFragment = common + swell + `
  varying vec3 at, ray;
  varying float deep;
  void main() {
    float d = length(ray), cell = length(vec2(length(dFdx(at)),length(dFdy(at))));
    vec3 dir = ray/max(d,.01);
    vec2 slope = ripples(at.xz,d,min(cell,2.));
    vec3 n = normalize(vec3(-slope.x,1.,-slope.y));
    float facing = max(0.,-dot(n,dir)), mirror = .018+.982*pow(grazing(n,dir),5.);
    vec3 r = reflect(dir,n);
    // Rough water sends the low light of distant waves up and down. Stretch it as they do.
    r = normalize(vec3(r.x,abs(r.y)+.006+.02*uStorm,r.z));
    vec3 sky = haze(r);
    float to = max(0.,dot(r,SUN));
    sky += vec3(1.5,1.02,.52)*pow(to,420.)*(1.-.8*uStorm);
    // Mostly black. The bed only shows through the first few decimetres.
    // Multisampled shore pixels can extrapolate slightly past the bank.
    float depth = max(0.,deep);
    float shallow = exp(-2.6*depth);
    vec3 body = vec3(.0115,.0048,.0016) + vec3(.115,.049,.016)*shallow*(.7+.6*noise(at*1.7));
    body += vec3(.30,.17,.07)*flood(at)*(.10+1.1*shallow)*facing;
    float below = exp(-.55*dot(at.xz-uEye.xz,at.xz-uEye.xz));
    vec3 c = mix(body,sky,mirror);
    vec2 seep = at.xz-vec2(${landmarks.seep.map(v => v.toFixed(1)).join()});
    float s = length(seep);
    if (s < 14.) {
      // Froth where nitrogen fizzes out of the lake
      float foam = smoothstep(.12,.55,noise(vec3(seep*1.6,uTime*.5))+.55*noise(vec3(seep*5.3,uTime*.9)))*(1.-smoothstep(1.,11.,s));
      c = mix(c,haze(vec3(0.,.5,0.))*2.3,.5*foam);
    }
    c *= 1.-.5*below*step(uEye.y,3.);
    // a fine bright line where the liquid climbs the shore
    c += haze(vec3(0.,.35,0.))*.35*exp(-90.*depth)*step(d,80.);
    gl_FragColor = vec4(air(c,dir,d),1.);
  }`

const undersideFragment = common + swell + `
  varying vec3 at, ray;
  varying float deep;
  void main() {
    float d = length(ray), cell = length(vec2(length(dFdx(at)),length(dFdy(at))));
    vec3 dir = ray/max(d,.01);
    vec2 slope = ripples(at.xz,d,min(cell,2.))*2.;
    vec3 n = normalize(vec3(slope.x,-1.,slope.y));
    // The whole sky fits into a disc overhead. Beyond its rim the surface mirrors the deep.
    vec3 out_ = refract(dir,n,1.27), back = reflect(dir,n);
    float open = smoothstep(.0,.05,dot(out_,out_));
    float cosine = max(0.,-dot(n,dir));
    float edge = smoothstep(.615,.76,cosine);
    vec3 sky = haze(vec3(out_.x,abs(out_.y),out_.z))*1.65;
    float ripple = noise(vec3(at.xz*.8,uTime*.3));
    vec3 c = mix(sea(back)*(.62+.25*ripple),sky,open*edge) + vec3(.5,.26,.08)*(1.-.5*uStorm)*square(max(0.,ripple))*.35;
    c += vec3(.8,.75,.65)*flood(at)*.35;
    gl_FragColor = vec4(through(c,dir,d),1.);
  }`

const bedFragment = common + `
  varying vec3 at, face, ray;
  varying vec4 baked;
  void main() {
    float d = length(ray), cell = max(length(dFdx(at)),length(dFdy(at)));
    vec3 dir = ray/max(d,.01), c = vec3(0.);
    if (d < 125.) {
      vec4 h = hills(at*.55,.3,cell*.75);
      float broad = noise(at*vec3(.055,.03,.055)+8.), ice = baked.z, light = day(at.y);
      vec3 n = normalize(face);
      float steep = smoothstep(.07,.36,1.-n.y);
      // Currents have combed the mud into ripples.
      float comb = at.x*1.7+at.z*3.3+3.2*broad+2.*h.x, fine = exp(-2.2*cell)*(1.-steep)*(1.-smoothstep(.1,.3,ice))*smoothstep(-.5,.2,broad+.5*h.x);
      n = normalize(n - h.yzw*(1.4+steep) - vec3(.46,0.,.89)*cos(comb)*.24*fine);
      vec3 mud = mix(vec3(.055,.027,.013),vec3(.25,.135,.066),smoothstep(-.4,.45,h.x+.5*broad+.12*sin(comb)*fine));
      vec3 pale = mix(vec3(.25,.155,.095),vec3(.74,.64,.52),smoothstep(-.34,.36,h.x+.3*broad));
      float beds = sin(at.y*1.3+2.*broad+h.x);
      vec3 tone = mix(mud,pale*(.72+.22*beds),steep*.72);
      // Crusts have grown in patches, and silt has settled on the tops of the boulders.
      tone = mix(tone,vec3(.62,.50,.36),smoothstep(.16,.36,broad+.40*h.x)*.7*(1.-steep));
      tone = mix(tone,mix(pale,mud*1.5,smoothstep(.35,.9,n.y+.7*h.x)*.7),smoothstep(.15,.45,ice));
      vec3 sky = vec3(1.,.47,.115)*light;
      vec3 lit = sky*baked.x*(.30+.70*max(0.,n.y))*1.15 + vec3(.030,.0135,.0052)*(.6+.4*n.y);
      // The moving surface throws a net of light on shallow ground.
      if (at.y > -15.) {
        vec2 w = at.xz*.55 + .5*vec2(noise(vec3(at.xz*.4,uTime*.16)),noise(vec3(at.zx*.4+7.,uTime*.16)));
        float net = 1.-abs(noise(vec3(w,uTime*.21)))*2.6;
        lit += sky*square(max(0.,net))*max(0.,n.y)*baked.y*smoothstep(-15.,-1.5,at.y)*.75*(1.-.7*uStorm);
      }
      // The lamps show true colours close by. Their blue is gone after some twenty metres.
      vec3 lamp = flood(at)*exp(-d*vec3(.004,.016,.040));
      lit += vec3(1.,.98,.94)*4.6*lamp*(.10+.90*max(0.,-dot(n,dir)));
      c = tone*lit;
      if (ice > .8) {
        // Crystals carry light up through themselves and answer the lamps with a cold glow of their own.
        float edge = pow(grazing(normalize(face),dir),2.);
        vec3 glow = mix(vec3(.02,.13,.12),vec3(.20,.62,.50),baked.x);
        c = vec3(.72,.70,.60)*lit*.55 + glow*(.055+.10*baked.x)*(.55+.9*edge)*(1.+.18*sin(uTime*.7+at.x*1.3));
        c += glow*lamp*(1.1+2.*edge) + vec3(1.,.97,.9)*lamp*pow(max(0.,dot(normalize(face),normalize(vec3(.2,.5,0.)-dir))),24.)*5.;
      } else {
        float spark = cell < .10 ? smoothstep(.40,.62,noise(at*11.))*exp(-22.*cell) : 0.;
        c += vec3(1.,.9,.72)*lamp*(spark*2.6 + .22*smoothstep(.15,.45,ice)*pow(max(0.,-dot(n,dir)),12.));
      }
    }
    gl_FragColor = vec4(through(max(c,0.),dir,d),1.);
  }`

const metalVertex = (mirror: boolean) => common + place + flip + `
  attribute vec4 coat;
  uniform mat3 uYaw;
  uniform bool uCabin;
  varying vec3 at, face;
  varying vec4 paintwork;
  void main() {
    at = uCabin ? uEye+uYaw*position : position;
    face = uCabin ? uYaw*normal : normal;
    paintwork = coat;
    gl_Position = look(${mirror ? 'mirrored(position)' : 'position'});
  }`
const metalFragment = (mirror: boolean) => common + reflection + `
  uniform bool uCabin;
  varying vec3 at, face, ray;
  varying vec4 paintwork;
  void main() {
    float d = length(ray), kind = paintwork.a, day_ = day(uEye.y);
    vec3 dir = ray/max(d,.01), n = normalize(face), r = reflect(dir,n);
    bool under = uEye.y < 0.;
    vec3 over = under ? vec3(.95,.43,.10)*day_ : vec3(.55,.30,.12)*(1.-.42*uStorm);
    vec3 light = over*(.42+.58*n.y) + vec3(.010,.0055,.003);
    light += under ? vec3(0.) : haze(vec3(SUN.x,.12,SUN.z))*max(0.,dot(n,SUN))*.8;
    float gloss = pow(grazing(n,dir),3.);
    vec3 sheen = (under ? sea(r) : haze(vec3(r.x,abs(r.y),r.z)))*(.045+.30*gloss);
    vec3 c;
    if (kind > 3.5) {
      // inside: the light of the instruments from below, and what comes in through the glass
      vec3 q = at-uEye;
      c = paintwork.rgb*(light*.62 + vec3(.035,.085,.088)*exp(-2.2*abs(q.y+.62)) + vec3(.020,.014,.009)) + sheen*.38;
      c += paintwork.rgb*vec3(1.,.9,.72)*uLamp*.05*max(0.,dot(n.xz,-q.xz));
    } else {
      if (!uCabin) light += (under ? vec3(0.) : pool(vec3(0.,5.2,7.6),30.,vec3(1.,.66,.34),at,n)+pool(vec3(13.,4.5,17.),20.,vec3(1.,.66,.34),at,n))+vec3(1.,.97,.92)*2.2*flood(at)*max(0.,-dot(n,dir));
      else light += vec3(1.,.93,.8)*uLamp*.55*(1.-smoothstep(-2.6,-1.4,dot(at-uEye,uTurn*vec3(0.,0.,1.))))*max(0.,n.y);
      c = paintwork.rgb*light + sheen;
    }
    if (kind > .5 && kind < 3.5) {
      float power = kind < 1.5 ? 1.35 : kind < 2.5 ? .25+4.2*smoothstep(.80,.97,sin(uTime*2.1)) : .12+5.*uLamp;
      if (uCabin && kind < 1.5) power = .85;
      c = paintwork.rgb*power + sheen*.3;
    }
    ${mirror ? 'if (at.y < 0.) discard;' : ''}
    if (!uCabin) c = under ? through(c,dir,d) : air(c,dir,d);
    gl_FragColor = ${mirror ? 'reflected(c,dir)' : 'vec4(c,1.)'};
  }`

function randoms(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

/** Little quads, each with four numbers of its own. */
function swarm(count: number, seed: number) {
  const plane = new PlaneGeometry(2, 2), g = new InstancedBufferGeometry(), random = randoms(seed)
  g.index = plane.index
  g.setAttribute('position', plane.getAttribute('position'))
  g.instanceCount = count
  g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, random), 4))
  return g
}

/** A big flat square around the chart, on which the lake runs on to the horizon. */
function offing() {
  const near = CHART, far = 9000, positions: number[] = [], index: number[] = []
  for (const r of [near, near * 2.2, far]) for (const [x, z] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const) positions.push(x * r, -40, z * r)
  for (const ring of [0, 8]) for (let i = 0; i < 8; i++) {
    const [a, b] = [ring + i, ring + (i + 1) % 8]
    index.push(a, b, a + 8, a + 8, b, b + 8)
  }
  const g = new BufferGeometry()
  g.setIndex(index)
  return g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
}

/** The lake, its shores and what lies below, with the craft around the pilot. */
export class TitanWorld {
  readonly root = new Group()
  private readonly uniforms = {
    uEye: { value: new Vector3() }, uTurn: { value: new Matrix3() }, uYaw: { value: new Matrix3() },
    uTime: { value: 0 }, uStorm: { value: 0 }, uLamp: { value: 0 }, uReveal: { value: 0 }, uSpeed: { value: 0 },
    /** how wet the glass is, and how much air a dive has just carried down */
    uWet: { value: 0 }, uPlunge: { value: 0 },
  }
  private readonly above = new Group()
  private readonly below = new Group()
  /** what stays around the pilot */
  private readonly company: Object3D[] = []
  private readonly craft: Mesh
  private readonly drops: Mesh
  private readonly rain: Mesh
  private readonly beams: Mesh
  private readonly veil: Mesh
  /** the station as the lake shows it */
  private readonly image: Mesh<BufferGeometry, ShaderMaterial>
  private readonly glowing: ShaderMaterial[] = []
  private readonly heading = new Quaternion()
  private readonly turn = new Matrix4()
  private under?: boolean
  private late = false

  constructor() {
    const { above, below, root } = this
    root.add(above, below)

    const dome = this.mesh(above, new SphereGeometry(4000, 32, 12, 0, 2 * Math.PI, 0, 1.62), {
      side: DoubleSide,
      vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: common + `
        varying vec3 at;
        void main() {
          vec3 dir = normalize(at), c = haze(dir);
          float up = max(dir.y,0.);
          // sheets of cloud, drawn out along the horizon
          vec2 p = dir.xz/(up+.16);
          float sheet = noise(vec3(p*.85+vec2(uTime*.006,0.),uTime*.008)), tuft = noise(vec3(p*2.7+1.5*sheet,uTime*.012+4.));
          float cloud = smoothstep(-.25,.62,sheet+.42*tuft)*smoothstep(.015,.22,up);
          c *= 1.-.30*cloud*(1.+1.1*uStorm) + .13*tuft*smoothstep(.03,.3,up);
          c += haze(vec3(dir.x,.02,dir.z))*.10*smoothstep(.1,.5,-sheet)*smoothstep(.04,.3,up);
          if (uStorm > .01) {
            // Rain hangs below the cloud in veils that seldom reach the ground.
            vec2 way = normalize(dir.xz);
            float veil = noise(vec3(way*5.5+vec2(up*1.4,0.),uTime*.012)), thread = noise(vec3(way*30.+up*3.,up*1.2));
            c *= 1.-uStorm*.46*smoothstep(-.12,.62,veil+.16*thread)*(1.-smoothstep(.06,.70,up))*smoothstep(-.01,.05,up);
          }
          gl_FragColor = vec4(mix(haze(vec3(dir.x,0.,dir.z)),c,smoothstep(0.,.05+.16*uStorm,up)*uReveal+(1.-uReveal)*.4),1.);
        }`,
    })
    dome.renderOrder = 1
    this.company.push(dome)

    const lake = this.lake(above, offing())
    lake.renderOrder = 2
    lake.frustumCulled = false

    const base = station()
    this.mesh(above, base, this.metal(false))
    this.image = this.mesh(above, base, this.metal(true))
    this.mirror(this.image)
    // Until the ground is there, haze closes the view below the horizon as well.
    this.veil = this.lake(above, new PlaneGeometry(2 * CHART, 2 * CHART).rotateX(-Math.PI / 2).translate(0, -40, 0))
    this.veil.renderOrder = 2

    this.mesh(below, piles(), this.metal(false))

    // Rain falls no faster than a walk here, in drops the size of peas.
    this.rain = this.mesh(above, swarm(QUEST ? 1500 : 2600, 61), {
      transparent: true, depthWrite: false,
      vertexShader: common + `
        attribute vec4 seed;
        varying vec2 across;
        varying vec4 tint;
        void main() {
          const float span = 19.;
          vec3 fall = vec3(.34,-1.75,.16)*(.82+.36*seed.w);
          vec3 rel = (fract(seed.xyz+(fall*uTime-uEye)/span)-.5)*span, p = uEye+rel;
          float d = length(rel), wide = max(.0062+.005*seed.w,.0013*d), show = step(fract(seed.w*57.),uStorm)*smoothstep(2.1,2.9,d)*(1.-smoothstep(6.5,9.4,d))*step(0.,p.y);
          vec3 along = normalize(fall), side = normalize(cross(along,rel));
          across = position.xy;
          vec3 back = haze(vec3(rel.x,abs(rel.y),rel.z)/d);
          tint = vec4(back,show*.85*min(1.,.011/wide+.25));
          p += side*position.x*wide - along*position.y*(.055+.05*seed.w);
          gl_Position = show > 0. ? projectionMatrix*modelViewMatrix*vec4(p,1.) : vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: `
        varying vec2 across;
        varying vec4 tint;
        void main() {
          float r = across.x*across.x, end = 1.-square_(across.y);
          // a drop shows the bright sky upside down between two dark sides
          vec3 c = tint.rgb*mix(1.75,.34,smoothstep(.05,.75,r));
          gl_FragColor = vec4(c,tint.a*(1.-r)*smoothstep(0.,.5,end));
        }`.replace('varying vec2', 'float square_(float x) { return x*x; }\n        varying vec2'),
    })
    this.rain.renderOrder = 5

    const deep = this.mesh(below, new SphereGeometry(300, 24, 16), {
      side: DoubleSide,
      vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: common + 'varying vec3 at; void main() { gl_FragColor = vec4(sea(normalize(at)),1.); }',
    })
    deep.renderOrder = 1
    this.company.push(deep)

    // Slanting shafts of daylight below the ripples.
    this.glow(below, 2, swarm(QUEST ? 12 : 18, 5), {
      side: DoubleSide,
      vertexShader: common + `
        attribute vec4 seed;
        varying vec3 shaft;
        varying float power;
        void main() {
          const float span = 74.;
          vec2 rel = (fract(seed.xy-uEye.xz/span)-.5)*span, foot = uEye.xz+rel;
          float range = length(rel), t = .5-.5*position.y, wide = mix(1.1,2.6,seed.z)*(1.+1.3*t);
          vec3 p = vec3(foot.x,-.05,foot.y) + vec3(-SUN.x*.42,-1.,-SUN.z*.42)*t*30.;
          vec2 to = uEye.xz-p.xz;
          p.xz += vec2(to.y,-to.x)/max(length(to),.01)*position.x*wide;
          shaft = vec3(position.x,t,seed.w*40.);
          power = (1.-smoothstep(20.,37.,range))*smoothstep(2.5,9.,range)*exp(.05*uEye.y)*(1.-.85*uStorm)*exp(-.03*distance(p,uEye));
          gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
      fragmentShader: common + `
        varying vec3 shaft;
        varying float power;
        void main() {
          float side = 1.-shaft.x*shaft.x, comb = .65+.75*noise(vec3(shaft.x*2.6+shaft.z,uTime*.10,shaft.z));
          gl_FragColor = vec4(vec3(.74,.34,.082)*.42*power*side*side*max(0.,comb)*square(1.-shaft.y)*smoothstep(0.,.05,shaft.y),1.);
        }`,
    })

    // The lit cloud before each lamp. A coarse grid is enough to sum the beams.
    this.beams = this.glow(below, 3, new PlaneGeometry(2, 2, 40, 32), {
      vertexShader: common + `
        varying vec3 at;
        varying float scatter;
        void main() {
          vec3 dir = normalize(vec3(position.xy*vec2(1.6,1.3),-1.));
          scatter = 0.;
          for (int i = 0; i < 24; i++) {
            float t = 1.7*pow(1.16,float(i));
            scatter += beam(dir*t)*t*exp(-.075*t)/(1.+.45*t);
          }
          vec2 edge = 1.-smoothstep(.6,1.,abs(position.xy));
          scatter *= edge.x*edge.y;
          at = uEye+uTurn*dir*7.;
          gl_Position = projectionMatrix*modelViewMatrix*vec4(dir*3.1,1.);
        }`,
      fragmentShader: common + `
        varying vec3 at;
        varying float scatter;
        void main() { gl_FragColor = vec4(vec3(.36,.235,.115)*.030*scatter*(1.+.5*noise(at*.42-vec3(0.,uTime*.05,uTime*.03))),1.); }`,
    })
    this.company.push(this.beams)

    // Flakes that sink from the sky, and the bubbles of the seep and of a dive.
    const seeps = 420
    this.glow(below, 4, swarm((QUEST ? 1500 : 2800) + seeps, 23), {
      vertexShader: common + `
        attribute vec4 seed;
        uniform float uPlunge;
        varying vec3 across;
        varying vec3 light;
        void main() {
          vec3 p;
          float size, fade, bubble = 0.;
          if (gl_InstanceID >= ${seeps}) {
            const float span = 21.;
            vec3 rel = (fract(seed.xyz+(vec3(.10,-.12,.05)*uTime-uEye)/span)-.5)*span;
            p = uEye+rel+.3*sin(vec3(.31,.23,.27)*uTime+seed.w*vec3(61.,83.,47.));
            size = mix(.006,.030,pow(seed.w,7.));
            float d = distance(p,uEye);
            fade = smoothstep(2.3,3.6,d)*(1.-smoothstep(7.2,10.3,d))*smoothstep(.1,1.,-p.y);
          } else if (gl_InstanceID >= 90) {
            // four plumes, each swinging a little as it climbs
            bubble = 1.;
            float plume = floor(seed.x*4.), t = fract(seed.y+uTime*(.020+.012*seed.w)), high = t*41.;
            vec2 foot = vec2(${landmarks.seep.map(v => v.toFixed(1)).join()})+4.6*vec2(cos(plume*1.9),sin(plume*1.9))*step(.5,plume);
            float spread = .12+.07*high;
            p = vec3(foot.x,-40.6+high,foot.y);
            p.xz += spread*vec2(cos(seed.z*6.3+high*.5),sin(seed.z*6.3+high*.5))*(.3+seed.w)+.35*sin(high*.25+uTime*.4+plume*2.);
            size = (.018+.05*seed.w*seed.w)*(1.+.8*t);
            fade = smoothstep(0.,.03,t)*(1.-smoothstep(-1.5,-.1,p.y))*smoothstep(1.7,2.6,distance(p,uEye));
          } else {
            bubble = 1.;
            float t = fract(seed.y*3.+uTime*(.38+.3*seed.w)), a = seed.x*6.283;
            p = uEye+vec3(cos(a)*(1.55+.7*seed.z),-1.5+t*4.2,sin(a)*(1.6+.7*seed.z));
            p.xz += .07*sin(uTime*7.+seed.zw*40.);
            size = .008+.022*seed.w*seed.w;
            fade = uPlunge*sin(t*3.1416)*step(p.y,-.05);
          }
          float d = distance(p,uEye), seen = max(size,.0012*d), lamp = flood(p);
          vec3 day_ = vec3(1.,.46,.11)*day(p.y);
          light = (vec3(1.,.90,.72)*lamp*mix(1.6+3.2*fract(seed.w*91.),3.4,bubble)+day_*mix(.12,.62,bubble)+vec3(.012,.006,.002))*exp(-.03*d);
          light *= fade*min(1.,square(size/seen)*1.7);
          across = vec3(position.xy,bubble);
          vec4 view = modelViewMatrix*vec4(p,1.);
          view.xy += position.xy*seen*length(modelViewMatrix[0].xyz);
          gl_Position = fade > 0. ? projectionMatrix*view : vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: `
        varying vec3 across;
        varying vec3 light;
        void main() {
          float r2 = dot(across.xy,across.xy), solid = max(0.,1.-r2)*(1.-.5*r2);
          // a bubble is a bright rim and one spark
          float rim = smoothstep(.25,.85,r2)*(1.-smoothstep(.9,1.,r2)), spark = exp(-22.*dot(across.xy-vec2(-.3,.42),across.xy-vec2(-.3,.42)));
          gl_FragColor = vec4(light*(across.z > .5 ? .9*rim+1.7*spark+.06*solid : solid),1.);
        }`,
    })

    this.craft = this.mesh(root, cabin(), this.metal(false, true))

    // Beads on the glass: they land, gather, and slide back once they are heavy enough.
    this.drops = this.mesh(root, swarm(QUEST ? 220 : 360, 97), {
      transparent: true, depthWrite: false, side: DoubleSide,
      vertexShader: common + `
        attribute vec4 seed;
        uniform float uWet;
        uniform mat3 uYaw;
        varying vec3 across;
        varying vec4 tint;
        void main() {
          float pace = .045+.10*fract(seed.w*17.), t = uTime*pace+seed.z*9., age = fract(t);
          vec3 pick = random3(ivec3(gl_InstanceID,int(floor(t)),7));
          float a = pick.x*2.35, slide = smoothstep(.45,1.,age)*(seed.w > .55 ? 1. : .12), run = slide*slide*(.35+.5*seed.w);
          float e = mix(-.30,1.05,pick.y*.5+.5)-run;
          vec3 glass = vec3(sin(a)*cos(e*.93)*1.23,1.075*sin(e),-cos(a)*cos(e*.93)*1.38);
          vec3 side = normalize(cross(vec3(0.,1.,0.),glass)), high = normalize(cross(glass,side));
          float show = step(pick.z*.5+.5,uWet)*step(-.47,e), size = (.0045+.0125*seed.w*seed.w)*smoothstep(0.,.025,age)*(1.-.35*slide)*(1.-smoothstep(.93,1.,age));
          // a splash is wide at first
          float flat_ = 1.+1.6*exp(-age*70.);
          vec3 p = glass+side*position.x*size*flat_+high*position.y*size*flat_*(1.+.35*seed.x+3.2*slide*step(.55,seed.w)*max(0.,position.y));
          across = vec3(position.xy,slide*step(.55,seed.w));
          vec3 out_ = uYaw*normalize(glass);
          vec3 back = uEye.y < 0. ? sea(out_) : haze(vec3(out_.x,abs(out_.y)*.6+.05,out_.z));
          tint = vec4(back,show);
          gl_Position = show > 0. && size > .0002 ? projectionMatrix*modelViewMatrix*vec4(p,1.) : vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: `
        varying vec3 across;
        varying vec4 tint;
        void main() {
          vec2 q = across.xy;
          q.x /= mix(1.,1.-.55*max(0.,q.y),across.z);
          float r2 = dot(q,q);
          if (r2 > 1.) discard;
          // The view is upside down in a drop: bright at the foot, dark at the top.
          float lens = smoothstep(-.9,.75,-q.y+.25*r2), spark = exp(-30.*dot(q-vec2(-.3,.38),q-vec2(-.3,.38)));
          vec3 c = tint.rgb*(mix(.22,1.65,lens)+2.2*spark);
          gl_FragColor = vec4(c,tint.a*mix(.30,.92,smoothstep(.1,.9,r2))*(1.-smoothstep(.82,1.,r2))*(1.-.45*across.z*max(0.,across.y)));
        }`,
    })
    this.drops.renderOrder = 8
    for (const thing of [this.craft, this.drops, this.rain]) thing.frustumCulled = false
  }

  /** The ground takes its place once it has been made. */
  settle(land: Land) {
    const { above, below } = this
    const shape = (s: Shape, count = s.index.length) => {
      const g = new BufferGeometry()
      g.setIndex(new BufferAttribute(count < s.index.length ? s.index.slice(0, count) : s.index, 1))
      g.setAttribute('position', new BufferAttribute(s.position, 3))
      g.setAttribute('normal', new BufferAttribute(s.normal, 4, true))
      g.setAttribute('bake', new BufferAttribute(s.bake, 4, true))
      g.computeBoundingSphere()
      return g
    }
    for (const s of land.dry) {
      const g = shape(s)
      this.mesh(above, g, { vertexShader: landVertex(false), fragmentShader: landFragment(false) })
      // the sphere that decides whether it can be seen has to hold the image as well
      g.boundingSphere = new Sphere(new Vector3(g.boundingSphere!.center.x, 0, g.boundingSphere!.center.z), g.boundingSphere!.radius + Math.abs(g.boundingSphere!.center.y))
      this.mirror(this.mesh(above, g, { vertexShader: landVertex(true), fragmentShader: landFragment(true) }))
    }
    for (const s of land.wet) {
      const bed = shape(s), surface = shape(s, s.bare)
      this.mesh(below, bed, { vertexShader: landVertex(false), fragmentShader: bedFragment })
      this.lake(above, surface).renderOrder = 2
      this.mesh(below, surface, { side: DoubleSide, vertexShader: lakeVertex, fragmentShader: undersideFragment })
    }
  }

  private lake(parent: Object3D, geometry: BufferGeometry) {
    return this.mesh(parent, geometry, { side: DoubleSide, depthWrite: false, vertexShader: lakeVertex, fragmentShader: lakeFragment })
  }
  private metal(mirror: boolean, cabin = false) {
    return { uniforms: { uCabin: { value: cabin } }, vertexShader: metalVertex(mirror), fragmentShader: metalFragment(mirror), side: cabin ? DoubleSide : FrontSide }
  }
  /** An image in the lake is drawn over it, inside out. */
  private mirror(mesh: Mesh<BufferGeometry, ShaderMaterial>) {
    mesh.renderOrder = 3
    Object.assign(mesh.material, { side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: true })
  }

  private mesh(parent: Object3D, geometry: BufferGeometry, look: Parameters<typeof paint>[0]) {
    const mesh = new Mesh(geometry, paint({ ...look, uniforms: { ...this.uniforms, ...look.uniforms } }))
    parent.add(mesh)
    return mesh
  }
  private glow(parent: Object3D, order: number, geometry: BufferGeometry, look: Parameters<typeof paint>[0]) {
    const mesh = this.mesh(parent, geometry, { ...look, ...additive })
    mesh.renderOrder = order
    mesh.frustumCulled = false
    this.glowing.push(mesh.material)
    return mesh
  }

  /** `ready` once the ground is there. If the pilot had to wait for it, the haze then lifts. */
  update({ position, attitude, time, storm, speed }: TitanScene, lamp: boolean, ready: boolean) {
    const u = this.uniforms, under = position.y < 0, dt = clamp(time - u.uTime.value, 0, 0.1), { heading } = this
    if (this.under !== undefined && under !== this.under) {
      // Air follows the craft down, and liquid runs off the glass when it comes up again.
      u.uPlunge.value = under ? 1 : 0
      u.uWet.value = under ? 0 : 1
    }
    this.under = under
    u.uTime.value = time
    u.uStorm.value = storm
    u.uSpeed.value = Math.abs(speed)
    u.uEye.value.copy(position)
    u.uLamp.value = lamp ? 1 : 0
    this.late ||= !ready
    u.uReveal.value = !ready ? 0 : this.late ? Math.min(1, u.uReveal.value + dt / 1.6) : 1
    u.uPlunge.value = damp(u.uPlunge.value, 0, 0.55, dt)
    u.uWet.value = damp(u.uWet.value, under ? 0 : storm * 0.9, under ? 6 : 0.35, dt)

    this.root.quaternion.copy(attitude).invert()
    this.root.position.copy(position).negate().applyQuaternion(this.root.quaternion)
    u.uTurn.value.setFromMatrix4(this.turn.makeRotationFromQuaternion(attitude))
    // The craft stays level, whichever way the pilot looks: keep the turn about the vertical and drop the rest.
    heading.set(0, attitude.y, 0, attitude.w)
    if (heading.lengthSq() < 1e-6) heading.identity()
    else heading.normalize()
    u.uYaw.value.setFromMatrix4(this.turn.makeRotationFromQuaternion(heading))
    for (const thing of [this.craft, this.drops]) {
      thing.position.copy(position)
      thing.quaternion.copy(heading)
    }
    for (const thing of this.company) thing.position.copy(position)
    this.beams.quaternion.copy(attitude)
    this.beams.visible = lamp
    this.rain.visible = storm > 0.01
    this.image.visible = ready
    this.veil.visible = !ready
    this.drops.visible = u.uWet.value > 0.01
    this.above.visible = !under
    this.below.visible = under
    // The scene may enter or leave a headset, or be built while one is worn.
    for (const material of this.glowing) blend(material, exposure.value >= 0)
  }

  dispose() {
    this.root.removeFromParent()
    this.root.traverse(o => {
      if (!(o instanceof Mesh)) return
      o.geometry.dispose()
      o.material.dispose()
    })
    this.root.clear()
  }
}
