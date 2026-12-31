import { BoxGeometry, BufferAttribute, CapsuleGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, PlaneGeometry, RingGeometry, SphereGeometry, Vector3, type BufferGeometry, type IUniform } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Station } from '../sim/scout.ts'
import type { Surface } from '../sim/surface.ts'
import lamps from './glsl/lamps.glsl?raw'
import { paint } from './paint.ts'

/** Finishes in the fourth tint component. */
const MATT = 0, SHEEN = 1, LAMP = 2
const pearl = 0xd8dbd6, navy = 0x1c2f47, saffron = 0xe39a1f, steel = 0x8e979f, gold = 0xd9a13a, cell = 0x17294f, cyan = 0x4cd8ff, amber = 0xffa23c
/** How far the ground mesh spaces its points at 1 km, with 144 around the viewer. */
const SPACING = 2 * Math.PI / 144

/** Pieces in metres from the foot, facing −Z, merged into a single draw. */
function kit() {
  const pieces: BufferGeometry[] = [], tint = new Color()
  const add = (g: BufferGeometry, color: number, finish = MATT) => {
    const n = g.getAttribute('position').count, coat = new Float32Array(4 * n)
    tint.set(color)
    for (let i = 0; i < n; i++) coat.set([tint.r, tint.g, tint.b, finish], 4 * i)
    g.setAttribute('tint', new BufferAttribute(coat, 4))
    g.deleteAttribute('uv')
    pieces.push(g)
  }
  const drum = (color: number, r: number, y: number, h: number, finish = MATT, top = r, sides = 12) =>
    add(new CylinderGeometry(top, r, h, sides).translate(0, y + h / 2, 0), color, finish)
  return { add, drum, shape: () => mergeGeometries(pieces) }
}

/** Three splayed legs, a drum of instruments, a folding ring of solar petals and a lit mast. */
function stationShape() {
  const { add, drum, shape } = kit()
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3 + Math.PI / 3
    add(new CylinderGeometry(0.022, 0.028, 0.86, 7).rotateZ(0.62).translate(0.34, 0.31, 0).rotateY(a), steel, SHEEN)
    add(new CylinderGeometry(0.1, 0.12, 0.05, 10).translate(0.58, 0.005, 0).rotateY(a), navy)
    add(new BoxGeometry(0.42, 0.018, 0.34).rotateZ(0.42).translate(0.42, 0.94, 0).rotateY(a + Math.PI / 3), cell, SHEEN)
    add(new BoxGeometry(0.44, 0.012, 0.36).rotateZ(0.42).translate(0.425, 0.926, 0).rotateY(a + Math.PI / 3), pearl)
  }
  drum(gold, 0.2, 0.5, 0.17, SHEEN)
  drum(pearl, 0.23, 0.67, 0.17)
  drum(saffron, 0.234, 0.72, 0.03)
  drum(navy, 0.23, 0.84, 0.05, MATT, 0.12)
  // The screen and its bezel face the pilot who set it down.
  add(new BoxGeometry(0.21, 0.13, 0.03).rotateX(-0.35).translate(0, 0.79, 0.225), navy)
  add(new BoxGeometry(0.17, 0.09, 0.012).rotateX(-0.35).translate(0, 0.796, 0.241), cyan, LAMP)
  drum(steel, 0.02, 0.87, 0.6, SHEEN, 0.014, 7)
  // Wind vane and gravimeter bob on a crossbar.
  add(new BoxGeometry(0.42, 0.016, 0.016).translate(0, 1.25, 0), steel, SHEEN)
  add(new SphereGeometry(0.045, 10, 7).translate(-0.21, 1.25, 0), gold, SHEEN)
  add(new BoxGeometry(0.012, 0.11, 0.15).translate(0.21, 1.27, 0.03), saffron)
  drum(navy, 0.045, 1.46, 0.03)
  drum(amber, 0.034, 1.49, 0.075, LAMP)
  drum(navy, 0.045, 1.565, 0.02, MATT, 0.02)
  return shape()
}

