import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, type ShaderMaterial, type WebGLRenderer } from 'three'
import { Crisis, faraday, type Faraday } from './faraday.ts'
import { habitat } from './habitat.ts'
import { residents } from './residents.ts'
import { spine } from './spine.ts'
import type { Exterior } from './spacewalk.ts'

/** Prepare the rooms while the pilot walks to the airlock. Both sides share a sealed transfer car. */
export function* station(renderer: WebGLRenderer): Generator<void, Exterior> {
  const root = new Group(), rooms = new Group(), crisis = new Crisis()
  const docks = yield* spine(renderer, crisis)
  yield
  const people = yield* residents(renderer, crisis)
  yield
  const wheel = yield* habitat(renderer, crisis)
  rooms.add(docks.root, people.root, wheel.root)
  // Faraday opens onto darkness for the few frames its damage takes to build.
  const shroud = new Mesh(new BoxGeometry(6, 5, .02).translate(0, .1, -3.82), new MeshBasicMaterial({ color: 0 }))
  shroud.visible = false
  root.add(rooms, shroud)

  let work: Generator<void> | undefined, scene: Faraday | undefined, ready = false
  function* damage() {
    const materials: ShaderMaterial[] = yield* docks.damage()
    yield
    materials.push(...yield* wheel.damage())
    yield
    const built = yield* faraday(renderer, crisis)
    materials.push(...built.materials)
    rooms.add(built.root)
    scene = built
    if (!renderer.extensions.has('KHR_parallel_shader_compile')) return
    // Link the shaders in the background, on models of nothing.
    const trial = new Group(), blank = new BoxGeometry()
    for (const m of materials) trial.add(new Mesh(blank, m))
    let linked = false
    void renderer.compileAsync(trial, new PerspectiveCamera()).then(() => { linked = true })
    while (!linked) yield
  }

  return { root, update(v, _headset, time) {
    crisis.update(v, time)
    if (crisis.active && !ready) {
      work ??= damage()
      // Whoever reaches the open hatch first gets the rest at once. The driver then waits for its own shaders.
      let step = work.next()
      while (!scene && !step.done && v.airlock.outer > .8) step = work.next()
      ready = !!step.done || !!scene && v.airlock.outer > .8
    }
    const waiting = crisis.active && !ready
    shroud.visible = waiting
    rooms.visible = !waiting
    if (waiting) return
    docks.update(v, time)
    people.update(v, time)
    wheel.root.visible = v.station.habitat
    if (wheel.root.visible) wheel.update(v, time)
    scene?.update(v, time)
  } }
}
