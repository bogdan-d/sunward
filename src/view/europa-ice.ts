import { BackSide, BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Matrix3, Matrix4, Mesh, RingGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import type { Europa } from '../sim/europa.ts'
import { noiseGlsl } from './noise.ts'
import { disposeModel, paint } from './paint.ts'

const tau = 2 * Math.PI
function generator(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// Convert each eye ray back to metres and to the local axes of the plain.
const vertex = `
  bool isPerspectiveMatrix(mat4 m) { return m[2][3] == -1.; }
  #include <logdepthbuf_pars_vertex>
  varying vec3 at, ray, sight;
`
const project = `
  vec4 view = modelViewMatrix * vec4(at, 1.);
  float scale = length(modelViewMatrix[0].xyz);
  ray = view.xyz / scale;
  sight = -ray * mat3(modelViewMatrix) / scale;
  gl_Position = projectionMatrix * view;
  #include <logdepthbuf_vertex>
`
const fragment = `
  #include <logdepthbuf_pars_fragment>
  varying vec3 at, ray, sight;
  const vec3 sun = vec3(.469, .123, -.8746);
  const vec3 jove = vec3(-.311, .238, -.9202);
  uniform bool lamp;
  uniform vec3 leftLight, rightLight;
  float beam() {
    float d2 = max(.001, dot(ray, ray));
    return lamp ? (.09 + 2.8 * smoothstep(.86, .988, -ray.z * inversesqrt(d2))) / (1. + .05*d2) : 0.;
  }
`

function sky() {
  return new Mesh(new BoxGeometry(260, 260, 260), paint({
    side: BackSide,
    vertexShader: vertex + `void main() { at = position; ${project} }`,
    fragmentShader: fragment + noiseGlsl + `
      vec3 planet(vec2 p) {
        float z = sqrt(max(0., 1. - dot(p,p)));
        vec3 n = vec3(p,z);
        vec2 storm = (p - vec2(.38,-.31))*vec2(5.8,10.);
        float r = length(storm);
        float eddy = fbm(n*vec3(9.,23.,9.), 3);
        float lat = p.y + .064*z + .036*eddy + .08*storm.x*exp(-r*r);
        float belt = .5 + .32*cos(23.*lat) + .11*cos(55.*lat) + .07*sin(147.*lat + 3.*eddy);
        vec3 cloud = mix(vec3(.39,.14,.065), vec3(1.,.84,.63), belt) + eddy*.17;
        cloud = mix(cloud,vec3(.85,.25,.10) + .12*sin(r*19.+eddy*8.),1.-smoothstep(.72,1.1,r+eddy*.3));
        float day = smoothstep(-.22,.92,dot(n,vec3(.93,.12,.34)));
        return cloud*(.035 + .87*day)*(1.-.55*p.y*p.y) + vec3(.16,.23,.33)*pow(1.-z,3.);
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec3 d = normalize(at);
        vec3 east = normalize(cross(jove,vec3(0.,1.,0.)));
        vec2 p = vec2(dot(d,east),dot(d,cross(east,jove))) / .18;
        p = mat2(.993,.118,-.118,.993)*p;
        float edge = length(p);
        float aa = max(.001,fwidth(edge));
        vec3 cell = d*88.;
        vec3 star = random3(ivec3(floor(cell)));
        float point = length(fract(cell)-.5-.31*star);
        float size = max(.07, length(fwidth(cell))*.58);
        vec3 light = vec3(.0009,.002,.006) + vec3(.006,.016,.034)*exp(-12.*abs(d.y));
        light += vec3(.62,.77,1.) * (1.-smoothstep(.0,size,point)) * (.11+star.x*star.x);
        float radius = length(d-sun);
        light += vec3(1.,.73,.41)*(.00015/(.00007+radius*radius) + 5.*(1.-smoothstep(.004,.006,radius)));
        if (dot(d,jove)>0. && edge<1.+aa)
          light = mix(planet(p), light, smoothstep(1.-aa,1.+aa,edge));
        gl_FragColor = vec4(light,1.);
      }`,
  }))
}

// Pack fractured edges, their cores and long cast shadows into a single mipmapped field.
function faults() {
  const page = document.createElement('canvas'), random = generator(129)
  page.width = page.height = 1024
  const ink = page.getContext('2d')!
  ink.fillStyle = 'black'
  ink.fillRect(0, 0, 1024, 1024)
  ink.setTransform(16, 0, 0, 16, 512, 512)
  ink.lineJoin = ink.lineCap = 'round'
  ink.globalCompositeOperation = 'lighten'
  const paths = new Map<number, Path2D>()
  function split(x: number, z: number, angle: number, count: number, width: number) {
    const line = new Path2D()
    line.moveTo(x, z)
    for (let i = 0; i < count; i++) {
      const a = angle + (random() - .5) * 1.36, length = .23 + random() * .96
      x += length * Math.cos(a)
      z += length * Math.sin(a)
      line.lineTo(x, z)
      if (width > .05 && random() < .095) split(x, z, angle + (random() < .5 ? 1 : -1), 5 + random() * 14, width * .32)
    }
    if (!paths.has(width)) paths.set(width, new Path2D())
    paths.get(width)!.addPath(line)
  }
  for (let i = -4; i <= 4; i++) {
    split(-32, i * 7 - 14, .47, 110, i % 2 ? .09 : .21)
    split(i * 8 + 9, -32, 1.84, 105, .055)
  }
  for (const [width, line] of paths) {
    for (const [k, color] of [[6, '#210000'], [2, '#850000'], [1, '#ff0000'], [.36, '#00ff00']] as const) {
      ink.lineWidth = k * width
      ink.strokeStyle = color
      ink.stroke(line)
    }
  }
  ink.strokeStyle = '#0000ff'
  function shadow(x: number, z: number, height: number, width: number) {
    ink.lineWidth = width
    ink.beginPath()
    ink.moveTo(x, z)
    ink.lineTo(x - height * 3.81, z + height * 7.11)
    ink.stroke()
  }
  for (const s of [-1, 1]) {
    shadow(6 * s, 4, 1.98, .36)
    shadow(1.55 * s, 0, 3.7, .56)
  }
  shadow(0, 0, .35, 3.4)
  shadow(0, 0, 3.9, .92)
  const map = new CanvasTexture(page)
  map.flipY = false
  return map
}

const ice = fragment + noiseGlsl + `
  uniform sampler2D field;
  uniform float time, stress;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = at.xz;
    vec3 V = normalize(sight);
    float frost = noise(vec3(p*.56,2.1));
    float grain = noise(vec3(p*vec2(6.,18.),3.2)) * (1.-smoothstep(.02,.14,length(fwidth(p))));
    vec2 drift = vec2(.032*frost, .048*sin(time*.8+p.x*.6+frost) * (.5+stress));
    vec3 marks = texture2D(field, clamp((p+drift)/64.+.5,.001,.999)).rgb;
    marks *= 1.-smoothstep(27.,32.,length(p));
    float shade = 1.-.85*marks.b;
    vec3 N = normalize(vec3(.044*frost,1.,.036*grain+.022*frost));
    vec3 R = reflect(-V,N);
    float glint = dot(R-sun,R-sun);
    float rim = dot(R-jove,R-jove);
    float d = length(p);
    vec3 c = mix(vec3(.035,.087,.16), vec3(.29,.49,.59), .39 + .54*frost + .3*grain);
    c *= (.6+.4*shade) * (.46+.54*smoothstep(1.,2.8,d));
    c += shade*vec3(1.,.69,.37)*(.008/(.003+glint));
    c += vec3(.22,.15,.117)*(1.-smoothstep(.008,.066,rim))*(.8+grain);
    c += vec3(.48,.72,1.)*beam()*(.19+.45*V.y);
    vec2 delta = vec2(abs(p.x)-6.,p.y-4.);
    c += (p.x<0.?leftLight:rightLight) * (.085/(.62+dot(delta,delta)));
    c += vec3(.018,.21,.33)/(1.+square(d-1.6)*2.);
    float flex = .5+.5*sin(p.x*1.6 + p.y*.9 + 2.*frost - time*2.1);
    c *= 1.-.82*marks.r;
    c += vec3(.06,.68,1.)*(marks.g + .13*marks.r)*(.23+.6*flex+stress*1.25);
    gl_FragColor = vec4(c,1.);
  }`

const navy = 0x243446, alloy = 0x8497a4, enamel = 0xe7e6d9, orange = 0xf47928
const blue = 0x46dfff, warm = 0xffd697, green = 0x48ffb2
const cube = new BoxGeometry(), drum = new CylinderGeometry(1, 1, 1, 12), slab = new IcosahedronGeometry(1)
const dome = new SphereGeometry(1, 16, 10), hoop = new TorusGeometry(1, .085, 6, 32).rotateX(tau / 4)

// One draw for all rigid scenery, one for the interchangeable load on the hoist.
function batch(moving = false) {
  const positions: number[] = [], tints: number[] = [], indices: number[] = [], normals: number[] = []
  const normalPose = new Matrix3(), pose = new Matrix4(), frame = new Matrix4(), p = new Vector3(), color = new Color()
  function place(x: number, z: number, yaw = 0) {
    frame.makeRotationY(yaw).setPosition(x, 0, z)
  }
  function add(shape: BufferGeometry, tint: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, finish = 0) {
    pose.makeRotationZ(roll).scale(p.set(w, h, d)).setPosition(x, y, z).premultiply(frame)
    normalPose.getNormalMatrix(pose)
    color.setHex(tint)
    const points = shape.getAttribute('position'), faces = shape.getAttribute('normal'), start = positions.length / 3
    for (let i = 0; i < points.count; i++) {
      p.fromBufferAttribute(points, i).applyMatrix4(pose)
      positions.push(p.x, p.y, p.z)
      p.fromBufferAttribute(faces, i).applyNormalMatrix(normalPose)
      normals.push(p.x, p.y, p.z)
      tints.push(color.r, color.g, color.b, moving ? 4 : finish)
    }
    const index = shape.index
    for (let i = 0; i < (index?.count ?? points.count); i++) indices.push(start + (index ? index.getX(i) : i))
  }
  function geometry() {
    const g = new BufferGeometry()
    g.setIndex(indices)
    g.setAttribute('position', new Float32BufferAttribute(positions, 3))
    g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    g.setAttribute('tint', new Float32BufferAttribute(tints, 4))
    return g
  }
  return { add, place, geometry }
}

function station() {
  const { add, place, geometry } = batch(), random = generator(569)
  for (let i = 0; i < 235; i++) {
    const a = i * 2.4, r = 43 + random() * 43
    place(Math.sin(a) * r, Math.cos(a) * r, a)
    const h = (1.3 + random() ** 2 * 8) * (1. + .46 * Math.sin(a * 7))
    add(slab, i % 3 ? 0x94bbd2 : 0x5886a4, 0, -.7, 0, 3 + random() * 9, h, 2 + random() * 4, random() - .5)
    add(slab, 0xc3e8f4, 0, -.18, -4, 4, h * .35, 2.5, .25)
  }

  // Connected pressure huts and a relay mast on the far side of the survey area.
  place(13, -27, -.32)
  add(cube, navy, 0, 1, 0, 11, 1.6, 1.7)
  for (const x of [-3, 3]) {
    add(drum, enamel, x, 1.33, 0, 2.5, 2.66, 2.5)
    add(dome, alloy, x, 2.6, 0, 2.52, 1.14, 2.52)
    add(drum, orange, x, 2.4, 0, 2.55, .28, 2.55)
    add(drum, navy, x, 1.6, 0, 2.54, .72, 2.54)
    add(drum, warm, x, 1.6, 0, 2.55, .32, 2.55, 0, 1)
    for (const s of [-1, 1]) add(cube, alloy, x + s * 1.53, 1.45, 1.95, .19, 2.85, .34)
  }
  add(drum, alloy, 3, 5, 0, .09, 6, .09)
  add(drum, warm, 3, 8, 0, .11, .26, .11, 0, 1)
  add(dome, enamel, 3, 6.4, 0, 1.35, .29, 1.35, .92)

  for (const s of [-1, 1]) {
    place(s * 6, 4, -s * .56)
    add(drum, navy, 0, .11, 0, .46, .22, .46)
    add(drum, alloy, 0, .95, 0, .109, 1.77, .109)
    add(cube, enamel, 0, .93, 0, .45, .68, .34)
    add(cube, navy, 0, .98, .18, .38, .43, .04)
    for (let i = 0; i < 3; i++) add(cube, warm, 0, .87 + i * .1, .21, .22 - .045 * i, .039, .02, 0, 2)
    for (const t of [-1, 1]) {
      add(cube, orange, t * .39, .46, 0, .091, 1.05, .11, t * .64)
      add(drum, alloy, t * .69, .063, 0, .138, .126, .138)
    }
    for (const y of [1.46, 1.99]) add(drum, navy, 0, y, 0, .29, .12, .29)
    add(drum, warm, 0, 1.73, 0, .225, .48, .225, 0, 2)
    add(dome, enamel, 0, 2.04, 0, .23, .097, .23)
  }

  // Open through the plain, with illuminated depth marks on the bore liner.
  place(0, 0)
  const liner = new CylinderGeometry(1.11, 1.11, 3, 32, 1, true).scale(-1, 1, 1)
  const normals = liner.getAttribute('normal')
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, -normals.getX(i), 0, -normals.getZ(i))
  add(liner, navy, 0, -1.5, 0, 1, 1, 1)
  add(drum, 0x051328, 0, -2.96, 0, 1.16, .12, 1.16)
  for (const y of [-.4, -1.2, -2]) add(hoop, blue, 0, y, 0, 1.09, .31, 1.09, 0, 1)
  add(new RingGeometry(1.10, 1.64, 32).rotateX(-tau / 4), alloy, 0, .028, 0, 1, 1, 1)
  add(hoop, navy, 0, .10, 0, 1.19, 1.45, 1.19)
  add(hoop, blue, 0, .16, 0, 1.32, .36, 1.32, 0, 1)
  const strut = new BoxGeometry(.22, 2.12, .22).rotateX(-.52)
  for (const s of [-1, 1]) {
    const x = s * 1.64
    add(cube, navy, x, .18, 0, .64, .36, 2.62)
    add(cube, alloy, x, 2, 0, .38, 3.64, .45)
    add(cube, orange, x, 2.53, 0, .55, 1.99, .56)
    for (const t of [-1, 1]) {
      add(strut, enamel, x, 1.17, t * .6, 1, 1, 1, t < 0 ? Math.PI : 0)
      add(cube, navy, x, 2.52, t * .29, .28, 1.73, .06)
      for (let i = 0; i < 8; i++) add(cube, green, x, 1.82 + .2 * i, t * .33, .18, .125, .04, 0, 3)
      add(cube, orange, x, .38, t * 1.08, .68, .24, .45)
      add(cube, warm, x, .39, t * 1.32, .44, .092, .04, 0, 1)
    }
    add(cube, alloy, x * .76, 3.41, 0, .18, 1.26, .32, -s * .86)
    add(drum, blue, x, 3.99, 0, .12, .24, .12, 0, 1)
  }
  add(cube, navy, 0, 3.72, 0, 3.88, .39, .66)
  add(cube, enamel, 0, 3.88, 0, 2.69, .25, .71)
  add(drum, orange, 0, 3.6, 0, .67, .78, .67)
  add(drum, navy, 0, 3.21, 0, .56, .26, .56)
  add(drum, blue, 0, 3.12, 0, .57, .086, .57, 0, 1)
  return geometry()
}

function drill() {
  const { add, place, geometry } = batch(true)
  add(drum, alloy, 0, 1.93, 0, .19, 4.4, .19)
  add(drum, orange, 0, 2.46, 0, .47, .83, .47)
  for (const y of [2.05, 2.85]) add(drum, navy, 0, y, 0, .5, .13, .5)
  for (let i = 0; i < 48; i++) {
    place(0, 0, i * tau / 12)
    if (i < 12) add(cube, i % 3 ? navy : enamel, 0, 2.46, .463, .128, .56, .058)
    add(cube, i % 12 < 3 ? orange : enamel, 0, 1.97 - .049 * i, .34, .31, .092, .4, -.27)
  }
  return geometry()
}

function submersible() {
  const { add, geometry } = batch()
  add(drum, alloy, 0, 2.62, 0, .13, 1.2, .13)
  add(drum, navy, 0, 2.09, 0, .34, .22, .34)
  add(dome, 0xffb321, 0, 1.32, 0, .68, .91, .75)
  add(dome, navy, 0, 1.39, .46, .56, .59, .43)
  add(dome, 0x207798, 0, 1.4, .51, .51, .52, .43)
  add(hoop, alloy, 0, 1.06, 0, .68, .74, .73)
  for (const s of [-1, 1]) {
    add(drum, navy, .74 * s, 1.24, 0, .216, .41, .216)
    add(drum, blue, .74 * s, 1.23, 0, .22, .06, .22, 0, 1)
    add(cube, alloy, .38 * s, .61, 0, .072, .53, .13, s * .22)
    add(cube, navy, .435 * s, .35, 0, .12, .108, 1.13)
    add(dome, warm, .36 * s, .98, .62, .096, .096, .096, 0, 1)
  }
  return geometry()
}

export class EuropaIce {
  readonly root = new Group()
  private readonly sky = sky()
  private readonly uniforms = {
    lamp: { value: false }, time: { value: 0 }, stress: { value: 0 }, progress: { value: 0 },
    leftLight: { value: new Color() }, rightLight: { value: new Color() }, field: { value: faults() },
    spin: { value: 0 },
  }
  private readonly auger = drill()
  private readonly sub = submersible()
  private readonly load: Mesh<BufferGeometry, ReturnType<typeof paint>>
  private lastTime = 0

  constructor() {
    const uniforms = this.uniforms
    const metal = paint({
      uniforms,
      vertexShader: vertex + `
        attribute vec4 tint;
        uniform vec3 leftLight, rightLight;
        uniform float progress, spin;
        varying vec4 coat;
        varying vec3 face;
        void main() {
          at = position;
          coat = tint;
          vec3 n = normal;
          if (tint.w == 4.) {
            mat2 turn = mat2(cos(spin),sin(spin),-sin(spin),cos(spin));
            at.xz = turn*at.xz;
            n.xz = turn*n.xz;
            at.y = min(3.75, at.y - progress*.8);
            coat.w = 0.;
          } else if (tint.w == 3.) coat.rgb *= progress >= (at.y-1.72)/1.6 ? 1.8 : .035;
          else if (tint.w == 2.) coat.rgb = at.x<0.?leftLight:rightLight;
          else if (tint.w == 1.) coat.rgb *= 1.9;
          face = n;
          ${project}
        }`,
      fragmentShader: fragment + `
        varying vec4 coat;
        varying vec3 face;
        void main() {
          #include <logdepthbuf_fragment>
          vec3 N = normalize(face), V = normalize(sight);
          float facing = max(0.,dot(N,V));
          vec3 light = vec3(.24,.38,.59) + vec3(1.,.79,.57)*max(0.,dot(sun,N));
          light += vec3(.76,.91,1.)*beam()*facing;
          vec3 c = coat.rgb*light + .28*pow(max(0.,dot(reflect(-sun,N),V)),36.);
          c += vec3(.04,.12,.19)*pow(max(0.,1.-facing),3.);
          gl_FragColor = vec4(coat.w>.5 ? coat.rgb : c,1.);
        }`,
    })
    this.load = new Mesh(this.auger, metal)
    const plain = new Mesh(new RingGeometry(1.11, 112, 64).rotateX(-tau / 4), paint({
      uniforms,
      vertexShader: vertex + `void main() { at = position; ${project} }`,
      fragmentShader: ice,
    }))
    this.sky.renderOrder = 1
    this.root.add(new Mesh(station(), metal), this.load, plain, this.sky)
  }

  update(dive: Europa, lamp: boolean): void {
    const u = this.uniforms
    this.sky.position.copy(dive.position)
    u.lamp.value = lamp
    u.time.value = dive.time
    u.progress.value = dive.progress
    u.stress.value = dive.stress
    const pulse = 2.5 + .66 * Math.sin(dive.time * 4)
    for (let i = 0; i < 2; i++) {
      const light = i ? u.rightLight.value : u.leftLight.value
      if (dive.scans & (1 << i)) light.setRGB(.055, 2.2, .53)
      else light.setRGB(1., .32, .018).multiplyScalar(pulse)
    }
    if (dive.drilling) u.spin.value = (u.spin.value + Math.max(0, dive.time - this.lastTime) * 5) % tau
    this.lastTime = dive.time
    this.load.geometry = dive.progress >= 1 ? this.sub : this.auger
  }

  dispose(): void {
    this.root.remove(this.load)
    this.auger.dispose()
    this.sub.dispose()
    this.uniforms.field.value.dispose()
    disposeModel(this.root)
    this.root.clear()
  }
}
