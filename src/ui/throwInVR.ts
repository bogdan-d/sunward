import { BufferAttribute, BufferGeometry, CylinderGeometry, DynamicDrawUsage, Group, Matrix4, Mesh, MeshBasicMaterial, Points, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import type { App } from '../app.ts'
import { body, type BodyId } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import { templateOf } from '../sim/experiment.ts'
import { AU } from '../sim/world.ts'
import type { Hand } from '../view/headset.ts'
import { Board, INK } from './board.ts'
import { duration, number } from './dom.ts'
import { Aim, FASTEST } from './throw.ts'

const SUN = body('sun')
const DOTS = 600, SPACING = 0.012 // metres between dots

interface Throw {
  id: BodyId
  source: XRInputSource
  aim: Aim
  range: number
  start: Vector3
  km: Vector3
  velocity: Vector3
}

/** Place the object on the orbital plane. From then on the tip of the ray moves freely in three dimensions. */
export function throwInVR(app: App, pointed: (hand: Hand) => BodyId | null) {
  const { scale, rig, headset, renderer } = app.stage, { home } = headset.seat
  let shot: Throw | null = null, next = 0
  const from = new Vector3(), way = new Vector3(), tip = new Vector3(), move = new Vector3()
  const last = new Vector3(), inverse = new Matrix4()
  const group = new Group()
  group.visible = false
  home.add(group)
  const origin = new Mesh(new SphereGeometry(0.011, 16, 10), new MeshBasicMaterial())
  const line = new Mesh(new CylinderGeometry(0.0013, 0.0013, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: INK }))
  const speed = new Board(renderer, 420, 116, 0.215)
  const dots = new BufferAttribute(new Float32Array(DOTS * 3), 3).setUsage(DynamicDrawUsage)
  const path = new Points(new BufferGeometry().setAttribute('position', dots), new ShaderMaterial({
    uniforms: { tint: { value: origin.material.color }, size: { value: 4 } },
    vertexShader: 'uniform float size; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size; }',
    fragmentShader: 'uniform vec3 tint; void main() { gl_FragColor = vec4(tint, 1.0 - smoothstep(0.25, 0.5, distance(gl_PointCoord, vec2(0.5)))); }',
    transparent: true, depthWrite: false,
  }))
  path.frustumCulled = false
  path.renderOrder = 96
  group.add(origin, line, speed.mesh, path)

  /** Draw evenly spaced dots even where gravity takes much shorter steps. */
  function trace({ aim, id, km, velocity }: Throw) {
    const at = app.tool === 'push' ? app.world.get(id).position : km
    const initial = app.tool === 'push' ? app.world.velocity(id).add(velocity) : app.tool === 'move' ? app.world.velocity(id) : velocity
    const points = aim.plan?.path ?? (id === aim.trial.centreId ? [] : aim.trial.preview(app.draft!, at, initial, app.throwDirection).path)
    inverse.copy(home.matrixWorld).invert()
    let n = 0, left = SPACING
    const previous = app.tool === 'push' ? from.copy(app.stage.get(id).at).sub(rig.target).applyMatrix4(inverse) : from.copy(origin.position)
    const p = new Vector3()
    for (const point of points) {
      scale.apply(SUN, p.copy(point)).sub(rig.target).applyMatrix4(inverse)
      const length = previous.distanceTo(p)
      while (left <= length && n < DOTS) {
        way.lerpVectors(previous, p, left / length)
        dots.setXYZ(n++, way.x, way.y, way.z)
        left += SPACING
      }
      if (n === DOTS) break
      left -= length
      previous.copy(p)
    }
    dots.needsUpdate = true
    path.geometry.setDrawRange(0, n)
  }

  return {
    get source() { return shot?.source },
    /** Metres along the ray to a place we can launch from. */
    range({ at, ahead }: Hand): number | null {
      if (rig.flying || headset.dark > 0) return null
      from.copy(at).applyMatrix4(home.matrixWorld).add(rig.target)
      way.copy(ahead).transformDirection(home.matrixWorld)
      const distance = -from.y / way.y
      if (!Number.isFinite(distance) || distance <= 0.08 * headset.seat.metre) return null
      if (from.addScaledVector(way, distance).length() > scale.distance(SUN, 45 * AU)) return null
      return distance / headset.seat.metre
    },
    begin({ source, at, ahead }: Hand, range: number) {
      if (!app.aiming || shot) return
      const start = at.clone().addScaledVector(ahead, range)
      const km = scale.launchPosition(home.localToWorld(start.clone()).add(rig.target))
      shot = { id: app.aiming, source, aim: new Aim(app), range, start, km, velocity: new Vector3() }
      origin.material.color.set(colorOf(templateOf(app.draft!)))
      home.worldToLocal(scale.apply(SUN, origin.position.copy(km)).sub(rig.target))
      line.position.copy(origin.position)
      next = 0
    },
    /** A cancelled pinch also sends selectend. Only select means to let go. */
    end(source: XRInputSource, launch: boolean) {
      if (!shot || shot.source !== source) return
      if (launch && app.aiming === shot.id && (!shot.aim.target || shot.aim.plan)) app.launch(shot.id, shot.km, shot.velocity, shot.aim.plan?.seconds)
      shot = null
      group.visible = false
    },
    tick() {
      if (!shot) return
      const { source, range, start, velocity } = shot
      const hand = headset.hands.find((h) => h.source === source)
      if (!hand || shot.id !== app.aiming) return this.end(source, false)
      group.visible = true
      tip.copy(hand.at).addScaledVector(hand.ahead, range)
      const length = move.subVectors(tip, start).length()
      // Ignore a little tremor. A quarter metre gives about Earth's orbital speed.
      const kms = Math.min(FASTEST, Math.max(0, length - 0.015) * 125)
      velocity.copy(move).transformDirection(home.matrixWorld).multiplyScalar(kms)
      const was = shot.aim.target
      const plan = shot.aim.lead(shot.km, kms && app.canAssist && app.aimAssist ? pointed(hand) : null)
      if (plan) velocity.copy(plan.velocity)
      line.visible = kms > 0 && !plan
      line.scale.z = origin.position.distanceTo(tip)
      line.lookAt(home.localToWorld(way.copy(tip)))
      const distance = tip.distanceTo(headset.face)
      speed.mesh.scale.setScalar(distance)
      speed.mesh.position.copy(tip).addScaledVector(home.up, 0.042 * distance)
      speed.mesh.lookAt(home.localToWorld(way.copy(headset.face)))
      const now = performance.now()
      if (!next || shot.aim.target !== was || (now >= next && !last.equals(velocity))) {
        trace(shot)
        last.copy(velocity)
        next = now + 60
        const text = app.tool === 'move' ? 'Keep velocity' : kms ? number(velocity.length()) + ' km/s' : 'At rest'
        const lead = plan ? plan.target.name + ' · ≈ ' + duration(plan.seconds) : shot.aim.target ? 'No intercept · retry' : ''
        speed.write(lead + text, (ink) => {
          ink.textAlign = 'center'
          if (lead) speed.line(lead, 210, 31, 39, '#a4efff', 390)
          speed.line(text, 210, lead ? 84 : 58, 44, INK, 390)
          speed.ground(420, 116, 16)
        })
      }
      path.material.uniforms.size!.value = 4.5 * headset.share
      return shot
    },
  }
}
