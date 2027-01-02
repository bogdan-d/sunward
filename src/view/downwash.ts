import { DynamicDrawUsage, InstancedMesh, MathUtils, PlaneGeometry, Quaternion, Vector3, type IUniform } from 'three'
import { densityAt } from '../sim/hazards.ts'
import { datum } from '../sim/elevation.ts'
import type { Ship } from '../sim/ship.ts'
import type { Surface } from '../sim/surface.ts'
import { paint } from './paint.ts'
import { noiseGlsl } from './noise.ts'
import lamps from './glsl/lamps.glsl?raw'

const count = 192
const rotation = new Quaternion(), launch = new Vector3(), drift = new Vector3()
const { random } = Math

/** A bounded spray in body coordinates. The dust stays behind when the ship rises or translates. */
export class Downwash {
  readonly mesh: InstancedMesh
  private readonly motes = Array.from({ length: count }, () => ({
    at: new Vector3(), velocity: new Vector3(), life: 0, span: 1, size: 0, strength: 0, seed: 0,
  }))
  private ground?: Surface
  private carry = 0
  private next = 0

  constructor(uniforms: Record<string, IUniform>) {
    const mesh = this.mesh = new InstancedMesh(new PlaneGeometry(2, 2), paint({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: lamps + `
        uniform vec3 uTint,uAnchor,uLight,uSun,uHaze,uViewer;
        uniform float uAir;
        varying vec3 vTint,vUv;
        varying float vAlpha,vClearance;
        void main(){
          vec3 at = instanceMatrix[3].xyz;
          vec4 info = instanceMatrix[0];
          vec4 centre = modelViewMatrix * vec4(at,1.);
          vec2 dir = (mat3(modelViewMatrix)*instanceMatrix[1].xyz).xy;
          dir = normalize(dir+vec2(1e-18));
          vec3 up = normalize(uAnchor);
          vec3 vertical = normalize(mat3(modelViewMatrix)*up);
          vec3 corner = vec3(dir*position.x*info.x + vec2(-dir.y,dir.x)*position.y*info.y,0.);
          // Flatten the fan across the terrain, softening intersections at the bottom of each plume.
          corner -= vertical*dot(corner,vertical)*(.78-.36*uAir);
          vClearance = (instanceMatrix[1].w+dot(corner,vertical))/info.y;
          centre.xyz += corner*length(modelViewMatrix[0].xyz);
          gl_Position = projectionMatrix*centre;
          float day = max(0.,dot(uSun,up));
          vTint = sqrt(uTint)*(.055 + .54*uHaze*uAir + 1.24*uLight*sqrt(day) + .36*lamps(at,up));
          vUv = vec3(position.xy,info.w);
          vAlpha = info.z * smoothstep(.001,.007,distance(at,uViewer));
        }`,
      fragmentShader: noiseGlsl + `
        varying vec3 vTint,vUv;
        varying float vAlpha,vClearance;
        void main(){
          float veil = 1.-smoothstep(.07,1.,dot(vUv.xy,vUv.xy));
          float fleck = .81 + .64*noise(vUv*2.7);
          gl_FragColor = vec4(vTint,veil*fleck*vAlpha*smoothstep(-.02,.37,vClearance));
        }`,
    }), count)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = mesh.visible = false
    mesh.renderOrder = -2
  }

  clear() {
    this.ground = undefined
    this.carry = this.next = this.mesh.count = 0
    this.mesh.visible = false
    for (const mote of this.motes) mote.life = 0
  }

