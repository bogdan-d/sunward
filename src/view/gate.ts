import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type Texture, type IUniform } from 'three'
import { Gate } from '../sim/beyond.ts'
import type { Ship } from '../sim/ship.ts'
import { AU } from '../sim/world.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import { UNITS_PER_AU } from './scale.ts'

const UNIT = UNITS_PER_AU / AU, M = new Matrix4(), Q = new Quaternion(), P = new Vector3(), S = new Vector3()
const BLOCKS = 72

/** A ring of black stones around an opening through which another sky shows. */
export class GateView {
  readonly root = new Group()
  private readonly time = { value: 0 }
  private readonly power = { value: 1 }
  private readonly sky: IUniform<Texture | null>
  private readonly stones: InstancedMesh

  constructor(sky: IUniform<Texture | null>) {
    this.sky = sky
    const shared = { uTime: this.time, uPower: this.power }
    const opening = new Mesh(new PlaneGeometry(2, 2), paint({
      uniforms: { ...shared, uSky: this.sky },
      vertexShader: 'varying vec2 p; varying vec3 vRay; void main() { p = position.xy; vec4 w = modelMatrix * vec4(position, 1.); vRay = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: noiseGlsl + `
        uniform samplerCube uSky; uniform float uTime, uPower; varying vec2 p; varying vec3 vRay;
        void main() {
          float r = length(p);
          if (r > 1.) discard;
          float a = atan(p.y, p.x), t = uTime * .12, swirl = noise(vec3(p * 2.6, t)) + .5 * noise(vec3(p * 6.1 + 3., -t * 1.7));
          // The sky beyond, bent and turned, and brighter towards the middle
          vec3 d = normalize(vRay);
          float bend = .55 * pow(r, 3.) + .12 * swirl * r;
          d = normalize(d + vec3(cos(a + 1.3), sin(a * 1.0), cos(a - .7)) * bend);
          d = vec3(d.z, -d.x, d.y);
          vec3 c = pow(textureCube(uSky, d).rgb, vec3(1.9)) * 2.3;
          float rim = pow(r, 9.), rays = .6 + .4 * sin(a * 24. + swirl * 5. - uTime * .8);
          c = c * smoothstep(1., .82, r) + vec3(.05, .34, .40) * (.10 + .5 * abs(swirl)) * smoothstep(.15, 1., r) + vec3(.35, 1.9, 2.2) * rim * rays;
          gl_FragColor = vec4(c * uPower, 1.);
        }`,
      side: 2,
    }))
    opening.scale.setScalar(Gate.radius * 0.985)
    this.stones = new InstancedMesh(new BoxGeometry(1, 1, 1), paint({
      uniforms: shared,
      vertexShader: 'varying vec3 vLocal, vNormal, vSize; varying float vSeed; void main() { vLocal = position; vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vSeed = fract(float(gl_InstanceID) * .618); vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / (vSize * vSize))); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: `
        uniform float uTime, uPower; varying vec3 vLocal, vNormal, vSize; varying float vSeed;
        void main() {
          vec3 n = normalize(vNormal);
          vec3 c = vec3(.016, .018, .023) * (.5 + 1.8 * max(dot(n, normalize(vec3(.4, .5, .6))), 0.));
          // The same lines as on the stones, running around the ring
          vec2 p = vLocal.xz * vSize.xz / .05;
          float line = 1. - smoothstep(.05, .05 + fwidth(p.x) * 1.5, abs(p.x - .6 * sin(p.y * .7 + vSeed * 6.))), beat = .5 + .5 * sin(uTime * 1.6 - vSeed * 6.28);
          c += line * vec3(.3, 1.7, 2.) * (.15 + .85 * beat) * uPower * step(.49, abs(vLocal.y));
          gl_FragColor = vec4(c, 1.);
        }`,
    }), BLOCKS * 2)
    this.root.add(opening, this.stones)
    this.root.visible = false
    this.root.traverse((o) => (o.frustumCulled = false))
  }

  private turnStones() {
    let n = 0
    for (const [ring, way] of [[1.07, 1], [1.22, -1]] as const) for (let i = 0; i < BLOCKS; i++) {
      const a = i / BLOCKS * 2 * Math.PI + way * this.time.value * 0.02, seed = (i * 0.618 + ring) % 1
      // Here and there one is missing.
      const size = ring > 1.1 && seed < 0.35 ? 0 : 1, r = Gate.radius * (ring + 0.02 * seed)
      P.set(Math.cos(a) * r, Math.sin(a) * r, 0.03 * (seed - 0.5))
      Q.setFromAxisAngle(S.set(0, 0, 1), a - Math.PI / 2)
      M.compose(P, Q, S.set(Gate.radius * 2 * Math.PI * ring / BLOCKS * (0.72 + 0.2 * seed), 0.07 + 0.05 * seed, ring > 1.1 ? 0.07 : 0.16).multiplyScalar(size || 1e-6))
      this.stones.setMatrixAt(n++, M)
    }
    this.stones.instanceMatrix.needsUpdate = true
  }

  /** `origin` is what the picture is centred on. */
  update(ship: Ship, origin: Vector3, dt: number) {
    const { gate, dark } = ship.beyond
    this.root.visible = !!gate && !ship.walker && !ship.jumpTime
    if (!gate || !this.root.visible) return
    this.time.value += dt
    this.power.value += ((dark ? 0.02 : 1) - this.power.value) * (1 - Math.exp(-dt))
    this.root.position.copy(gate.position).multiplyScalar(UNIT).sub(origin)
    this.root.quaternion.copy(gate.attitude)
    this.root.scale.setScalar(UNIT)
    this.turnStones()
  }
}
