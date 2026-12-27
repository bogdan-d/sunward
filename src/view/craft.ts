import { Box3, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardMaterial, Vector2, Vector3, type BufferGeometry, type Object3D } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { develops } from './paint.ts'

/** NASA's own models, and which way their dish points. */
const MODELS: Partial<Record<BodyId, { file: string; dish: readonly [number, number, number] }>> = {
  voyager1: { file: 'voyager', dish: [0, 1, 0] },
  voyager2: { file: 'voyager', dish: [0, 1, 0] },
  newhorizons: { file: 'newhorizons', dish: [0, 1, 0] },
}

/** A spacecraft, scaled to a radius of 1 and turned so its antenna looks at Earth. The model loads on the first visit. */
export class CraftView {
  readonly group = new Group()
  private readonly dish = new Vector3(0, 1, 0)
  private started = false

  constructor(private readonly id: BodyId) {
    this.group.visible = false
  }

  update(toEarth: Vector3, size: number, pixels: number) {
    this.group.visible = pixels > 1.5
    if (!this.group.visible) return
    if (!this.started) void this.load()
    this.group.scale.setScalar(size)
    this.group.quaternion.setFromUnitVectors(this.dish, toEarth)
  }

  private async load() {
    this.started = true
    const model = MODELS[this.id]
    let object: Object3D
    if (model) {
      this.dish.set(...model.dish)
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
      object = (await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${model.file}.glb`)).scene
    } else object = pioneer()
    object.traverse((o) => {
      o.frustumCulled = false
      if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) {
        // without a surrounding scene to mirror, bare metal would render black
        o.material.metalness = Math.min(o.material.metalness, 0.25)
        o.material.roughness = Math.max(o.material.roughness, 0.45)
        o.material.onBeforeCompile = develops
      }
    })
    const box = new Box3().setFromObject(object)
    const reach = box.getSize(new Vector3()).length() / 2
    object.position.copy(box.getCenter(new Vector3())).multiplyScalar(-1 / reach)
    object.scale.multiplyScalar(1 / reach)
    this.group.add(object)
  }
}

/** Pioneer 10 and 11: a 2.7 m dish over a hexagonal box, two power supplies and a magnetometer on long booms. */
function pioneer(): Group {
  const g = new Group()
  const white = new MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.6, side: DoubleSide })
  const gold = new MeshStandardMaterial({ color: 0xc99a4a, roughness: 0.5 })
  const dark = new MeshStandardMaterial({ color: 0x4a4744, roughness: 0.7 })
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial, x = 0, y = 0, z = 0) => {
    const m = new Mesh(geometry, material)
    m.position.set(x, y, z)
    g.add(m)
    return m
  }
  const boom = (angle: number, length: number, thick: number) => {
    const m = add(new CylinderGeometry(thick, thick, length, 8), dark, (Math.cos(angle) * length) / 2, -0.35, (Math.sin(angle) * length) / 2)
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(Math.cos(angle), 0, Math.sin(angle)))
  }
  add(new LatheGeometry(Array.from({ length: 24 }, (_, i) => new Vector2((i / 23) * 1.37, (i / 23) ** 2 * 0.46)), 64), white)
  add(new CylinderGeometry(0.71, 0.71, 0.36, 6), gold, 0, -0.28)
  add(new CylinderGeometry(0.30, 0.30, 0.30, 6), gold, 0.75, -0.28)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 2 * Math.PI
    const strut = add(new CylinderGeometry(0.018, 0.018, 1.55, 6), white, Math.cos(a) * 0.55, 0.92, Math.sin(a) * 0.55)
    strut.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(-Math.cos(a) * 1.05, 1.12, -Math.sin(a) * 1.05).normalize())
  }
  add(new CylinderGeometry(0.10, 0.16, 0.24, 16), white, 0, 1.50)
  for (const a of [Math.PI / 3, -Math.PI]) {
    boom(a, 3.0, 0.03)
    for (const r of [2.55, 3.05]) add(new CylinderGeometry(0.2, 0.2, 0.4, 6), white, Math.cos(a) * r, -0.35, Math.sin(a) * r)
  }
  boom(-Math.PI / 3, 5.2, 0.016)
  add(new CylinderGeometry(0.07, 0.07, 0.16, 10), white, Math.cos(-Math.PI / 3) * 5.2, -0.35, Math.sin(-Math.PI / 3) * 5.2)
  return g
}
