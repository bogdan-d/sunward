import { BufferAttribute, BufferGeometry, Color, Group, MathUtils, Matrix3, Matrix4, Mesh, Sphere, Vector2, Vector3, Vector4 } from 'three'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { disposeModel, paint } from './paint.ts'

type Mood = 'call' | 'listen' | 'answer' | 'silent'
type Part = readonly [kind: number, azimuth: number, seed: number, size: number]

/** What each vertex belongs to. A hoop adds its own number to the last one. */
const HUB = 0, PETAL = 1, INNER = 2, STAMEN = 3, CORE = 4, HOOP = 5

const SEVENTH = 2 * Math.PI / 7
/** The hoops keep the outline at four metres whatever the petals do. Those stay inside the smallest hoop. */
const HOOPS = [3.93, 3.8, 3.67] as const
/** The petals and stamens bend as arcs: metres long, the angle from the axis they leave at, and how far they turn. Shut, then open. */
const ARCS = [
  [[4.35, .95, -2.34], [3.3, .34, 1.3]],
  [[2.75, .8, -1.75], [2.75, .1, 1.15]],
  [[1.35, .5, -.9], [2.85, .12, .62]],
] as const
/** Where those arcs start: metres from the axis and along it. */
const ROOTS = [[.82, -.9], [.66, -.72], [.74, -.56]] as const

/**
 * How it behaves. `bloom` opens the petals, `spread` tilts the hoops apart and `turn` moves them, in radians a second.
 * Fronts of light leave every `period` seconds, `gap` apart, and take `travel` seconds from one radius to the other.
 */
const MOODS = {
  call: { hue: new Color(1, .27, .075), power: 1, bloom: .42, spread: .56, turn: .17, period: 5.4, count: 3, gap: .62, travel: 3.9, from: .3, to: 34, force: 1.2 },
  listen: { hue: new Color(.12, 1, .66), power: .95, bloom: .7, spread: .3, turn: .07, period: 3.6, count: 4, gap: .9, travel: 2.7, from: 15, to: .3, force: .55 },
  answer: { hue: new Color(1, .61, .17), power: 1.9, bloom: 1, spread: 1, turn: .52, period: 3.2, count: 4, gap: .8, travel: 3.1, from: .3, to: 36, force: 1.25 },
  silent: { hue: new Color(.27, .16, 1), power: .3, bloom: 0, spread: 0, turn: .025, period: 1, count: 0, gap: 0, travel: 1, from: 0, to: 0, force: 0 },
} as const

