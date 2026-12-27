import { Data3DTexture, LinearFilter, RedFormat, RepeatWrapping, RGBAFormat, type IUniform, type PixelFormat } from 'three'
import noise from './glsl/noise.glsl?raw'
import { QUEST } from './headset.ts'
import { order } from './loader.ts'
import { CELLS, SAMPLES } from './tables.ts'

/** What noise.glsl looks up on a headset. */
const uNoise = { value: table(RedFormat) }, uSlopes = { value: table(RGBAFormat) }
export const noiseUniforms: Record<string, IUniform> = QUEST ? { uNoise, uSlopes } : {}

/** Have the tables made. */
export async function loadNoise() {
  if (!QUEST) return
  const made = await order({ kind: 'noise', url: '' })
  for (const [{ value: t }, data] of [[uNoise, made.noise], [uSlopes, made.slopes]] as const) {
    t.image.data = data
    t.needsUpdate = true
  }
}

export const noiseGlsl = (QUEST ? '#define LEAN\n' : '') + noise

function table(format: PixelFormat): Data3DTexture {
  const n = CELLS * SAMPLES, t = new Data3DTexture(null, n, n, n)
  t.format = format
  t.minFilter = t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
  return t
}
