import { expect, test } from 'bun:test'
import { LastWatch } from '../src/sim/last-watch.ts'

const posts = ['engineer', 'fuel', 'stores', 'science', 'watch'] as const

test('Faraday keeps local actions gated through retries and revisits', () => {
  const watch = new LastWatch()
  watch.use('engineer', 'Start auxiliary')
  watch.use('fuel', 'Pump B · 8 A')
  watch.use('engineer', 'Fans · 8 A')
  watch.use('engineer', 'Flood with foam')
  expect(watch.burning).toBeTrue()
  watch.use('engineer', 'Pump B · 8 A')
  watch.use('engineer', 'Flood with foam')
  expect(watch.burning).toBeFalse()
  watch.use('fuel', 'Pour 4 L')
  watch.use('fuel', 'Pour 5 L')
  watch.use('engineer', 'Start auxiliary')
  expect(watch.power).toBeFalse()
  watch.use('fuel', 'Pour 3 L')
  watch.use('fuel', 'Pour 4 L')
  watch.use('engineer', 'Start auxiliary')
  expect(watch.power && watch.leaking).toBeTrue()
  watch.use('science', 'Take patch')
  watch.use('stores', 'Drop shutter now')
  expect(watch.leaking).toBeTrue()
  watch.use('stores', 'Seal with patch')
  expect(watch.leaking).toBeFalse()
  watch.use('science', 'Lock · 6 to 2')
  watch.use('watch', 'Exhaust from tail')
  watch.use('watch', 'Fire engines')
  expect(watch.safe).toBeFalse()
  watch.use('watch', 'Exhaust from nose')
  watch.use('watch', 'Abandon Faraday')
  watch.use('watch', 'Fire engines')
  watch.use('watch', 'Send Nia aboard')
  expect(watch.evacuating && !watch.safe).toBeTrue()
  expect(watch.saved).toBe(0)
  watch.use('science', 'Send Sam aboard')
  watch.use('science', 'Send Sam aboard')
  expect(watch.saved).toBe(1)
  expect(watch.departed('science')).toBeTrue()
})

test('every reachable wrist menu fits and survives a flight save', () => {
  const pending = new Set([JSON.stringify(new LastWatch().save())])
  const endings = new Set<string>()
  let allAboard = false
  for (const json of pending) {
    const watch = new LastWatch()
    expect(watch.restore(JSON.parse(json))).toBeTrue()
    if (watch.safe) endings.add(watch.page('watch').tip)
    if (watch.evacuated) {
      expect(watch.objective).toContain('undock')
      allAboard = posts.every(id => watch.departed(id))
    }
    const panels = posts.map(id => watch.page(id))
    expect(panels.every(p => p.readout.length <= 45 && p.tip.length <= 145 &&
      p.actions.length <= 4 && p.actions.every(key => key.length <= 22))).toBeTrue()
    expect(panels.every(p => !p.actions.length)).toBe(watch.safe || watch.evacuated)
    for (const [i, id] of posts.entries()) {
      for (const key of panels[i]!.actions) {
        watch.restore(JSON.parse(json))
        watch.use(id, key)
        const next = watch.save()
        next.away.sort() // The order of earlier visits has no effect on future menus.
        pending.add(JSON.stringify(next))
      }
    }
  }
  expect(endings.size).toBe(2)
  expect(allAboard).toBeTrue()
})

test('invalid Faraday data leaves current progress intact', () => {
  const watch = new LastWatch()
  watch.use('engineer', 'Pump B · 8 A')
  const before = watch.save()
  const partial = { phase: 'evac', lamp: false, away: ['stores'] }
  for (const raw of [null, {}, { ...before, lamp: true }, { ...before, phase: 'bogus' }, { ...before, away: ['stores'] },
    { ...partial, away: ['watch'] }, { ...partial, away: ['fuel', 'fuel'] }, { ...partial, away: ['constructor'] }]) {
    expect(watch.restore(raw)).toBeFalse()
    expect(watch.save()).toEqual(before)
  }
})
