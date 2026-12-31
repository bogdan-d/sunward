const stages = ['delay', 'split', 'gaps', 'relay', 'inspected', 'answer', 'silent'] as const
type Stage = typeof stages[number]
export type PulseTrain = { label: string; ticks: number[] }
type Page = { readout: string; tip: string; actions: string[] } & ({ correct: string; next: Stage } | { log: string })

const story = {
  relay: {
    readout: 'Signal decoded · Inside the rings',
    tip: 'In the gaps I hear a roll call. “Our moon broke apart. Our teacher hid us in the echoes. Can we come aboard?” Follow the signal into the ice.',
    log: 'A roll call hidden in the echoes from Saturn’s rings. Someone survived the loss of a moon.',
  },
  inspected: {
    readout: 'Listening relay · 31 minds · 30 berths',
    tip: 'Six seconds of school loop in the glowing core. Answer to bring the class aboard. Only thirty minds fit. The teacher whispers, “I’ll stay.”',
    log: 'The relay keeps a class alive in a six-second loop. Their teacher has offered to stay behind.',
  },
  answer: {
    readout: 'Transfer complete · 30 aboard · 1 at relay',
    tip: 'For the first time in a million years, the bell rings. Thirty voices hush. I open the class register. Someone has to finish taking attendance.',
    log: 'I answered. Thirty children live in Asteria’s memory. Every six seconds their teacher calls the first name into an empty room.',
  },
  silent: {
    readout: 'Channel closed · 31 at relay',
    tip: 'I leave them together. “Who wants to see the rings?” asks the teacher. Every six seconds, thirty hands go up. I stay for another lesson.',
    log: 'I kept silent. The whole class is still out there, seeing Saturn’s rings for the first time.',
  },
}

export class Echoes {
  private stage: Stage = 'delay'
  private delay = 3
  private hint = false

  get decoded() { return this.stage in story }
  get inspected() { return this.stage === 'inspected' || !!this.choice }
  get choice() { return this.stage === 'answer' || this.stage === 'silent' ? this.stage : undefined }

  get pulses(): PulseTrain[] | undefined {
    const d = this.delay
    switch (this.stage) {
      case 'delay': return [{ label: 'Sent', ticks: [1, 3, 6] }, { label: 'Echo', ticks: [1 + d, 3 + d, 6 + d] }]
      case 'split': return [{ label: 'Mixed', ticks: d === 3 ? [1, 2, 4, 5, 7, 10] : [1, 3, 5, 7, 9, 13] }]
      case 'gaps': return [{ label: 'Sent', ticks: [1, 2, 4, 6, 7] }, { label: 'Echo', ticks: d === 3 ? [4, 7, 10] : [5, 6, 10] }]
    }
  }

  private trace(index: number) {
    return index + '/3 · ' + this.pulses!.map(p => p.label + ' ' + p.ticks.join(' ')).join(' · ')
  }

  private get page(): Page {
    const d = this.delay
    switch (this.stage) {
      case 'delay': return {
        readout: this.trace(1),
        tip: this.hint ? 'Try again. Subtract the first sent tick from the first echo tick. Check that the other pairs give the same delay.'
          : 'The ice sends each pulse back once. Compare the tick numbers. How late is each echo?',
        actions: ['2 ticks', '3 ticks', '4 ticks', '5 ticks'], correct: d + ' ticks', next: 'split',
      }
      case 'split': return {
        readout: this.trace(2),
        tip: this.hint ? `Cross out the echo of tick 1 at tick ${1 + d}. Take the next unused tick and cross out its echo ${d} ticks later. Keep the originals.`
          : `Two signals overlap. Each original pulse has one echo ${d} ticks later. Which three ticks are the originals?`,
        actions: d === 3 ? ['1 4 7', '1 2 5', '1 2 7'] : ['1 3 9', '1 5 9', '1 3 7'],
        correct: d === 3 ? '1 2 7' : '1 3 9', next: 'gaps',
      }
      case 'gaps': return {
        readout: this.trace(3),
        tip: this.hint ? `Subtract ${d} from each echo tick. Cross those numbers off the sent list. Pick the two ticks left over.`
          : `Something is swallowing pulses. Echoes still arrive ${d} ticks late. Which two sent ticks got no echo?`,
        actions: ['1 6', '4 7', '2 6', '2 7'], correct: d === 3 ? '2 6' : '4 7', next: 'relay',
      }
      default: return { ...story[this.stage], actions: this.stage === 'inspected' ? ['Answer', 'Stay silent'] : [] }
    }
  }

  get readout() { return this.page.readout }
  get tip() { return this.page.tip }
  get actions() { return this.page.actions }
  get log() {
    const page = this.page
    return 'log' in page ? page.log : ''
  }

  use(action: string) {
    const page = this.page
    if (!page.actions.includes(action)) return
    if ('correct' in page) {
      this.hint = action !== page.correct
      if (!this.hint) this.stage = page.next
    } else this.stage = action === 'Answer' ? 'answer' : 'silent'
  }

  inspect() {
    if (this.stage === 'relay') this.stage = 'inspected'
  }

  reset() {
    this.stage = 'delay'
    this.delay = this.delay === 3 ? 4 : 3
    this.hint = false
  }

  save() { return { stage: this.stage, delay: this.delay, hint: this.hint } }

  restore(data: ReturnType<Echoes['save']>): boolean {
    if (!data || !stages.includes(data.stage) || data.delay !== 3 && data.delay !== 4 ||
      typeof data.hint !== 'boolean' || data.hint && data.stage in story) return false
    this.stage = data.stage
    this.delay = data.delay
    this.hint = data.hint
    return true
  }
}