function sculpture() {
  const position: number[] = [], normal: number[] = [], part: number[] = [], index: number[] = []
  /** A sheet of quads. `at` gives a point and its normal for a column and a row. */
  const sheet = (columns: number, rows: number, own: Part, at: (i: number, j: number) => readonly number[], flip = false) => {
    const first = position.length / 3
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
      const [x, y, z, a, b, c, size] = at(i, j) as [number, number, number, number, number, number, number?]
      position.push(x, y, z)
      normal.push(a, b, c)
      part.push(own[0], own[1], own[2], size ?? own[3])
      if (i === columns || j === rows) continue
      const p = first + j * (columns + 1) + i, q = p + columns + 1
      if (flip) index.push(p, q, p + 1, p + 1, q, q + 1)
      else index.push(p, p + 1, q, p + 1, q + 1, q)
    }
  }

  // Petals carry only their place on the leaf. The shader bends them. More columns near the rims catch the light.
  for (const kind of [PETAL, INNER]) for (let n = 0; n < 7; n++) {
    const columns = kind === PETAL ? 8 : 6, rows = (kind === PETAL ? 20 : 14) >> +QUEST
    for (const side of [1, -1]) sheet(columns, rows, [kind, (n + (kind === INNER ? .5 : 0)) * SEVENTH, n / 7, 0],
      (i, j) => [Math.sin((i / columns - .5) * Math.PI), Math.min(.998, (j / rows) ** .92), side, 0, 0, 0], side < 0)
  }

  // A bead closes every stamen.
  const beads = [[0, .02], [.3, .015], [.65, .011], [.9, .01], [.93, .028], [.955, .055], [.975, .062], [.992, .042], [1, .002]] as const
  for (let n = 0; n < 14; n++) sheet(QUEST ? 5 : 7, beads.length - 1, [STAMEN, (n + .5) * SEVENTH / 2, (n * .618) % 1, 0], (i, j) => {
    const a = i / (QUEST ? 5 : 7) * 2 * Math.PI, [v, size] = beads[j]!
    const before = beads[Math.max(0, j - 1)]!, after = beads[Math.min(beads.length - 1, j + 1)]!
    const slope = (before[1] - after[1]) / (after[0] - before[0]) / 2.8
    return [Math.cos(a), Math.sin(a), v, slope, 0, 0, size]
  })

  const around = QUEST ? 22 : 36, down = QUEST ? 14 : 22
  sheet(around, down, [CORE, 0, 0, 0], (i, j) => {
    const a = i / around * 2 * Math.PI, b = j / down * Math.PI
    const x = Math.sin(b) * Math.cos(a), y = Math.sin(b) * Math.sin(a), z = Math.cos(b)
    return [x * .78, y * .78, z * .78, x, y, z]
  }, true)

  // The spindle behind the flower, turned on a lathe with softened edges
  const profile = [
    [.001, -3.45], [.09, -3.38], [.125, -3.26], [.09, -3.14], [.042, -3.05], [.055, -2.36], [.15, -2.3], [.19, -2.2], [.15, -2.1],
    [.08, -2.04], [.12, -1.72], [.33, -1.42], [.41, -1.37], [.41, -1.27], [.6, -1.14], [.86, -1.02], [.93, -.9], [.88, -.76], [.75, -.67], [.69, -.4],
  ] as const
  const lean = (k: number) => {
    const a = profile[MathUtils.clamp(k, 0, profile.length - 2)]!, b = profile[MathUtils.clamp(k, 0, profile.length - 2) + 1]!
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    return new Vector2((b[1] - a[1]) / length, (a[0] - b[0]) / length)
  }
  const sides = QUEST ? 28 : 49
  for (let k = 0; k < profile.length - 1; k++) sheet(sides, 1, [HUB, 0, 0, 0], (i, j) => {
    const a = i / sides * 2 * Math.PI, [r, z] = profile[k + j]!
    const n = lean(k).multiplyScalar(1.6).add(lean(k + (j ? 1 : -1))).normalize()
    return [r * Math.cos(a), r * Math.sin(a), z, n.x * Math.cos(a), n.x * Math.sin(a), n.y, a]
  })

  // Flat bands with seven swellings, and square edges
  const steps = QUEST ? 84 : 140
  for (const [h, radius] of HOOPS.entries()) for (const [out, side] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
    sheet(steps, 1, [HOOP + h, out, h / 3, 0], (i, j) => {
      const a = i / steps * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), swell = Math.max(0, Math.cos(a * (h === 1 ? 2 : 3.5)) ** 2 - .9) * 10
      const wide = .055 + .075 * swell ** 1.5, thick = .02 + .014 * swell, end = j ? 1 : -1
      // Walk round the rectangle: outside, front, inside, back.
      const r = radius + thick * (out || -side * end), z = wide * (side || out * end)
      return [r * c, r * s, z, out * c, out * s, side, a]
    })
  }

  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  g.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 4))
  g.setIndex(index)
  g.boundingSphere = new Sphere(new Vector3(), 4)
  return g
}

const num = (x: number) => x.toFixed(4), list = (v: readonly number[]) => `vec${v.length}(${v.map(num).join()})`

/** Where the eye is, in metres from the middle. The model may only be scaled evenly. */
const EYE = `
  vec3 viewer() {
    mat3 turn = mat3(modelViewMatrix);
    return -(modelViewMatrix[3].xyz*turn)/dot(turn[0],turn[0]);
  }`

