import { BufferAttribute, BufferGeometry, Group, MathUtils, Mesh, Vector2, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CRUST, MOUND, ROCK, rockDistance, SWELL, VEIN, visitorDistance, WAVES, type Piece } from '../sim/visitor-shape.ts'
import { calm } from './camera.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'

const num = (x: number) => x.toFixed(4), vector = (v: Vector3) => `vec3(${v.toArray().map(num).join()})`

/** Repeatable scatter: everyone meets the same visitor. */
const scatter = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** `coat` is how open to the sky a point is, 0 for rock or 1 for copper, then a seed and metres below the top of a column. */
function dress(position: number[], normal: number[], coat: number[], index: number[]) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  g.setAttribute('coat', new BufferAttribute(new Float32Array(coat), 4))
  g.setIndex(index)
  return g
}

/** The rock as a net of quads, one vertex to each cell that the surface passes through. */
function* rock() {
  const cell = .44, from = [-14, -8, -8.4], size = [64, 37, 39] as const, [w, h, d] = size
  const field = new Float32Array(w * h * d), vertex = new Int32Array(w * h * d).fill(-1), step = [1, w, w * h] as const
  for (let row = 0, i = 0; row < h * d; row++) {
    if (!(row % 8)) yield
    const j = row % h, k = Math.floor(row / h)
    for (let skip = 0, gap = 0, n = 0; n < w; n++, i++) {
      // Far from the surface, one look serves for several cells.
      if (!skip--) {
        gap = rockDistance(from[0]! + n * cell, from[1]! + j * cell, from[2]! + k * cell)
        skip = Math.max(0, Math.floor(Math.abs(gap) * .6 / cell) - 1)
      }
      field[i] = gap
    }
  }
  const position: number[] = [], normal: number[] = [], coat: number[] = [], index: number[] = []
  const e = .03
  for (let k = 0; k < d - 1; k++) for (let j = 0; j < h - 1; j++) for (let n = 0; n < w - 1; n++) {
    if (!n && !(j % 4)) yield
    const i = n + w * (j + h * k), inside = field[i]! < 0
    if (Math.abs(field[i]!) > 2 * cell) continue
    let x = 0, y = 0, z = 0, crossings = 0
    for (let edge = 0; edge < 12; edge++) {
      const axis = edge >> 2, u = edge & 1, v = edge >> 1 & 1, a = [0, 0, 0]
      a[(axis + 1) % 3] = u
      a[(axis + 2) % 3] = v
      const p = i + a[0]! + w * (a[1]! + h * a[2]!), one = field[p]!, two = field[p + step[axis]!]!
      if (one < 0 === two < 0) continue
      a[axis] = one / (one - two)
      x += a[0]!
      y += a[1]!
      z += a[2]!
      crossings++
    }
    if (!crossings) continue
    x = from[0]! + (n + x / crossings) * cell
    y = from[1]! + (j + y / crossings) * cell
    z = from[2]! + (k + z / crossings) * cell
    // The corners tell roughly which way is out. A second step from there lands within a hair of the surface.
    let nx = field[i + 1]! - field[i]!, ny = field[i + w]! - field[i]!, nz = field[i + w * h]! - field[i]!
    for (let pass = 0; pass < 2; pass++) {
      if (pass) {
        const a = rockDistance(x + e, y - e, z - e), b = rockDistance(x - e, y - e, z + e)
        const c = rockDistance(x - e, y + e, z - e), o = rockDistance(x + e, y + e, z + e)
        nx = a - b - c + o
        ny = c + o - a - b
        nz = b + o - a - c
      }
      const gap = rockDistance(x, y, z), length = Math.hypot(nx, ny, nz) || 1
      nx /= length
      ny /= length
      nz /= length
      x -= nx * gap
      y -= ny * gap
      z -= nz * gap
    }
    let shut = 0
    for (const [reach, weight] of [[.5, .3], [1.4, .35], [3.4, .35]] as const) {
      shut += weight * MathUtils.clamp(1 - rockDistance(x + nx * reach, y + ny * reach, z + nz * reach) / reach, 0, 1)
    }
    vertex[i] = position.length / 3
    position.push(x, y, z)
    normal.push(nx, ny, nz)
    coat.push(1 - shut, 0, 0, 0)
    // Join the four cells round each edge that leaves this corner. The surface never reaches the border of the grid.
    for (let axis = 0; axis < 3; axis++) {
      if (inside === field[i + step[axis]!]! < 0) continue
      const u = step[(axis + 1) % 3]!, v = step[(axis + 2) % 3]!
      const a = vertex[i]!, b = vertex[i - u]!, c = vertex[i - u - v]!, o = vertex[i - v]!
      if (inside) index.push(a, b, c, a, c, o)
      else index.push(a, c, b, a, o, c)
    }
  }
  return dress(position, normal, coat, index)
}

