import { expect, test } from 'bun:test'
import { Echoes } from '../src/sim/echoes.ts'

function resume(receiver: Echoes) {
  const copy = new Echoes()
  expect(copy.restore(JSON.parse(JSON.stringify(receiver.save())))).toBe(true)
  return copy
}

function act(receiver: Echoes, ...actions: string[]) {
  for (const action of actions) {
    expect(receiver.actions).toContain(action)
    receiver.use(action)
  }
}

test('a missed pulse gives a persistent clue without losing the previous fix', () => {
  const receiver = new Echoes()
  receiver.inspect()
  receiver.use('Answer')
  expect(receiver.inspected).toBe(false)
  expect(receiver.log).toBe('')
  act(receiver, '3 ticks')
  const prompt = receiver.tip
  act(receiver, '1 4 7')
  expect(receiver.tip).not.toBe(prompt)
  const copy = resume(receiver)
  expect(copy.tip).toBe(receiver.tip)
  expect(copy.readout).toBe(receiver.readout)
  act(copy, '1 2 7', '2 6')
  expect(copy.decoded).toBe(true)
  expect(copy.actions).toEqual([])
  copy.use('Answer')
  expect(copy.choice).toBeUndefined()
})

test('the relay needs one inspection and keeps the decision until replay changes the pattern', () => {
  let receiver = new Echoes()
  const first = receiver.readout
  const logs = new Set<string>()
  for (const [pattern, action, choice] of [
    [['3 ticks', '1 2 7', '2 6'], 'Answer', 'answer'],
    [['4 ticks', '1 3 9', '4 7'], 'Stay silent', 'silent'],
  ] as const) {
    act(receiver, ...pattern)
    receiver = resume(receiver)
    expect(receiver.inspected).toBe(false)
    receiver.inspect()
    receiver = resume(receiver)
    expect(receiver.inspected).toBe(true)
    act(receiver, action)
    receiver = resume(receiver)
    receiver.inspect()
    receiver.use(action === 'Answer' ? 'Stay silent' : 'Answer')
    expect(receiver.decoded && receiver.inspected).toBe(true)
    expect(receiver.choice).toBe(choice)
    expect(receiver.actions).toEqual([])
    expect(receiver.log).not.toBe('')
    logs.add(receiver.log)
    receiver.reset()
    expect(receiver.decoded).toBe(false)
    expect(receiver.log).toBe('')
    if (choice === 'answer') expect(receiver.readout).not.toBe(first)
  }
  expect(logs.size).toBe(2)
})

test('invalid saves and impossible clues leave the receiver untouched', () => {
  const receiver = new Echoes()
  act(receiver, '3 ticks', '1 2 7')
  const before = receiver.save()
  for (const data of [null, {}, [], { ...before, stage: 'constructor' }, { ...before, delay: '3' },
    { ...before, hint: 1 }, { ...before, stage: 'relay', hint: true }]) {
    expect(receiver.restore(data as typeof before)).toBe(false)
    expect(receiver.save()).toEqual(before)
  }
})
