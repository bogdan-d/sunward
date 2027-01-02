import { discoveries } from '../sim/discoveries.ts'
import { StarCatalogue, type StarList } from '../sim/star-map.ts'

let pending: Promise<StarCatalogue> | undefined

/** The stars of the map. Nobody waits for them until they are wanted. */
export function loadStars() {
  const at = import.meta.env.BASE_URL + 'data/starmap.'
  const get = (kind: string) => fetch(at + kind).then((r) => { if (!r.ok) throw new Error('No star map'); return r })
  return pending ??= Promise.all([get('bin').then((r) => r.arrayBuffer()), get('json').then((r) => r.json() as Promise<StarList>)])
    .then(([data, list]) => (discoveries.catalogue = new StarCatalogue(data, list)))
    .catch((e) => { pending = undefined; throw e })
}