const vertex = EYE + `
  attribute vec4 aPart;
  uniform mat3 uHoops[3];
  uniform float uTime, uBloom;
  varying vec3 vAt, vNormal, vAcross, vEye, vAhead;
  varying vec4 vSheet, vPart;

  /** A point in the plane through the axis, metres out and forward, then its heading there. */
  vec3 arc(float v, float bloom, vec2 root, vec3 shut, vec3 open) {
    vec3 f = mix(shut,open,bloom);
    float bend = .5*f.z*v, chord = f.x*v*(abs(bend) < .01 ? 1. : sin(bend)/bend);
    return vec3(root+chord*vec2(sin(f.y+bend),cos(f.y+bend)),f.y+f.z*v);
  }
  float width(float v, float bloom, bool inner) {
    float w = mix(.48,1.,smoothstep(0.,.42,v))*pow(max(0.,1.-pow(v,2.9)),.85);
    return (inner ? .43 : mix(1.02,.82,bloom))*w+.006;
  }
  vec3 leaf(float u, float v, float bloom, bool inner) {
    vec3 a = inner ? arc(v,bloom,${list(ROOTS[1])},${list(ARCS[1][0])},${list(ARCS[1][1])}) : arc(v,bloom,${list(ROOTS[0])},${list(ARCS[0][0])},${list(ARCS[0][1])});
    float w = width(v,bloom,inner), turn = w*u/(a.x+.06+.25*bloom);
    // Cupped across, with one edge tucked under its neighbour and a slight ripple along the rim
    float lift = w*(.2*u*u*(.3+.7*bloom)-.11*u*(1.-bloom))+.035*u*u*sin(v*15.+u*1.5)*v*bloom;
    a.xy += vec2(-cos(a.z),sin(a.z))*lift;
    return vec3(a.x*sin(turn),a.x*cos(turn),a.y);
  }
  void main() {
    int kind = int(aPart.x+.5);
    vec3 p = position, n = normal, across = vec3(1.,0.,0.);
    vec4 sheet = vec4(aPart.w,position.z,length(position.xy),0.);
    float c = cos(aPart.y), s = sin(aPart.y), side = 1.;
    if (kind == ${PETAL} || kind == ${INNER}) {
      bool inner = kind == ${INNER};
      float u = position.x, v = position.y;
      side = position.z;
      // They never hold quite still.
      float bloom = clamp(uBloom+.022*sin(uTime*.7+aPart.z*19.)*smoothstep(0.,.3,uBloom)*(1.4-uBloom),0.,1.);
      p = leaf(u,v,bloom,inner);
      across = (leaf(u+.02,v,bloom,inner)-p)/.02;
      float next = max(v,.01);
      vec3 along = leaf(u,next,bloom,inner)-leaf(u,next-.01,bloom,inner);
      n = normalize(cross(across,along))*side;
      across = normalize(across);
      // Two skins meet in a sharp rim. The bevel gives it a bright line.
      p += n*(.004+.034*(1.-u*u*u*u)*(1.-.6*v));
      n = normalize(n+across*sign(u)*.75*smoothstep(.8,1.,abs(u)));
      sheet = vec4(width(v,bloom,inner)*u,v*${num(ARCS[0][0][0])}*(inner ? .63 : 1.),u,v);
    } else if (kind == ${STAMEN}) {
      float sway = .012*sin(uTime*1.1+aPart.z*40.)*position.z;
      vec3 a = arc(position.z,uBloom,${list(ROOTS[2])},${list(ARCS[2][0])}*vec3(1.-.12*aPart.z,1.,1.),${list(ARCS[2][1])}*vec3(1.-.22*aPart.z,1.,1.));
      vec3 out3 = vec3(0.,cos(a.z),-sin(a.z)), ahead = vec3(0.,sin(a.z),cos(a.z));
      n = vec3(position.x,0.,0.)+out3*position.y;
      p = vec3(sway,a.xy)+n*aPart.w;
      n = normalize(n+ahead*normal.x);
      sheet = vec4(position.z*2.8,aPart.w,0.,position.z);
    } else if (kind >= ${HOOP}) {
      p = uHoops[kind-${HOOP}]*p;
      n = uHoops[kind-${HOOP}]*n;
      across = uHoops[kind-${HOOP}][2];
    }
    if (kind > ${HUB} && kind < ${CORE}) {
      // From the plane x = 0 to the azimuth of this one
      p.xy = vec2(p.x*c-p.y*s,p.x*s+p.y*c);
      n.xy = vec2(n.x*c-n.y*s,n.x*s+n.y*c);
      across.xy = vec2(across.x*c-across.y*s,across.x*s+across.y*c);
    }
    vAt = p;
    vNormal = n;
    vAcross = across;
    vEye = viewer();
    vAhead = -vec3(modelViewMatrix[0].z,modelViewMatrix[1].z,modelViewMatrix[2].z)/length(modelViewMatrix[0].xyz);
    vSheet = sheet;
    vPart = vec4(aPart.x,aPart.z,side,aPart.y);
    gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`