/** The pilot stays on the ground with the controller while the drone is out. */
function pilotShape() {
  const { add, shape } = kit()
  for (const side of [-1, 1]) {
    add(new CapsuleGeometry(0.1, 0.56, 3, 8).translate(side * 0.13, 0.47, 0), pearl)
    add(new BoxGeometry(0.17, 0.13, 0.32).translate(side * 0.13, 0.065, -0.04), navy)
    add(new CapsuleGeometry(0.075, 0.24, 3, 8).rotateZ(side * 0.16).translate(side * 0.3, 1.2, 0), pearl)
    add(new CapsuleGeometry(0.068, 0.22, 3, 8).rotateX(Math.PI / 2).rotateY(side * 0.42).translate(side * 0.26, 1.04, -0.16), pearl)
    add(new BoxGeometry(0.16, 0.025, 0.012).translate(side * 0.2, 1.36, -0.16), saffron)
  }
  add(new CapsuleGeometry(0.2, 0.34, 4, 12).scale(1.12, 1, 0.85).translate(0, 1.16, 0), pearl)
  add(new BoxGeometry(0.44, 0.62, 0.22).translate(0, 1.22, 0.25), pearl)
  add(new BoxGeometry(0.3, 0.05, 0.02).translate(0, 1.4, 0.365), saffron)
  add(new BoxGeometry(0.28, 0.035, 0.17).translate(0, 1.07, -0.33), navy)
  add(new BoxGeometry(0.12, 0.012, 0.09).translate(0, 1.094, -0.33), cyan, LAMP)
  add(new SphereGeometry(0.19, 16, 11).translate(0, 1.65, 0), pearl)
  add(new SphereGeometry(0.168, 14, 9).scale(1, 0.82, 0.9).translate(0, 1.66, -0.062), gold, SHEEN)
  add(new CylinderGeometry(0.03, 0.03, 0.04, 8).rotateX(Math.PI / 2).translate(0.17, 1.78, -0.05), amber, LAMP)
  return shape()
}

function ringShape() {
  const ticks = [0, 1, 2, 3].map(i => new RingGeometry(0.62, 0.9, 1, 1, i * Math.PI / 2 - 0.035, 0.07))
  return mergeGeometries([new RingGeometry(0.9, 1, 40), new RingGeometry(0, 0.06, 8), ...ticks]).rotateX(-Math.PI / 2)
}

/** The field station, the waiting pilot and the drone's survey ring. Each is one small draw, with another for the shadows. */
export class ScoutView {
  readonly root = new Group()
  private readonly flash = { value: 0 }
  private readonly station: InstancedMesh
  private readonly pilot: InstancedMesh
  private readonly ring: InstancedMesh
  private readonly shadows: InstancedMesh

  /** Takes the ground's own uniforms, so light, haze and lamps always match it. */
  constructor(uniforms: Record<string, IUniform>) {
    const hardware = paint({
      uniforms,
      vertexShader: `
        attribute vec4 tint;
        varying vec3 vPoint, vNormal;
        varying vec4 vCoat;
        void main() {
          vCoat = tint;
          vNormal = mat3(instanceMatrix) * normal;
          vPoint = (instanceMatrix * vec4(position,1.)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint,1.);
        }`,
      fragmentShader: lamps + `
        uniform vec3 uSun, uLight, uHaze, uViewer, uAnchor, uTint;
        uniform float uTime, uFog, uAir;
        varying vec3 vPoint, vNormal;
        varying vec4 vCoat;
        void main() {
          vec3 n = normalize(vNormal), up = normalize(uAnchor), eye = normalize(uViewer-vPoint);
          float day = smoothstep(-.04,.025,dot(up,uSun)), high = dot(n,up);
          vec3 light = vec3(.07,.09,.125)*(.7+.3*high) + .2*uHaze*uAir;
          vec3 key = uLight*day;
          // Sunlit soil fills the undersides.
          light += uTint*key*max(0.,dot(up,uSun))*.16*(.55-.45*high);
          vec3 work = lamps(vPoint,n);
          vec3 c = vCoat.rgb*(light + key*max(0.,dot(n,uSun)) + work);
          if (vCoat.a > .5) {
            vec3 mirror = reflect(-eye,n);
            c += (.3+.7*vCoat.rgb)*(key*1.6*pow(max(0.,dot(mirror,uSun)),22.) + .1*light*smoothstep(-.1,.4,dot(mirror,up)));
          }
          if (vCoat.a > 1.5) c = vCoat.rgb*vCoat.rgb*(1.5 + 1.4*pow(.5+.5*cos(uTime*2.6),6.));
          gl_FragColor = vec4(mix(c,uHaze,1.-exp(-uFog*distance(vPoint,uViewer))),1.);
        }`,
    })
    const guide = paint({
      uniforms: { uFlash: this.flash },
      vertexShader: `
        uniform float uFlash;
        void main() {
          vec4 view = modelViewMatrix * instanceMatrix * vec4(position*(1.+.5*uFlash),1.);
          // Clear the flat triangles of the ground without showing through a ridge.
          view.xyz *= .97;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform float uFlash;
        void main() { gl_FragColor = vec4(mix(vec3(.16,1.25,1.7),vec3(3.,2.2,1.1),uFlash),1.); }`,
    })
    // Like the shadows of the stones, but fading with the daylight. The height of the caster is the length of its Y axis.
    const shade = paint({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: `
        uniform vec3 uSun;
        varying vec2 vUV;
        void main() {
          vUV = position.xy;
          vec3 x = instanceMatrix[0].xyz, y = instanceMatrix[1].xyz, z = instanceMatrix[2].xyz;
          vec3 up = normalize(y);
          float angle = dot(uSun,up);
          vec3 slant = (uSun - up*angle) * length(y) * .52 / max(.3,angle);
          vec3 along = x*vUV.x - z*vUV.y;
          vec3 p = instanceMatrix[3].xyz + y*.02 + along - slant*(1.-dot(normalize(slant+1e-10),normalize(along))*.8);
          vec4 view = modelViewMatrix * vec4(p,1.);
          view.xyz *= .985;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform vec3 uSun, uAnchor;
        varying vec2 vUV;
        void main() {
          float day = smoothstep(-.04,.06,dot(normalize(uAnchor),uSun));
          gl_FragColor = vec4(.006,.009,.014,(.2+.5*day)*(1.-smoothstep(.45,1.,length(vUV))));
        }`,
    })
    const mesh = (shape: BufferGeometry, material: typeof hardware, count = 1) => {
      const m = new InstancedMesh(shape, material, count)
      m.frustumCulled = m.visible = false
      this.root.add(m)
      return m
    }
    this.station = mesh(stationShape(), hardware)
    this.pilot = mesh(pilotShape(), hardware)
    this.ring = mesh(ringShape(), guide)
    this.shadows = mesh(new PlaneGeometry(2, 2), shade, 2)
    this.shadows.renderOrder = -3
  }