const OUT = new Vector3(), ALONG = new Vector3(), ACROSS = new Vector3()
visitorDistance(CRUST, OUT)
ALONG.set(.86, .5, 0).addScaledVector(OUT, -OUT.dot(new Vector3(.86, .5, 0))).normalize()
ACROSS.crossVectors(OUT, ALONG)

/** Copper that grew in columns, packed as tightly as cooling basalt. Their worn tops follow the shape the boots feel. */
function* columns() {
  const position: number[] = [], normal: number[] = [], coat: number[] = [], index: number[] = []
  const pitch = .37, p = new Vector3(), axis = new Vector3(), n = new Vector3(), out = new Vector3(), corner = new Vector2()
  /** Neighbours share their corners, so shifting a corner by its own seed keeps the pack closed. */
  const place = (x: number, y: number) => {
    const seed = Math.round(x * 97) * 3 + Math.round(y * 89) * 7
    return corner.set(x + (scatter(seed) - .5) * .5, y + (scatter(seed + 1) - .5) * .5).multiplyScalar(pitch)
  }
  for (let row = -6; row <= 6; row++) for (let column = -8; column <= 8; column++) {
    if (column === -8) yield
    const x = column + (row & 1) / 2, y = row * .866, seed = row * 31 + column * 7 + 900
    const far = Math.hypot(x * pitch / 1.95, y * pitch / 1.3), central = !row && !column
    if (far > 1.12 - .35 * scatter(seed)) continue
    // The pack fans out from a root deep in the rock.
    axis.copy(OUT).multiplyScalar(3.1).addScaledVector(ALONG, x * pitch * .75).addScaledVector(ACROSS, y * pitch * .75).normalize()
    p.copy(CRUST).addScaledVector(ALONG, x * pitch).addScaledVector(ACROSS, y * pitch)
    for (let i = 0; i < 12; i++) p.addScaledVector(axis, -visitorDistance(p))
    p.addScaledVector(axis, central ? 0 : .05 - .62 * scatter(seed + 2) ** 1.7 - .2 * far * scatter(seed + 3))
    const first = position.length / 3, tone = scatter(seed + 4)
    const add = (depth: number, rim: number) => {
      position.push(...n.toArray())
      normal.push(...out.toArray())
      coat.push(rim, 1, tone, depth)
    }
    n.copy(p).addScaledVector(axis, -.012)
    out.copy(axis)
    add(.012, 0)
    for (const [grow, depth, tilt] of [[.72, 0, .12], [.95, .05, .8], [.95, 1.3, 1]] as const) for (let i = 0; i < 6; i++) {
      const a = (i + .5) * Math.PI / 3, c = place(x + Math.cos(a) * .577, y + Math.sin(a) * .577)
      const u = (c.x - x * pitch) * grow, v = (c.y - y * pitch) * grow, spread = 1 - depth * .24
      out.copy(ALONG).multiplyScalar(u).addScaledVector(ACROSS, v).normalize().multiplyScalar(tilt).addScaledVector(axis, 1 - tilt).normalize()
      n.copy(p).addScaledVector(ALONG, u * spread).addScaledVector(ACROSS, v * spread).addScaledVector(axis, -depth)
      add(depth, 1)
    }
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6, a = first + 1 + i, b = first + 1 + j
      index.push(first, a, b)
      for (const ring of [6, 12]) index.push(a + ring - 6, a + ring, b + ring, a + ring - 6, b + ring, b + ring - 6)
    }
  }
  return dress(position, normal, coat, index)
}

const piece = (p: Piece) => {
  const [ax, ay, az, bx, by, bz, ra, rb, blend] = p.map(num)
  return `d = melt(d,p,vec3(${ax},${ay},${az}),vec3(${bx},${by},${bz}),${ra},${rb},${blend});`
}