const fragment = noiseGlsl + `
  uniform vec3 uSun, uHue;
  uniform vec2 uRim;
  uniform vec4 uFront, uForce;
  uniform float uTime, uBloom, uPower, uLamp;
  varying vec3 vAt, vNormal, vAcross, vEye, vAhead;
  varying vec4 vSheet, vPart;

  /** Lines at every whole x, fading to their average before they are too fine for the pixels. */
  float etch(float x, float wide, float px) {
    float d = abs(fract(x-.5)-.5);
    return mix(1.-smoothstep(wide-px*.7,wide+px*.7,d),min(1.,2.*wide),smoothstep(.25,.6,px));
  }
  /** One line at zero */
  float rule(float x, float wide, float px) { return 1.-smoothstep(wide-px*.7,wide+px*.7,abs(x)); }

  /** Fronts of light sweep the whole relay before they leave it. */
  float passing(float r) {
    vec4 d = (r-uFront)/.38;
    return dot(uForce,exp(-d*d));
  }

  /** What polished metal has to mirror here: a sheet of ice from edge to edge, Saturn, and the dark above and below. */
  vec3 around(vec3 d, float rough, float day, vec3 S) {
    float grain = rough < .45 ? noise(d*vec3(6.,19.,6.)) : 0.;
    float ice = 1.-smoothstep(.03,.24+rough*.7,abs(d.y+.05*grain));
    vec3 c = vec3(.016,.022,.04)+vec3(.60,.76,.98)*ice*(.62+.38*dot(d,S))*(1.+.7*grain)*(.08+.92*day);
    float disc = smoothstep(.885-.3*rough,.9+.1*rough,-d.z);
    return mix(c,vec3(.72,.54,.33)*(.82+.18*sin(d.y*38.))*(.12+.7*day),disc);
  }

  void main() {
    int kind = int(vPart.x+.5);
    vec4 px = fwidth(vSheet)+1e-6;
    float close = max(length(dFdx(vAt)),length(dFdy(vAt)));
    vec3 V = normalize(vEye-vAt), N = normalize(vNormal);
    float reach = length(vAt), day = min(1.,length(uSun)), wave = passing(reach);
    vec3 S = day > .001 ? uSun/length(uSun) : vec3(0.,1.,0.);

    if (kind == ${CORE}) {
      // Look through the glass at three shells of slow, bright threads round a small, hot heart.
      vec3 T = refract(-V,N,.7);
      float facing = max(0.,dot(N,V)), turn = uTime*.11;
      vec3 hot = mix(uHue,vec3(1.,.9,.8),.28), light = uHue*(.05+.3*facing*facing);
      for (int i = 0; i < 3; i++) {
        float deep = float(i);
        vec3 q = vAt+T*(.04+.24*deep);
        float a = turn*(1.-.8*deep)+deep*2.1, c = cos(a), s = sin(a);
        q.xy = mat2(c,s,-s,c)*q.xy;
        float n = abs(noise(q*(3.1+1.3*deep)+vec3(0.,0.,uTime*.13+deep*5.))), wide = .014+.012*deep+close*2.5;
        float thread = 1.-smoothstep(wide*.4,wide*1.6,n);
        light += (mix(uHue,hot,.9-.4*deep)*thread*(2.1-.45*deep)+uHue*.34*exp(-n*13.))*smoothstep(-.1,.35,facing);
      }
      // A sevenfold iris floats round the heart.
      float middle = -dot(vAt,T);
      vec3 q = vAt+T*middle;
      float miss = length(q), iris = cos(7.*atan(q.y,q.x+1e-5)+miss*17.-uTime*.6);
      light *= .55+.45*smoothstep(.16,.3,miss);
      light += hot*(4.5*exp(-miss*miss*170.)+1.25*smoothstep(-.1,.75,iris)*smoothstep(.13,.19,miss)*(1.-smoothstep(.24,.42,miss)));
      light *= uPower*(.75+1.5*wave);
      float fresnel = .04+.96*pow(1.-facing,5.);
      light += around(reflect(-V,N),.05,day,S)*fresnel*.8+uHue*uPower*.8*pow(1.-facing,4.);
      gl_FragColor = vec4(light,1.);
      return;
    }

    // What the surface mirrors, what it scatters, how rough it is and how brightly it shines by itself
    vec3 metal = vec3(.52,.55,.60), body = vec3(.012);
    float rough = .3, glow = 0., open = 1., inside = 0.;
    float mottle = noise(vAt*2.3+vPart.y*7.);

    if (kind == ${PETAL} || kind == ${INNER}) {
      bool inner = kind == ${INNER};
      float s = vSheet.x, t = vSheet.y, u = vSheet.z, v = vSheet.w, edge = abs(u);
      vec3 A = normalize(vAcross-N*dot(vAcross,N)), L = cross(N,A);
      if (dot(L,vec3(0.,0.,1.)) < 0.) L = -L;
      float scale = inner ? 1.7 : 1.;
      // Veins leave the midrib and sweep towards the tip. Their cells hold dark enamel.
      float rank = (t-.95*abs(s)-.35*s*s)*3.9*scale, rankPx = (px.y+px.x)*3.9*scale;
      float field = smoothstep(.02,.05,v)*(1.-smoothstep(.88,.93,edge));
      float vein = etch(rank,.045,rankPx)*field, bank = etch(rank,.13,rankPx)*field;
      float rib = rule(s,.011/scale,px.x)*(1.-smoothstep(.9,.96,v)), keel = rule(s,.034/scale,px.x);
      float rail = rule(edge-.9,.012,px.z), rim = smoothstep(.9-px.z,.94+px.z,edge);
      if (vPart.z > 0.) {
        inside = 1.;
        // The veins branch once more, close up.
        float cell = floor(rank+.0001), hatch = rank*4.+s*(mod(cell,2.)*2.-1.)*22.;
        float fine = etch(hatch,.06,(rankPx+px.x*22.)*(rankPx > .3 ? 9. : 1.))*field*(1.-bank);
        float gilt = max(max(bank,keel),max(rail,rim));
        float shade = random1(vec3(cell+.5,sign(s)*3.+.5,vPart.y*7.+2.5));
        vec3 film = .5+.5*cos(6.2831853*(vec3(1.,1.22,1.5)*(.5+.42*max(0.,dot(N,V))+.16*shade+.18*mottle+.25*v)+vec3(.05,.3,.5)));
        vec3 enamel = mix(vec3(.05,.10,.17),film*vec3(.36,.42,.62),.62);
        vec3 gold = inner ? vec3(1.,.66,.46) : vec3(.93,.72,.43);
        metal = mix(enamel,gold*(.82+.2*mottle),gilt);
        body = mix(vec3(.010,.017,.032),vec3(.05,.03,.016),gilt);
        rough = mix(.13+.07*shade,.27,gilt);
        // Gilded wire stands above the enamel, and rounds off at its sides.
        float wall = clamp((bank-vein)*2.,0.,1.)*(1.-smoothstep(.1,.35,rankPx));
        N = normalize(N+L*wall*.42*sign(fract(rank-.5)-.5)+A*(keel-rib)*.5*sign(s)+A*.05*cos(s*46.)*(1.-gilt)*(1.-smoothstep(.02,.08,px.x)));
        // The light climbs along the veins, cell by cell.
        float spark = .5+.5*sin(uTime*1.6-t*2.4+shade*4.);
        glow = vein*(.34+.4*spark*shade)+rib*.8+fine*(.05+.16*spark*spark)+rail*.12;
        glow *= mix(1.,.5,rim)*uPower;
        glow += (vein*1.7+rib*2.2+fine*.6+rail*.9+.05)*wave;
        open = mix(.3+.5*uBloom,1.,smoothstep(.1,.75,v));
      } else {
        // The back is fluted and brushed, in long plates.
        float pitch = (inner ? 15. : 10.)/(.45+.55*(1.-v)), flute = s*pitch;
        float brush = noise(vec3(s*90.,t*2.1,vPart.y*9.))*(1.-smoothstep(.004,.02,close));
        float seam = max(etch(t*1.15+.2*abs(s),.012,px.y*1.15+px.x*.2),rail);
        metal = mix(inner ? vec3(.78,.50,.36) : vec3(.40,.47,.58),vec3(.83,.66,.43),max(rim,keel));
        metal *= (1.+.16*mottle+.22*brush)*(1.-.75*seam);
        body = vec3(.012,.014,.018);
        rough = .30+.10*mottle+.08*brush;
        N = normalize(N+A*(.34*sin(flute*6.2831853)*(1.-rim)*(1.-smoothstep(.12,.38,px.x*pitch))+.04*brush));
        // A little light leaks out between folded petals.
        float shut = 1.-smoothstep(.0,.5,uBloom), breath = .55+.45*sin(uTime*.8-t*.9);
        glow = (rim*.7+rib*2.2)*shut*breath*uPower*1.6+rib*(.18*uPower+1.2*wave)+seam*.35*wave;
      }
    } else if (kind == ${STAMEN}) {
      float bead = smoothstep(.022,.04,vSheet.y);
      metal = mix(vec3(.93,.72,.43),vec3(.12),bead);
      rough = .2;
      float call = .5+.5*sin(uTime*2.3+vPart.y*31.);
      glow = bead*uPower*(.8+.9*call*call)*(.35+.65*max(0.,dot(N,V)))+(bead*2.6+.8)*wave+pow(.5+.5*sin(vSheet.x*7.-uTime*2.1),6.)*.7*uPower;
      inside = 1.;
    } else if (kind == ${HUB}) {
      float a = vSheet.x/6.2831853, z = vSheet.y, r = vSheet.z, apx = px.x/6.2831853;
      float ticks = etch(a*49.,.14,apx*49.), sevens = etch(a*7.+z*1.8,.03/max(.25,r),apx*7.+px.y*1.8);
      float collar = step(-1.42,z)*step(z,-1.2), cup = step(-1.14,z)*step(z,-.72), spine = step(z,-1.72);
      float grooves = etch(z*17.,.09,px.y*17.);
      metal = mix(vec3(.34,.38,.45),vec3(.90,.68,.40),max(collar*(1.-ticks),step(-2.32,z)*step(z,-2.05)+step(z,-3.05)));
      metal *= (1.+.2*mottle)*(1.-.7*ticks*max(collar,cup*step(-.9,z)))*(1.-.5*grooves*spine);
      rough = .27+.08*mottle;
      N = normalize(N+vec3(0.,0.,.3)*sin(z*106.8)*spine*(1.-smoothstep(.1,.4,px.y*17.)));
      glow = (sevens*(cup*.8+step(z,-1.42)*step(-1.72,z)*.5+spine*.35)+ticks*collar*.3)*(uPower*.7+2.*wave);
    } else {
      // Hoops: a line of script between two rails, set with jewels, and a light that runs along it
      float turns = vSheet.x/6.2831853, apx = px.x/6.2831853, z = vSheet.y, radius = vSheet.z;
      float nodes = vPart.x > 5.5 && vPart.x < 6.5 ? 4. : 7., beside = (fract(turns*nodes+.5)-.5)*6.2831853*radius/nodes, metre = apx*6.2831853*radius;
      float face = abs(vPart.w), swell = 1.-smoothstep(.12,.27,abs(beside));
      float chase = pow(.5+.5*cos(vSheet.x*(1.+vPart.y*3.)-uTime*(1.3+vPart.y*2.)),14.);
      float cell = turns*nodes*36., glyph = random1(vec3(floor(cell)+.5,vPart.y*9.+.5,3.5)), tall = .008+.026*fract(glyph*7.3);
      float bar = etch(cell+.5,.13+.12*step(.7,glyph),apx*nodes*36.)*step(.18,glyph)*(1.-swell);
      float script = face*bar*(1.-smoothstep(tall-px.y,tall+px.y,abs(z+.012*(glyph-.5))));
      float rails = mix(rule(radius-(${num(HOOPS[0])}-${num(HOOPS[0] - HOOPS[1])}*(vPart.x-${num(HOOP)})),.005,px.z),rule(abs(z)-.044,.0035,px.y),face);
      float oval = length(vec2(beside/.15,z/.066)), opx = max(metre/.15,px.y/.066);
      float jewel = face*(1.-smoothstep(.72-opx,.72+opx,oval)), bezel = face*(1.-smoothstep(.95-opx,.95+opx,oval))-jewel;
      metal = mix(vec3(.30,.35,.43),vec3(.92,.68,.38),max(bezel,max(rails,.8*swell)))*(1.+.15*mottle)*(1.-.7*script);
      metal = mix(metal,vec3(.05),jewel);
      rough = mix(.24+.08*mottle,.1,jewel);
      // The jewels are domed.
      N = normalize(N+face*jewel*(vAcross*z*9.));
      glow = script*(.35*uPower+1.7*chase*uPower+1.9*wave)+rails*(1.-face)*(.35*uPower+1.2*wave)+rails*face*chase*.4*uPower;
      glow += jewel*max(0.,1.-.75*oval*oval)*(1.1*uPower+2.6*wave);
    }

    if (dot(N,V) < .02) N = normalize(N+V*(.02-dot(N,V)));
    float facing = max(.02,dot(N,V));
    vec3 R = reflect(-V,N), F = metal+(1.-metal)*(1.-rough)*pow(1.-facing,5.);

    // The core stands in the way of the Sun, and so does the far side of a cupped flower.
    float along = dot(vAt,S), lit = along < 0. ? smoothstep(.72,.98,length(vAt-S*along)) : 1.;
    if (inside > 0.) {
      float up = (uRim.y-vAt.z)/max(S.z,.08);
      if (up > 0.) lit *= 1.-smoothstep(uRim.x*.82,uRim.x*1.2+.1,length(vAt.xy+S.xy*up));
    }
    float gloss = 2./max(.0004,rough*rough*rough*rough)-2.;
    float shine = pow(max(0.,dot(N,normalize(S+V))),gloss)*(gloss+2.)*.11;
    vec3 c = around(R,rough,day,S)*F*open;
    c += vec3(.030,.043,.066)*(.2+.8*day)*body*20.*open;
    c += vec3(1.,.95,.87)*1.5*day*lit*max(0.,dot(N,S))*(body*4.+metal*.10+F*min(shine,9.));

    // The core lights everything turned towards it.
    vec3 I = -vAt/reach;
    float near = uPower*(1.+1.2*passing(.7))*1.5/(.35+reach*reach);
    c += uHue*near*(max(0.,dot(N,I))*(body*3.+metal*.22)+F*pow(max(0.,dot(R,I)),mix(48.,9.,rough*2.))*1.6);

    // Suit lamp, or a trace of light from wherever one looks
    float range = distance(vEye,vAt), beam = smoothstep(.83,.984,dot(-V,vAhead));
    c += (metal*.16+body*3.+F*pow(facing,24.))*facing*(.09+uLamp*(1.8*beam+.12)/(1.+.036*range*range));

    gl_FragColor = vec4(c+mix(uHue,vec3(1.),.07)*glow,1.);
  }`