  update(ship: Ship, ground: Surface, anchor: Vector3, dt: number) {
    if (this.ground !== ground) {
      this.clear()
      this.ground = ground
    }
    const { host, height } = ground, rover = ship.driving
    const local = rover?.up ?? ground.local
    const { body } = host
    const g = body.gm! / (body.radius * body.radius)
    const power = !ship.landed && !ship.impact && height < .05 && !ground.water
      ? Math.min(1.7, ship.lift / g) * (1 - MathUtils.smoothstep(height, .003, .05)) : 0
    const spray = rover && rover.speed > 0.25 && !ground.waterAt(rover.up)
      ? Math.min(1, rover.speed / 7) * (rover.braking ? 1.4 : 1) : 0
    if (!power && !spray && !this.mesh.visible) return
    if (ship.paused || ship.surveying || ship.walker?.map) dt = 0
    const altitude = ship.position.distanceTo(host.position) - datum(body, local)
    const gas = Math.min(1, Math.sqrt(densityAt(body, altitude) / .04))
    this.carry += dt * (power * 96 + spray * 81)
    if (this.carry >= 1) {
      rotation.copy(host.spin).invert().multiply(ship.attitude)
      while (this.carry >= 1) {
        this.carry--
        const k = this.next++ % count, mote = this.motes[k]!
        if (rover && spray) {
          const w = rover.wheels[k % 6]!
          if (!w.contact) continue
          mote.at.addVectors(rover.centre, w.point).multiplyScalar(.001).addScaledVector(local, .000045)
          launch.crossVectors(rover.forward, local).multiplyScalar(Math.sign(w.x) * (.0002 + .0007 * random()))
          const rise = (.00026 + .0013 * spray) * (.44 + .8 * random()) * Math.min(1, Math.sqrt(g / .001))
          mote.velocity.copy(rover.velocity).multiplyScalar(-.00024 * random()).add(launch).addScaledVector(local, rise)
          mote.life = mote.span = Math.min(5, 2 * rise / g + .38 * gas)
          mote.size = (.00025 + random() * .00037) * (1 + gas)
          mote.strength = .29 + .36 * spray
          mote.seed = random() * 25
          continue
        }
        const left = k % 2 ? 1 : -1, fore = k % 4 < 2
        launch.set(left * .009, 0, fore ? -.014 : .012).applyQuaternion(rotation).projectOnPlane(local)
        launch.applyAxisAngle(local, (random()-.5)*1.5).multiplyScalar(ground.scale * (.7+random()*.6))
        mote.at.copy(local).addScaledVector(launch, 1 / body.radius).normalize()
        mote.at.multiplyScalar(ground.radius(mote.at) + .00018)
        const speed = (.008+.022*random()) * (.6+.4*power)
        const rise = Math.sqrt(g * .002) * (.44+.85*random()+gas)
        mote.velocity.copy(launch).projectOnPlane(ground.normal).setLength(speed).addScaledVector(local, rise)
        mote.life = mote.span = Math.min(2.6, 2 * rise / g + .69*gas)
        mote.size = (.0015 + random()*.0028) * (1 + gas)
        mote.strength = Math.min(.49, (.32+.08*gas)*power)
        mote.seed = random()*25
      }
    }
    drift.set(1,.26,-.38).projectOnPlane(local).setLength(.008*gas)
    const { mesh } = this, data = mesh.instanceMatrix.array
    let visible = 0
    for (const m of this.motes) {
      if (m.life <= 0 || (m.life -= dt) <= 0) continue
      m.at.addScaledVector(m.velocity, dt).addScaledVector(local, -.5*g*dt*dt)
      m.velocity.addScaledVector(local, -g*dt).lerp(drift, Math.min(1,dt*gas*1.35))
      const height = m.at.length() - ground.radius(launch.copy(m.at).normalize())
      if (height <= 0) { m.life = 0; continue }
      const age = 1 - m.life / m.span, size = m.size * (.45 + age * 1.75)
      const off = visible++ * 16
      data[off] = size
      data[off+1] = size * (.22+.56*gas)
      data[off+2] = m.strength * (1-age*age) * MathUtils.smoothstep(age,0,.09)
      data[off+3] = m.seed
      m.velocity.toArray(data, off+4)
      data[off+7] = height
      launch.subVectors(m.at, anchor).toArray(data, off+12)
    }
    mesh.count = visible
    mesh.visible = visible > 0
    mesh.instanceMatrix.needsUpdate = true
  }
}
