import { Group, type WebGLRenderer } from 'three'
import { habitat } from './habitat.ts'
import { residents } from './residents.ts'
import { spine } from './spine.ts'
import type { Exterior } from './spacewalk.ts'

/** Prepare the rooms while the pilot walks to the airlock. Both sides share a sealed transfer car. */
export function* station(renderer: WebGLRenderer): Generator<void, Exterior> {
  const root = new Group()
  const docks = yield* spine(renderer)
  yield
  const people = yield* residents(renderer)
  yield
  const wheel = yield* habitat(renderer)
  root.add(docks.root, people.root, wheel.root)
  return { root, update(v, _headset, time) {
    docks.update(v, time)
    people.update(v, time)
    wheel.root.visible = v.station.habitat
    if (wheel.root.visible) wheel.update(v, time)
  } }
}
