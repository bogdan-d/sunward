import { Euler, Matrix4, Quaternion, Vector3 } from 'three'

export const SHRIKE = { shield: 150, hull: 240, port: new Vector3(0.52, -0.02, 0.6), engine: new Vector3(0.27, 0, -0.78) }
const basis = new Matrix4(), facing = new Quaternion(), origin = new Vector3()

/** The Shrike shares the pilot's orbit. Its local +Z axis points out of the launchers. */
export class Fighter {
  readonly radius = 0.32
  readonly attitude: Quaternion
  readonly at: Vector3
  private readonly up: Vector3
  shield = SHRIKE.shield
  hull = SHRIKE.hull
  flash = 0
  reload = 1.25
  private side = 1

  constructor(pilot: Quaternion, occupied: boolean) {
    this.at = new Vector3(occupied ? 1.45 : 0, 0, -3.4).applyQuaternion(pilot)
    this.up = new Vector3(0, 1, 0).applyQuaternion(pilot)
    this.attitude = pilot.clone().multiply(facing.setFromEuler(new Euler(0.47, -0.64, -0.18, 'YXZ')))
  }

  muzzle(out: Vector3) {
    const { x, y, z } = SHRIKE.port
    return out.set(this.side * x, y, z).multiplyScalar(this.radius).applyQuaternion(this.attitude).add(this.at)
  }

  step(dt: number, drift: Vector3, engaged: boolean) {
    this.flash = Math.max(0, this.flash - dt)
    let shot
    if (engaged) {
      facing.setFromRotationMatrix(basis.lookAt(origin, this.at, this.up))
      this.attitude.rotateTowards(facing, 1.8 * dt)
      this.reload = Math.max(0, this.reload - dt)
      if (!this.reload && this.attitude.angleTo(facing) < 0.15 && this.at.lengthSq() < 12 ** 2) {
        const at = this.muzzle(new Vector3())
        shot = { kind: 'Enemy torpedo' as const, at, velocity: at.clone().setLength(-3.6), life: 4 }
        this.side *= -1
        this.reload = 2.45
      }
    }
    this.at.sub(drift)
    return shot
  }
}