/** The same shape again, for the shadows it throws upon itself. */
const SHAPE = `
  float melt(float d, vec3 p, vec3 a, vec3 b, float ra, float rb, float blend) {
    vec3 u = b-a;
    p -= a;
    float t = clamp(dot(p,u)/dot(u,u),0.,1.), gap = length(p-u*t)-mix(ra,rb,t);
    float h = max(0.,abs(blend)-abs(blend > 0. ? d-gap : d+gap));
    return (blend > 0. ? min(d,gap) : max(d,-gap)) - h*h/(4.*blend);
  }
  float shape(vec3 p) {
    float d = 1e3;
    ${[...ROCK, MOUND].map(piece).join('\n    ')}
    return d + ${num(SWELL)}*sin(p.x*${num(WAVES[0])}+1.)*sin(p.y*${num(WAVES[1])}+2.)*sin(p.z*${num(WAVES[2])}+.6);
  }`

const VERTEX = (QUEST ? '#define LEAN\n' : SHAPE) + `
  attribute vec4 coat;
  uniform vec3 sun, flood;
  uniform float anchored;
  varying vec3 at, n, eye, ahead;
  varying vec4 trait;
  varying vec2 lit;

  #ifndef LEAN
  /** How much of a light gets past the rest of the visitor. Between vertices it turns into a soft edge. */
  float reaches(vec3 p, vec3 to) {
    float open = 1., t = .3;
    for (int i = 0; i < 6; i++) {
      float d = shape(p+to*t);
      open = min(open,.5+4.*d/t);
      t += clamp(d,.35,3.);
    }
    return clamp(open,0.,1.);
  }
  #endif
  void main() {
    at = position;
    n = normal;
    trait = coat;
    mat3 turn = mat3(modelViewMatrix);
    float size2 = dot(turn[0],turn[0]);
    eye = -(modelViewMatrix[3].xyz*turn)/size2;
    ahead = -vec3(turn[0].z,turn[1].z,turn[2].z)*inversesqrt(size2);
    #ifdef LEAN
    // Reuse the baked exposure on Quest instead of marching two rays per vertex and eye.
    lit = vec2(mix(.5, 1., coat.x));
    #else
    // A column is lit as high as it stands. Its own depth darkens it further down.
    vec3 from = position + (coat.y > .5 ? ${vector(OUT)}*(coat.w+.12) : normal*.12);
    lit = vec2(dot(sun,sun) > 0. ? reaches(from,normalize(sun)) : 0.,anchored > 0. ? reaches(from,normalize(flood-from)) : 0.);
    #endif
    gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`

