import { Box2, BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Raycaster, Vector3 } from 'three'
import type { App } from '../app.ts'
import type { BodyId } from '../data/bodies.ts'
import { Board, INK } from './board.ts'

/** The names share one sheet of lettering and one draw call per eye. Each sits at its own planet's depth. */
export function planetNames(app: App) {
  const { stage } = app, { headset } = stage, { home } = headset.seat
  const worlds = stage.drawn.filter((d) => d.body.kind === 'planet' || d.body.kind === 'guest')
  const row = 76, sheet = new Board(stage.renderer, 320, row * worlds.length, 1)
  const labels = worlds.map((d) => ({ d, width: 0, depth: 0, disc: new Box2(), box: new Box2() }))
  const g = new BufferGeometry()
  const positions = new BufferAttribute(new Float32Array(worlds.length * 12), 3).setUsage(DynamicDrawUsage)
  const uv = new BufferAttribute(new Float32Array(worlds.length * 8), 2)
  g.setAttribute('position', positions)
  g.setAttribute('uv', uv)
  g.setIndex(labels.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => 4 * i + k)))
  const mesh = new Mesh(g, sheet.mesh.material)
  mesh.matrixAutoUpdate = mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 98
  home.add(mesh)

  function write() {
    sheet.write(String(headset.mixed) + labels.map(({ d }) => d.body.name).join('\n'), (ink) => {
      ink.shadowColor = '#000'
      ink.shadowBlur = 8
      ink.lineJoin = 'round'
      ink.lineWidth = 6
      ink.strokeStyle = 'rgb(8 8 10 / 0.72)'
      labels.forEach(({ d }, i) => {
        const { name } = d.body, y = row * (i + 0.5)
        sheet.line(name, 12, y, 46, INK)
        if (headset.mixed) {
          ink.globalCompositeOperation = 'destination-over'
          ink.strokeText(name, 12, y, sheet.width - 12)
          ink.globalCompositeOperation = 'source-over'
        }
        const width = labels[i]!.width = Math.min(sheet.width, ink.measureText(name).width + 24)
        const u = width / sheet.width, v = 1 - i / labels.length, bottom = v - 1 / labels.length
        uv.setXY(4 * i, 0, bottom).setXY(4 * i + 1, u, bottom).setXY(4 * i + 2, u, v).setXY(4 * i + 3, 0, v)
      })
      uv.needsUpdate = true
    })
  }

  const ray = new Raycaster(), p = new Vector3(), sun = new Box2()
  const taken: Box2[] = []
  function locate(box: Box2, x: number, y: number, w: number, h: number) {
    box.min.set(x - w, y - h)
    box.max.set(x + w, y + h)
  }

  return {
    tick() {
      mesh.visible = !app.ship && app.wide && stage.show.names
      if (!mesh.visible) return
      write()
      // Lay out in the plane one unit ahead, then put the corners back at the right depth for both eyes.
      const { camera } = headset
      mesh.matrix.copy(home.matrixWorld).invert().multiply(camera.matrixWorld)
      mesh.updateMatrixWorld(true)
      taken.length = 0
      const star = stage.get('sun')
      p.copy(star.rel).applyMatrix4(camera.matrixWorldInverse)
      if (star.visible && p.z < 0) {
        const r = star.size * 1.4 / -p.z
        locate(sun, p.x / -p.z, p.y / -p.z, r, r)
        taken.push(sun)
      }
      for (const label of labels) {
        const { d, disc } = label
        label.depth = 0
        if (!d.visible || d.body.id === stage.concealed) continue
        p.copy(d.rel).applyMatrix4(camera.matrixWorldInverse)
        if (p.z >= 0) continue
        label.depth = -p.z
        const r = d.size / -p.z * (d.body.id === 'saturn' ? 2.2 : 1)
        locate(disc, p.x / -p.z, p.y / -p.z, r + 0.012, r + 0.012)
        taken.push(disc)
      }
      labels.forEach(({ depth: z, width, disc, box }, i) => {
        const k = i * 4
        positions.array.fill(0, k * 3, k * 3 + 12)
        if (!z) return
        const x = (disc.min.x + disc.max.x) / 2, y = (disc.min.y + disc.max.y) / 2
        if (Math.abs(x) > 1.3 || Math.abs(y) > 1.3) return
        const h = 0.023 * Math.hypot(x, y, 1), w = h * width / row
        const r = disc.max.y - y + 0.003
        for (const [cx, cy] of [[x, y + r + h], [x, y - r - h], [x + r + w, y], [x - r - w, y]] as const) {
          locate(box, cx, cy, w, h)
          if (taken.some((b) => b.intersectsBox(box))) continue
          taken.push(box)
          positions.setXYZ(k, box.min.x * z, box.min.y * z, -z).setXYZ(k + 1, box.max.x * z, box.min.y * z, -z)
          positions.setXYZ(k + 2, box.max.x * z, box.max.y * z, -z).setXYZ(k + 3, box.min.x * z, box.max.y * z, -z)
          return
        }
      })
      positions.needsUpdate = true
      g.computeBoundingSphere()
    },
    has(id: BodyId) {
      return mesh.visible && labels.some(({ d, box }) => d.body.id === id && taken.includes(box))
    },
    at(from: Vector3, ahead: Vector3): BodyId | null {
      if (!mesh.visible) return null
      ray.set(from, ahead)
      const face = ray.intersectObject(mesh, false)[0]?.faceIndex
      return face == null ? null : worlds[Math.floor(face / 2)]!.body.id
    },
  }
}