/** Four rings for the fronts of light and one disc for the halo, all in one strip each. */
function auras() {
  const position: number[] = [], ring: number[] = [], index: number[] = []
  for (let k = 0; k < 5; k++) {
    const steps = k < 4 ? QUEST ? 56 : 96 : 35
    for (let i = 0; i <= steps; i++) {
      const a = i / steps * 2 * Math.PI, n = position.length / 3
      for (const edge of [0, 1]) {
        position.push(Math.cos(a), Math.sin(a), edge)
        ring.push(k)
      }
      if (i < steps) index.push(n, n + 1, n + 3, n, n + 3, n + 2)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('aRing', new BufferAttribute(new Float32Array(ring), 1))
  g.setIndex(index)
  g.boundingSphere = new Sphere(new Vector3(), 44)
  return g
}

/** Each front is a sphere of light. All one sees of it is its outline, which this draws around the line of sight. */
const outline = EYE + `
  attribute float aRing;
  uniform vec4 uFront, uForce;
  uniform float uPower;
  varying vec3 vAura;
  varying vec2 vRound;
  void main() {
    int i = int(aRing+.5);
    vec3 eye = viewer();
    float d = length(eye), out1, strength;
    vec3 to = eye/d, right = normalize(cross(vec3(0.,1.,.001),to)), up = cross(to,right), middle = vec3(0.);
    if (i < 4) {
      float r = uFront[i], thick = .09+.02*r+.0046*d;
      float limb = r/sqrt(max(.04,1.-r*r/(d*d)));
      out1 = max(0.,limb+thick*mix(-3.2,1.2,position.z));
      vAura = vec3(mix(-3.2,1.2,position.z),0.,0.);
      // Never sweep a veil across the face of a visitor.
      strength = uForce[i]*smoothstep(1.25,2.3,d/max(r,.1))*smoothstep(3.4,5.,r);
    } else {
      // From afar the halo stands in front of the petals, and the relay reads as one light.
      float far = smoothstep(18.,110.,d);
      middle = to*4.2*far;
      out1 = position.z*(4.6+.023*d);
      vAura = vec3(position.z,1.,0.);
      strength = (.16+.84*far)*min(1.3,uPower*.62+.75*dot(uForce,exp(-uFront*uFront*.12)));
    }
    vAura.z = strength;
    vRound = position.xy;
    gl_Position = strength < .004 ? vec4(2.,2.,2.,1.) : projectionMatrix*modelViewMatrix*vec4(middle+(right*position.x+up*position.y)*out1,1.);
  }`

const aura = `
  uniform vec3 uHue;
  uniform float uTime;
  varying vec3 vAura;
  varying vec2 vRound;
  void main() {
    float x = vAura.x, a = atan(vRound.y,vRound.x), light, veil;
    if (vAura.y < .5) {
      // A crisp crest with a soft wake, gathered into seven arcs
      float crest = exp(-7.*x*x), wake = x < 0. ? exp(1.5*x)*smoothstep(-3.2,-1.6,x) : 0.;
      float arcs = .72+.28*cos(7.*a+uTime*.35);
      veil = (crest*.95+wake*.24*arcs)*arcs;
      light = 1.1+1.5*crest;
    } else {
      float fall = max(0.,1.-x), rays = pow(.5+.5*cos(7.*a-uTime*.12),6.)*(1.-x)*smoothstep(.02,.25,x);
      veil = .85*fall*fall*fall*fall+.32*fall*fall*rays;
      light = 1.2+2.2*fall*fall*fall;
    }
    // It covers what is behind it, so that it also reads against sunlit ice.
    gl_FragColor = vec4(mix(uHue,vec3(1.),.05)*light,min(.94,veil*vAura.z));
  }`

/** An unknown relay that listens among the ice. The middle of its hoops is the origin, and it faces +Z. All lengths are metres. */
export class EchoRelay {
  readonly root = new Group()
  /** Towards the Sun in the frame of `root`. Its length is the daylight, from 0 in Saturn’s shadow to 1. */
  readonly sun = new Vector3(-.73, .24, .64).normalize()
  /** Is the visitor’s suit lamp on? */
  lamp = false

  private readonly uniforms = {
    uTime: { value: 0 }, uSun: { value: this.sun }, uLamp: { value: 0 }, uHue: { value: MOODS.call.hue.clone() }, uPower: { value: 0 }, uBloom: { value: 0 },
    uRim: { value: new Vector2() }, uFront: { value: new Vector4() }, uForce: { value: new Vector4() },
    uHoops: { value: HOOPS.map(() => new Matrix3()) },
  }
  /** What it is saying now, since when, and how loudly. It falls quiet before it says something else. */
  private mood?: Mood
  private since = 0
  private voice = 1
  private last = 0
  private spread = 0
  private phase = 0

  constructor() {
    const { uniforms } = this
    const body = new Mesh(sculpture(), paint({ uniforms, vertexShader: vertex, fragmentShader: fragment }))
    const light = new Mesh(auras(), paint({ uniforms, vertexShader: outline, fragmentShader: aura, transparent: true, depthWrite: false }))
    light.renderOrder = 5 // after the distant ice
    this.root.add(body, light)
  }

  /** `time` is in seconds and may stand still. The first call shows a saved outcome as it is, without a transition. */
  update(time: number, inspected: boolean, choice: 'answer' | 'silent' | undefined) {
    const u = this.uniforms, next = choice ?? (inspected ? 'listen' : 'call'), to = MOODS[next]
    const dt = MathUtils.clamp(time - this.last, 0, .1), fresh = !this.mood
    if (fresh || time < this.last) this.since = time
    this.last = time
    this.mood ??= next
    if (this.mood !== next) {
      this.voice -= dt / .45
      if (this.voice <= 0) {
        this.mood = next
        this.since = time
      }
    } else this.voice += dt / .3
    this.voice = MathUtils.clamp(this.voice, 0, 1)

    const ease = fresh ? 1 : 1 - Math.exp(-1.7 * dt)
    u.uHue.value.lerp(to.hue, ease)
    u.uPower.value = MathUtils.lerp(u.uPower.value, to.power, ease)
    u.uBloom.value = MathUtils.lerp(u.uBloom.value, to.bloom, ease)
    this.spread = MathUtils.lerp(this.spread, to.spread, ease)
    this.phase += dt * to.turn
    u.uTime.value = time
    u.uLamp.value = +this.lamp

    // The mouth of the flower, for the shadow it throws into itself
    const [shut, open] = ARCS[0], [root] = ROOTS, at = (i: 0 | 1 | 2) => MathUtils.lerp(shut[i], open[i], u.uBloom.value)
    const bend = at(2) * .36, chord = at(0) * .72 * (Math.abs(bend) < .01 ? 1 : Math.sin(bend) / bend)
    u.uRim.value.set(root[0] + chord * Math.sin(at(1) + bend), root[1] + chord * Math.cos(at(1) + bend))

    for (let i = 0; i < 3; i++) {
      const side = i * 2.1 + this.phase * (i === 1 ? -1.3 : 1)
      axis.set(Math.cos(side), Math.sin(side), 0)
      turn.makeRotationAxis(axis, this.spread * (1.38 - i * .17)).multiply(spin.makeRotationZ(this.phase * (2 - i * 1.6)))
      u.uHoops.value[i]!.setFromMatrix4(turn)
    }

    const { period, count, gap, travel, from, to: end, force } = MOODS[this.mood], age = time - this.since
    for (let i = 0; i < 4; i++) {
      const own = age - i * gap, x = own % period / travel
      const heard = i < count && own >= 0 && x < 1
      const inward = end < from
      u.uFront.value.setComponent(i, heard ? MathUtils.lerp(from, end, inward ? x ** 1.3 : 1 - (1 - x) ** 1.35) : 0)
      u.uForce.value.setComponent(i, heard ? force * this.voice * (inward ? Math.min(1, x * 3) : (1 - x) ** .65) : 0)
    }
  }

  dispose() {
    disposeModel(this.root.removeFromParent())
  }
}

const axis = new Vector3(), turn = new Matrix4(), spin = new Matrix4()