const FRAGMENT = noiseGlsl + `
  uniform vec3 sun, flood;
  uniform float time, lamp, anchored;
  varying vec3 at, n, eye, ahead;
  varying vec4 trait;
  varying vec2 lit;
  const vec3 CRUST = ${vector(CRUST)}, OUT = ${vector(OUT)};

  #ifndef LEAN
  vec4 slopes(vec3 p) {
    const vec2 o = vec2(.03,0.);
    float h = noise(p);
    return vec4(h,(vec3(noise(p+o.xyy),noise(p+o.yxy),noise(p+o.yyx))-h)/o.x);
  }
  #endif
  /** How much light a seam sheds this far from its wall, for its half width. */
  float glow(vec2 s) { return min(1.,s.y*6.)/(1.+square(max(0.,s.x)/.2)); }

  /**
   * The glass fills cracks that run right through the rock: metres to the nearest wall, below zero in the glass, then
   * half its width there, metres above the middle of the main seam, and how much of its light falls here.
   */
  vec4 seam(vec3 p) {
    float bend = .3*p.x+.62*sin(p.x*.62)+.13*sin(p.x*2.3)+.05*sin(p.x*5.1+p.z*2.), side = p.y-bend+.32*(p.z-${num(VEIN.z)})+.12*sin(p.z*1.3-${num(VEIN.z * 1.3)});
    float swell = .72+.34*sin(p.x*1.9+1.4*sin(p.z*.9+p.x*.7)+1.2);
    float wide = (.13+.46*exp(-.2*p.x*p.x))*swell*(.4+.6*smoothstep(-3.,4.,p.z))+.01;
    vec2 best = vec2(abs(side)*.86-wide,wide);
    float shed = glow(best);
    // One branch drops towards the undercut and one climbs to the brow.
    float drop = p.x+1.5-.34*p.y+.3*sin(p.y*1.4)+.09*sin(p.y*4.3+p.z), low = max(0.,.2-side);
    float w = .17*exp(-.35*low)*(.8+.4*sin(p.y*2.7))+.006;
    float d = max(abs(drop)*.9-w,side-.1);
    if (d < best.x) best = vec2(d,w);
    shed = max(shed,glow(vec2(d,w)));
    float climb = p.x-1.9-.55*p.y-.28*sin(p.y*1.9+.5)+.2*p.z-${num(VEIN.z * .2)}, high = max(0.,side);
    w = .12*exp(-.4*high)*(.8+.4*sin(p.y*3.1+1.))+.005;
    d = max(abs(climb)*.8-w,-side-.1);
    if (d < best.x) best = vec2(d,w);
    shed = max(shed,glow(vec2(d,w)));
    // Threads keep the main seam company.
    float thread = abs(side+.16*sin(p.x*2.7+p.z)+.05*sin(p.x*7.3))-.72-.3*sin(p.x*.83+.4);
    w = .026*smoothstep(-.35,.5,sin(p.x*1.37+p.z*.6+sign(side)));
    d = abs(thread)*.8-w+.006;
    if (d < best.x) best = vec2(d,w+.004);
    shed = max(shed,glow(vec2(d,w)));
    return vec4(best,side,shed);
  }

  /** Glass breaks into shards: metres from here to the nearest break, and three random numbers for this shard. */
  vec4 shard(vec3 p) {
    vec3 q = p*1.7+.12*sin(p.zxy*3.1), cell = floor(q-.5), mine = vec3(0.);
    float first = 9., second = 9.;
    for (int i = 0; i < 8; i++) {
      vec3 c = cell+vec3(i&1,i>>1&1,i>>2), seed = random3(ivec3(c)+77);
      float d = distance(q,c+.5+.46*seed);
      if (d < first) { second = first; first = d; mine = seed; }
      else second = min(second,d);
    }
    return vec4((second-first)*.4,mine);
  }

  /** The colours of a film so many wavelengths thick. */
  vec3 sheen(float x) { return .5+.5*cos(6.2831853*(x*vec3(1.,1.18,1.42)+vec3(0.,.08,.2))); }

  /** Starlight and the band of the galaxy, for whatever is polished enough to show them. */
  vec3 sky(vec3 d, float blur) {
    float band = abs(dot(d,vec3(.31,.86,-.4)));
    return vec3(.05,.07,.115)+vec3(.30,.33,.42)*(1.-smoothstep(0.,.22+blur,band))+vec3(.10,.13,.2)*smoothstep(-.2,1.,d.y);
  }

  void main() {
    vec3 V = eye-at;
    float range = length(V);
    V /= range;
    vec3 base = normalize(n), N;
    // Metres to a pixel, measured along the surface
    float px = max(length(dFdx(at)),length(dFdy(at)));
    bool copper = trait.y > .5;
    float day = min(1.,length(sun)), open = copper ? exp(-2.6*trait.w) : trait.x;
    vec3 S = sun/max(day,1e-4);

    // Everything the lights have to say about a surface, for a normal that is not known yet
    vec3 F = flood-at;
    F = normalize(F);
    vec3 sunlight = vec3(2.9,2.75,2.5)*day*lit.x, work = vec3(1.5,1.62,1.75)*anchored*lit.y*exp(-.012*(square(at.x-1.5)+square(at.y)));
    // The helmet lamp shines from just above the eye. From afar, the same place stands for the ship's running lights.
    float beam = dot(-V,ahead);
    vec3 head = vec3(3.1,3.35,3.6)*lamp*(.05+.3*smoothstep(.77,.93,beam)+.8*smoothstep(.9,.985,beam))/(1.+.035*range*range)+vec3(.17,.2,.24);

    vec4 glass = seam(at);
    vec3 color;
    float shore = glass.x;
    if (!copper) {
      // A ragged edge
      if (shore < .5 && px < .2) shore += .045*noise(at*5.3)+.02*noise(at*17.);
      vec3 to = at-CRUST;
      float rise = dot(to,OUT), reach = length(to-OUT*rise)+max(0.,-1.2-rise);

      // Thumbprints from ages of ablation, then grit, down to grains of a millimetre
      vec3 slope = vec3(0.);
      float pits = 0., grit = 0., f = .93, tall = .42;
      for (int i = 0; i < 7; i++) {
        float shown = 1.-smoothstep(.25,.6,px*f);
        if (shown <= 0.) break;
        vec4 h = slopes(at*f+float(i)*vec3(3.7,8.1,5.3));
        if (i < 3) {
          // Sharp rims between round hollows
          float s = h.x/(abs(h.x)+.05);
          slope -= s*h.yzw*tall*shown;
          pits += (.2-abs(h.x))*shown*(i == 0 ? 1. : .55);
        } else {
          slope += h.yzw*tall*shown;
          grit += h.x*shown;
        }
        f *= 2.57;
        tall *= i == 2 ? .85 : .74;
      }
      // Copper creeps out of the pack and into every crack around it.
      float creep = reach < 4. ? 1.-smoothstep(-.12,.1,reach*.62-1.-2.1*pits-.35*grit) : 0.;
      // The rock is chipped where the glass meets it.
      vec3 uphill = normalize(vec3(-.42,1.,.32)*sign(glass.z)), toGlass = -uphill;
      float chipped = smoothstep(.74,1.,glass.w)*(.5+pits*2.);
      slope += toGlass*-.9*chipped;
      N = normalize(base-(slope-base*dot(slope,base)));

      float tone = noise(at*.37+9.);
      vec3 rock = mix(vec3(.021,.023,.028),vec3(.050,.039,.033),smoothstep(-.3,.6,tone+.5*pits))*(1.+.55*grit)*(1.+1.1*pits);
      rock *= 1.-.45*smoothstep(.12,.6,glass.w);
      rock = mix(rock,vec3(.10,.15,.20),clamp(chipped*.8,0.,1.));
      vec3 metal = vec3(.30,.085,.026)*(.6+1.5*grit+1.4*max(0.,pits));
      rock = mix(rock,metal,creep*.8)*(1.-2.6*creep*(1.-creep));
      float gloss = mix(.22,.8,creep)+chipped*.4;

      vec3 R = reflect(-V,N);
      float key = max(0.,dot(N,S))*smoothstep(-.05,.12,dot(base,S)), duty = max(0.,dot(N,F)), facing = max(0.,dot(N,V));
      vec3 ambient = (vec3(.44,.54,.80)*(.6+.4*N.y)+vec3(.09,.07,.06)*max(0.,-N.y))*open*open;
      vec3 light = sunlight*key+work*duty+head*facing+ambient;
      // The glass lights the rock beside it, the copper glows on its own surroundings.
      light += vec3(.2,1.05,2.5)*glass.w*(.3+max(0.,dot(N,normalize(toGlass+base*.35))));
      light += vec3(1.5,.5,.12)*.45*exp(-1.9*max(0.,reach-1.2));
      vec3 shine = sunlight*key*pow(max(0.,dot(R,S)),18.)+work*duty*pow(max(0.,dot(R,F)),18.)+head*facing*pow(max(0.,dot(R,V)),14.);
      shine += sky(R,.4)*open*pow(1.-facing,3.)*1.7;
      color = rock*light+shine*gloss*mix(vec3(.26,.28,.31),metal,creep);

      // Specks of mineral that catch a light now and then. Their size follows the pixels, so they never crawl.
      float level = log2(max(px*2.2,.004)), between = fract(level);
      for (int i = 0; i < 2; i++) {
        float size = exp2(floor(level)+float(i));
        vec3 q = at/size;
        vec3 r = random3(ivec3(floor(q))+i*61), m = normalize(r+.9*base);
        float grain = 1.-smoothstep(.15,.5,length(fract(q)-.5+.2*r));
        float few = step(.8,fract(r.x*37.+r.y*17.))*(i == 0 ? 1.-between : between)*grain;
        if (few < .02) continue;
        vec3 spark = sunlight*step(.0,dot(base,S))*pow(max(0.,dot(m,normalize(S+V))),160.)*2.4
          +work*pow(max(0.,dot(m,normalize(F+V))),160.)*2.+head*pow(max(0.,dot(m,V)),120.)*1.3
          +vec3(.5,.62,.8)*.35*open*pow(max(0.,dot(reflect(-V,m),normalize(vec3(.3,.8,.5)))),60.);
        color += few*spark*mix(vec3(.9,1.,1.15),vec3(1.,.72,.45),step(.45,r.z));
      }
    }

    if (copper) {
      // Flat sides, softened towards their worn edges
      vec3 side = normalize(cross(dFdx(at),dFdy(at)));
      if (dot(side,V) < 0.) side = -side;
      N = normalize(mix(side,base,.45));
      float top = 1.-smoothstep(.0,.09,trait.w), rings = trait.x*trait.x*(5.+4.*trait.z)+.5*noise(at*6.), distinct = 1.-smoothstep(.2,.5,fwidth(rings));
      vec4 fine = px < .03 ? slopes(at*31.)*(1.-smoothstep(.25,.6,px*31.)) : vec4(0.);
      vec4 dents = slopes(at*7.)*(1.-smoothstep(.25,.6,px*7.));
      vec3 slope = dents.yzw*.13+fine.yzw*.1;
      // Growth rings on the tops, and flutes down the sides
      slope += normalize(base-OUT*dot(base,OUT)+1e-4)*cos(rings*6.2831853)*.13*top*distinct;
      slope += OUT*cos(trait.w*41.+3.*dents.x+trait.z*9.)*.16*(1.-top)*(1.-smoothstep(.02,.06,px));
      N = normalize(N-(slope-N*dot(slope,N)));
      float facing = max(0.,dot(N,V)), key = max(0.,dot(N,S)), duty = max(0.,dot(N,F));
      vec3 R = reflect(-V,N);
      float worn = .5+.5*sin(rings*6.2831853);
      vec3 metal = mix(vec3(.60,.17,.045),vec3(.90,.36,.13),trait.z*.6+.4*fine.x+.25*worn*top);
      // Heat has left its colours on some of the tops.
      vec3 tint = sheen(.82+.34*trait.z+.05*rings+.5*(1.-facing));
      metal = mix(metal,metal*.55+.42*tint*vec3(1.,.55,.6),(.12+.36*trait.z*trait.z)*top);
      // Old oxide, and green where it has lain longest
      float age = smoothstep(.0,.5,.55*trait.w+.35*dents.x+.2*fine.x-.02);
      metal = mix(metal,vec3(.17,.065,.035),.72*age);
      metal = mix(metal,vec3(.10,.34,.27),.5*smoothstep(.26,.46,dents.x+.3*fine.x)*(1.-.7*top));
      vec3 light = sunlight*key+work*duty+head*facing;
      light += (vec3(.5,.52,.6)*(.65+.35*N.y))*open;
      light += vec3(.10,.55,1.25)*.5*exp(-.9*max(0.,shore))*open;
      vec3 shine = sunlight*key*pow(max(0.,dot(R,S)),26.)*2.2+work*duty*pow(max(0.,dot(R,F)),26.)*2.+head*pow(max(0.,dot(R,V)),20.)*1.4;
      shine += sky(R,.3)*open*(1.2+2.*pow(1.-facing,4.));
      color = metal*(light*open*.29+shine*(1.-.65*age)*.52);
      // Something still smoulders between the columns.
      float ember = smoothstep(.05,.5,trait.w)*(.75+.25*sin(time*.7+trait.z*6.));
      color += vec3(1.,.27,.035)*ember*(.55+.35*dents.x)*.8;
      color += vec3(1.,.5,.2)*.035*top;
    } else {
      // ——— The glass ———
      float soft = max(px*.7,.004), inside = 1.-smoothstep(-soft,soft,shore);
      if (inside > 0.) {
        // Broken like flint, in long shallow ripples
        vec4 chip = slopes(at*1.9+2.), ripple = slopes(at*6.7)*(1.-smoothstep(.25,.6,px*6.7));
        vec4 piece = shard(at);
        vec3 slope = chip.yzw*.2+ripple.yzw*.06+piece.yzw*.2;
        // It stands a little proud of its walls.
        vec3 G = normalize(base-(slope-base*dot(slope,base)));
        float facing = max(.02,dot(G,V)), fresnel = .05+.95*pow(1.-facing,5.);
        vec3 T = refract(-V,G,.67), R = reflect(-V,G), deep = vec3(0.);
        float pulse = .8+.2*sin(time*.55-at.x*.55)+.35*pow(.5+.5*sin(time*.31+at.x*.23),12.);
        // Look at four depths. Beyond the wall of the crack there is only dark rock.
        float depth = .025, left = 1.;
        for (int i = 0; i < 4; i++) {
          #ifdef LEAN
          if (i == 2) break;
          #endif
          vec3 q = at+T*depth;
          vec4 wall = seam(q);
          float within = 1.-smoothstep(-min(.07,wall.y*.6),.02,wall.x), cloud = noise(q*vec3(1.5,2.7,1.5)+float(i)*4.1);
          if (i == 2) piece = shard(q+3.);
          // Not every break shows all the way.
          float crack = i == 0 || i == 2 ? (1.-smoothstep(.0,.006+px*1.5,piece.x))*min(1.,.012/(.006+px*1.5))*smoothstep(-.25,.3,cloud) : 0., heart = smoothstep(0.,1.,-wall.x/max(wall.y,.02));
          cloud = smoothstep(-.35,.65,cloud+.35*piece.y);
          vec3 absorb = exp(-depth*vec3(7.,2.1,.35));
          vec3 own = vec3(.13,.55,1.15)*(.10+.75*cloud*heart+.65*heart*heart*heart)*pulse+vec3(.55,.9,1.15)*crack*(.2+.6*cloud);
          own += (sunlight*max(0.,dot(base,S))*.10+head*.05+work*.05)*(.2+cloud+crack*2.);
          deep += left*within*absorb*own*.72;
          left *= mix(.25,.84,within);
          depth *= 2.6;
        }
        // Thin films along the fractures
        vec3 tint = sheen(1.1*facing+.8*chip.x+.3*ripple.x+.2*piece.w+at.x*.11)*vec3(.72,.86,.85)+vec3(0.,0.,.38);
        vec3 body = deep*mix(vec3(1.),.45+1.1*tint,.38);
        vec3 shine = sky(R,.05)*(fresnel*2.4+.05)*(.3+1.4*tint)+vec3(.5,.7,1.)*tint*.05;
        shine += sunlight*pow(max(0.,dot(R,S)),600.)*7.+work*pow(max(0.,dot(R,F)),420.)*3.+head*pow(max(0.,dot(R,V)),420.)*1.5;
        // Pale here and there where it is thinnest, against the rock
        float rind = exp(-square((shore+.012)/.014))*(1.-smoothstep(.004,.03,px))*smoothstep(-.2,.5,chip.x+ripple.x);
        color = mix(color,body+shine+vec3(.35,.62,.8)*rind*.5,inside);
      }
    }
    gl_FragColor = vec4(max(color, vec3(0.)),1.);
  }`

/** A stranger from between the stars. Place and turn `root` like any other craft. Its Sun is in the visitor's own frame. */
export function* visitorModel() {
  const uniforms = {
    sun: { value: new Vector3() }, flood: { value: new Vector3(-3, 7, 34) },
    time: { value: 0 }, lamp: { value: 0 }, anchored: { value: 0 },
  }
  const stone = yield* rock(), copper = yield* columns()
  yield
  const geometry = mergeGeometries([stone, copper])
  geometry.computeBoundingSphere()
  const root = new Group()
  root.add(new Mesh(geometry, paint({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT })))
  let last: number | undefined
  /** `time` runs in seconds. Someone's helmet lamp follows their gaze. At anchor, the ship lights the working side. */
  function update(sun: Vector3, time: number, lamp: boolean, anchored: boolean) {
    const step = last === undefined ? 1 : MathUtils.clamp((time - last) / 1.2, 0, 1)
    last = time
    uniforms.sun.value.copy(sun)
    uniforms.time.value = calm.matches ? 0 : time
    uniforms.lamp.value = lamp ? 1 : 0
    uniforms.anchored.value += MathUtils.clamp((anchored ? 1 : 0) - uniforms.anchored.value, -step, step)
  }
  return { root, update }
}
