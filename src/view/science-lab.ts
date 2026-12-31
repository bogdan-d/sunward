import { CylinderGeometry, Group, Mesh, TorusGeometry, type Material } from 'three'
import { ASSAY_PANEL, DIAGNOSTIC_PANEL } from '../sim/interior.ts'
import { assay, type Samples } from '../sim/samples.ts'
import type { Board } from '../ui/board.ts'
import { parts } from './hull.ts'

const cyan = 0x48ceff, gold = 0xdd9c5d, steel = 0x728396, slate = 0x394857, navy = 0x152338
const bands = ['#7ddbed', '#ffbc73', '#a8ebbe']

/** A physical turntable beside the paired assay and inventory screens. */
export function scienceLab(room: ReturnType<typeof parts>, material: Material, screen: () => Board) {
  const { box, add } = room, root = new Group()
  const x = -1.55, z = -1.88
  box(navy, 0, .48, -4.25, 7, 3.8, .23)
  box(slate, 0, -.99, z, 6.3, .56, .8)
  box(steel, 0, -.694, z, 6.28, .04, .85)
  box(cyan, 0, -.753, z + .408, 6.18, .018, .014)
  for (const side of [-1, 1]) {
    for (let j = 0; j < 5; j++) {
      const px = side * (.2 + j * .65)
      box(slate, px, .14, -4.09, .58, 2.71, .15)
      for (let i = 0; i < 7; i++) {
        const y = -.92 + .38 * i
        box(navy, px, y, -3.975, .51, .327, .12)
        box(steel, px, y, -3.902, .21, .03, .04)
        box(i === j ? cyan : gold, px + .188, y, -3.9, .054, .036, .01)
      }
    }
    const rail = x + side * .4
    box(steel, rail, -.073, z, .074, 1.24, .12)
    box(gold, rail, -.05, z + .067, .026, 1.04, .016)
    box(0xfff0ce, side * 1.48, 1.45, -1.27, .066, .035, 4.81)
  }
  for (const y of [-.54, .39]) {
    add(new CylinderGeometry(.36, .36, .155, 32).translate(x, y, z), slate)
    add(new CylinderGeometry(.365, .365, .012, 32).translate(x, y + .02, z), cyan)
    add(new CylinderGeometry(.228, .228, .245, 24).translate(x, y, z), steel)
  }
  const lens = parts()
  lens.add(new TorusGeometry(.3, .014, 8, 44).rotateX(Math.PI / 2), cyan)
  const ring = new Mesh(lens.geometry(), material)
  ring.position.set(x, .12, z)
  const layers = [0xabb7bb, 0x9c663a, 0x394859].map((tint, i) => {
    const sample = parts()
    sample.add(new CylinderGeometry(.18, .18, 1, 13).rotateY(i * .15), tint)
    const layer = new Mesh(sample.geometry(), material)
    layer.visible = false
    return layer
  })
  const monitor = screen(), file = screen()
  for (const [board, panel] of [[monitor, ASSAY_PANEL], [file, DIAGNOSTIC_PANEL]] as const) {
    board.mesh.position.set(panel.x, panel.y, panel.z)
    root.add(board.mesh)
  }
  root.add(new Mesh(room.geometry(), material), ring, ...layers)
  let previous: Samples['selected']
  function update(samples: Samples) {
    const core = samples.selected, page = samples.page
    const stage = samples.analysing ? samples.cargo!.progress : 0
    const complete = !!core && !samples.cargo
    const percent = Math.floor(stage * 100)
    if (previous !== core) {
      previous = core
      let level = -.418
      const mix = core && assay(core)
      layers.forEach((stone, i) => {
        stone.visible = !!mix
        if (!mix) return
        const height = mix[i]!.amount * .00685
        stone.scale.y = height
        stone.position.set(x, level + height / 2, z)
        level += height
      })
    }
    ring.visible = samples.analysing
    ring.position.y = .27 - stage * .69
    monitor.write([page.readout, page.actions, percent, core?.ut, complete].join(), c => {
      c.fillStyle = '#061420'
      c.fillRect(0, 0, 620, 520)
      monitor.line('01   /   CORE ANALYSIS', 30, 45, 28, '#91dbff')
      monitor.line(complete && core.world === 'visitor' ? core.site : page.readout, 30, 102, 39, '#f4f9ff', 562)
      if (core && (percent || complete)) {
        assay(core).forEach(({ name, amount }, i) => {
          const y = 172 + 62 * i, color = bands[i]!
          monitor.line(name, 30, y, 31, color, 155)
          c.fillStyle = '#192c40'
          c.fillRect(198, y - 10, 290, 20)
          c.fillStyle = color
          c.fillRect(198, y - 10, 2.9 * amount * (complete ? 1 : Math.min(1, Math.max(0, stage * 3 - i))), 20)
          monitor.line(complete ? amount + '%' : '…', 512, y, 31, color, 80)
        })
        monitor.line(complete ? 'Simulated mixture' : 'Scanning   ' + percent + '%', 30, 360, 28, '#a6c1d9')
      } else monitor.paragraph(page.tip, 30, 151, 32, '#c0d8e6', 558)
      if (!page.actions.length) return
      const y = ASSAY_PANEL.top * 500
      c.fillStyle = '#16435a'
      c.fillRect(24, y, 572, 90)
      monitor.line(page.actions[0]!, 52, y + 44, 37, '#ffbe75', 495)
      monitor.line('→', 536, y + 44, 34, '#ffbe75')
    })
    file.write(samples.records.map(r => r.ut).join(',') + '/' + core?.ut, c => {
      c.fillStyle = '#081a29'
      c.fillRect(0, 0, 620, 520)
      file.line('02   /   CORE LIBRARY', 30, 45, 28, '#91dbff')
      file.line(samples.records.length + ' analysed', 30, 102, 38, '#f4f9ff')
      if (!samples.records.length) file.paragraph('Your samples will appear here. Land and open Field kit on foot to take the first core.', 30, 164, 32, '#c0d8e6', 558)
      const first = Math.max(0, samples.records.findIndex(r => r === core) - 5)
      samples.records.slice(first, first + 6).forEach((r, i) => {
        const y = 176 + i * 55
        file.line(r.site || r.world.toUpperCase(), 30, y, 30, r === core ? '#ffbe75' : '#ccecff', 282)
        let at = 330
        assay(r).forEach(({ amount }, j) => {
          c.fillStyle = bands[j]!
          c.fillRect(at, y - 8, amount * 2.52, 16)
          at += amount * 2.52
        })
      })
    })
  }
  return { root, update }
}