  update(ground: Surface, station: Station | undefined, anchor: Vector3) {
    const scout = ground.walker?.scout, { station: tripod, pilot, ring, shadows } = this
    centre.copy(anchor).normalize()
    shadows.count = 0
    const cast = (local: Vector3, forward: Vector3, up: Vector3, width: number, height: number) => {
      place(shadows, shadows.count++, ground, local, forward, up, anchor, width, height)
    }
    // Beyond this range the mast is thinner than a pixel.
    const near = (local: Vector3) => centre.distanceTo(local) * ground.host.body.radius < 1.5
    tripod.visible = !!station && near(station.local)
    if (station && tripod.visible) {
      const { local, heading } = station
      ground.slopeAt(local, normal, 0.0006)
      place(tripod, 0, ground, local, heading, normal, anchor, 0.001)
      cast(local, heading, normal, 0.00062, 0.0011)
    }
    pilot.visible = !!scout && near(scout.home)
    if (scout && pilot.visible) {
      place(pilot, 0, ground, scout.home, scout.heading, scout.home, anchor, 0.001)
      cast(scout.home, scout.heading, scout.home, 0.00042, 0.0017)
    }
    shadows.visible = shadows.count > 0
    ring.visible = !!scout
    if (!scout) return
    this.flash.value = scout.flash
    // Hold a readable size with distance, but never wider than the area it measures.
    const size = Math.min(0.0045, Math.max(0.0011, scout.reach * 0.045))
    ground.slopeAt(scout.spot, normal, size)
    place(ring, 0, ground, scout.spot, scout.forward, normal, anchor, size)
  }
}

const centre = new Vector3(), at = new Vector3(), right = new Vector3(), back = new Vector3(), normal = new Vector3(), matrix = new Matrix4()

/** Stand a model on the mesh as it is drawn from here, which leaves out the finer relief far away. */
function place(mesh: InstancedMesh, index: number, ground: Surface, local: Vector3, forward: Vector3, up: Vector3, anchor: Vector3, width: number, height = width) {
  const range = centre.distanceTo(local) * ground.host.body.radius
  at.copy(local).multiplyScalar(ground.radius(local, range * SPACING)).sub(anchor)
  right.crossVectors(forward, up).normalize()
  back.crossVectors(right, up)
  mesh.setMatrixAt(index, matrix.makeBasis(right, up, back).setPosition(at).scale(right.set(width, height, width)))
  mesh.instanceMatrix.needsUpdate = true
}
