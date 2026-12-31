import { build } from './titan-land.ts'

/** Shape the ground of Titan while the picture goes on. It is only needed once. */
const land = build()
postMessage(land, { transfer: [...land.dry, ...land.wet].flatMap(s => [s.position.buffer, s.normal.buffer, s.bake.buffer, s.index.buffer]) })
