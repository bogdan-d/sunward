import { Vector3 } from 'three'

type Page = { title: string; readout: string; tip: string; actions: readonly string[] }

function view(title: string, readout: string, tip: string, ...actions: string[]): Page {
  return { title, readout, tip, actions }
}

const stages = ['idle', 'scanned', 'open', 'a', 'b', 'powered'] as const
type Stage = typeof stages[number]

/** A scanner injects a pulse pattern. Identify its return before closing the circuit. */
export class Circuit {
  private stage: Stage = 'idle'

  get scanned() { return this.stage !== 'idle' }
  get open() { return this.scanned && this.stage !== 'scanned' }
  get powered() { return this.stage === 'powered' }

  page(): Page {
    const title = 'Emergency panel'
    switch (this.stage) {
      case 'idle': return view(title, 'No voltage · Breaker tripped', 'The cover is warm under your glove.', 'Scan panel')
      case 'scanned': return view(title, 'Return lead loose · Test pulse: short, short, long',
        'The scanner sends a repeating pulse down the emergency line. Look for its twin behind the cover.', 'Open panel')
      case 'open': return view(title, 'Find the return · Short, short, long',
        'A flashes long, short, short. B flashes short, short, long. Both leads fit the empty socket.', 'Trace A', 'Trace B')
      case 'a': return view(title, 'A · Live feed · Long, short, short',
        'The scanner locks the socket. Connecting this lead would short the supply. Look for two short flashes followed by a long one.', 'Trace B')
      case 'b': return view(title, 'B · Emergency return · Short, short, long',
        'A match. The scanner follows the break to a loose pin on B. The socket unlocks.', 'Reconnect')
      case 'powered': return view(title, 'Emergency bus online · 28 V', 'The breaker holds. Power is flowing again.')
    }
  }

  use(key: string) {
    if (!this.page().actions.includes(key)) return
    if (key === 'Scan panel') this.stage = 'scanned'
    if (key === 'Open panel') this.stage = 'open'
    if (key === 'Trace A') this.stage = 'a'
    if (key === 'Trace B') this.stage = 'b'
    if (key === 'Reconnect') this.stage = 'powered'
  }

  save() { return this.stage }

  restore(stage: Stage) {
    if (!stages.includes(stage)) return false
    this.stage = stage
    return true
  }
}

export const instruments = [
  ['panel', new Vector3(-2.12, 0, -4)],
  ['terminal', new Vector3(2.12, 0, -9)],
  ['recorder', new Vector3(-2.12, 0, -13)],
  ['object', new Vector3(0, 0, -24)],
] as const

export function station(p: Vector3 | null) {
  if (!p) return 'helm'
  return instruments.find(([, center]) => p.distanceToSquared(center) <= 2.8 ** 2)?.[0] ?? 'passage'
}

type Place = ReturnType<typeof station>
type Choice = 'isolate' | 'sustain'

const log = [
  view('Captain Vale · 1/2', '02:14 · Salvage from the B ring',
    'I brought a seed aboard. Black as the gap between the rings. I put my ear to it and heard Dad washing up. I knew the little squeak of his wedding band.'),
  view('Captain Vale · 2/2', '02:19 · Cargo feed opened by hand',
    'Dad died when I was nine. I gave the seed a little current. There he was at the sink, pushing a stool over with his foot so I could reach.'),
]
const recorder = [
  view('Flight recorder · 1/2', '02:19:08 · Engineer · Emergency bus disconnected',
    'I pulled the lead. All six of us woke up on the deck. Eight seconds on my watch. I’d been home eleven years. I had a little girl.'),
  view('Flight recorder · 2/2', '02:20 · Captain · Crew vote 6–0 · Reserve routed to cargo',
    'I left the lights off. We need every watt. I set the distress call before we went back in. Someone has to decide for us when to stop.'),
]
const scan = view('Cargo scan', 'Living alien lattice · Six human brain patterns · 18 kW',
  'Six lives run inside the seed. A seventh chamber buds under my palm. Through the suit I feel a small hand, waiting for me to take it.')
const outcome = {
  isolate: view('Hold isolated', 'Cargo · 0 W · Six signals fading',
    'I break the circuit. For a second I’m at a sink, drying a plate. A little girl takes the towel from me. “I can do it. You can go now.”'),
  sustain: view('Hold sustained', 'Cargo · 21 kW · Seven signals steady',
    'I lock the feed on. The hand closes around mine. I pull away and watch the print of my glove fill in, finger by finger, from the other side.'),
}
const ending = {
  isolate: view('VESPER · Last light', 'Evidence filed · Hold dark · No activity',
    'The last eight seconds take all night to decode. Six people grew old. In the last frame a woman at a sink pushes a stool over with her foot.'),
  sustain: view('VESPER · Second watch', 'Evidence filed · Hold live · Seventh signal linked',
    'I check my helmet video. I watch myself cross the gap, climb into Asteria and shut the hatch. The camera never leaves the hold.'),
}

/** The suit carries recovered records back to the helm. Only filing closes the case. */
export class Investigation {
  private readonly circuit = new Circuit()
  get scanned() { return this.circuit.scanned }
  get open() { return this.circuit.open }
  get powered() { return this.circuit.powered }
  log = false
  recorder = false
  private sampled = false
  choice: Choice | null = null
  complete = false

  private guide: Place | null = null
  private second: 'terminal' | 'recorder' | null = null
  private review = -1
  private confirming = false

  private evidence() {
    const records: Page[] = []
    if (this.scanned) records.push(view('Panel scan', this.powered ? 'Emergency bus restored · 28 V' : 'Emergency bus offline',
      'The return lead was pulled clean out of its socket. A separate reserve kept the cargo circuit alive.'))
    if (this.log) records.push(...log)
    if (this.recorder) records.push(...recorder)
    if (this.sampled) records.push(scan)
    if (this.choice) records.push(outcome[this.choice])
    return records
  }

  get records() {
    const pages = this.evidence()
    if (this.complete && this.choice) pages.push(ending[this.choice])
    return pages
  }

  private helm() {
    const records = this.evidence()
    if (this.confirming) return view('Replay investigation', 'Clear this case and reset VESPER?',
      'Your current findings stay in the journal. The investigation starts over.', 'Cancel', 'Restart')
    if (this.review >= 0) return { ...records[this.review]!, actions: this.review + 1 < records.length ? ['Next', 'Close'] : ['Close'] }
    if (this.complete && this.choice) return { ...ending[this.choice], actions: ['Review', 'Replay'] }
    if (!records.length) return view('The Silent Freighter', 'Fiction · VESPER · No evidence aboard',
      'An unanswered distress call above Saturn’s rings. The receiver can pick it up again.')
    const status = this.choice ? outcome[this.choice].readout : this.sampled ? scan.readout
      : this.powered ? 'Emergency bus online · Cargo still drawing 18 kW' : 'Emergency bus offline · Repair unfinished'
    const tip = ['Panel scan', this.log && 'Captain’s log', this.recorder && 'Flight recorder', this.sampled && 'Cargo scan',
      this.choice ? 'Decision ready to file' : 'Case open · Return at any time'].filter(Boolean).join(' · ')
    return view('VESPER · Evidence', status, tip, ...(this.choice ? ['File evidence', 'Review'] : ['Review']))
  }

  private hint() {
    if (!this.powered) return this.open ? 'At the left panel, 4 m in, follow the two short flashes and one long flash. Reconnect the matching return.'
      : 'Enter the breach on tether. The failed panel is on the left, 4 m in. Scan it and open the cover.'
    if (this.choice) return 'Return through the breach to Asteria. Review the evidence at the helm. You can still collect missing records.'
    if (!this.log) return 'Read the terminal on the right, 9 m inside the breach.'
    if (!this.recorder) return 'Recover the flight recorder on the left, 13 m inside the breach.'
    return 'Follow the cargo feed straight in. Approach the object in the middle of the hold, 24 m from the breach.'
  }

  private wreck(place: Place, z: number): Page {
    if (place === 'panel') return this.powered ? view('Emergency panel', '28 V · Lights on · Terminal online',
      this.choice ? outcome[this.choice].readout : 'The corridor lights come up. The reserve meter is still climbing. CARGO · 18 kW.') : this.circuit.page()
    if (place === 'terminal' || place === 'recorder') {
      const terminal = place === 'terminal'
      const title = terminal ? 'Bridge terminal' : 'Flight recorder'
      if (!this.powered) return view(title, 'Emergency bus offline', 'A dead cable runs back toward the breach. The cargo line beside it is warm.')
      if (terminal ? !this.log : !this.recorder) return terminal
        ? view(title, 'Online · Two private entries · Last load at 02:20 was 18 kW', 'Six crew badges are still signed in. All six are in the hold.', 'Read log')
        : view(title, 'Latch powered · Two voices recovered', 'Someone has scratched a child’s height marks into the casing. They go all the way up.', 'Take recorder')
      const second = this.second === place
      return { ...(terminal ? log : recorder)[second ? 1 : 0]!, actions: [second ? 'First entry' : 'Next entry'] }
    }
    if (place === 'object') {
      if (this.choice) return outcome[this.choice]
      if (!this.powered) return view('Cargo hold', 'Reserve feed live · Controls offline', 'Something moves in time with your pulse. The control line runs back to the breach.')
      if (!this.sampled) return view('Unlisted cargo', 'Reserve feed · 18 kW · No crew in sight', 'Your suit registers a second heartbeat. You hold your breath. It holds its breath too.', 'Scan object')
      return { ...scan, actions: ['Isolate', 'Sustain'] }
    }
    const route = z >= 0 ? 'Breach · Asteria behind you' : 'Breach ' + Math.round(-z) + ' m toward Asteria'
    return view(z <= -16 ? 'VESPER · Cargo hold' : 'VESPER · Passage', route,
      this.choice ? outcome[this.choice].readout : !this.powered ? 'A trail of loose tools hangs in the dark. A warm cable runs past a dead panel on the left.'
        : 'A terminal glows on the right. Beyond the recorder a line marked CARGO runs into the hold.')
  }

  page(p: Vector3 | null): Page {
    const place = station(p)
    if (this.guide === place) return view('VESPER · Guide', p ? 'Exit toward Asteria · Follow your tether' : 'Saturn · VESPER',
      this.hint(), 'Back')
    const page = p ? this.wreck(place, p.z) : this.helm()
    if (!p && (this.complete || this.review >= 0)) return page
    return { ...page, actions: [...page.actions, 'Guide'] }
  }

  use(key: string, p: Vector3 | null) {
    if (!this.page(p).actions.includes(key)) return
    const place = station(p)
    if (p) this.review = -1
    this.guide = key === 'Guide' ? place : null
    if (key === 'Guide' || key === 'Back') return
    if (place === 'panel') this.circuit.use(key)
    if (key === 'Read log') this.log = true
    if (key === 'Take recorder') this.recorder = true
    if (place === 'terminal' || place === 'recorder') this.second = key === 'Next entry' ? place : null
    if (key === 'Scan object') this.sampled = true
    if (key === 'Isolate' || key === 'Sustain') this.choice = key === 'Isolate' ? 'isolate' : 'sustain'
    if (key === 'Review') this.review = 0
    if (key === 'Next') this.review++
    if (key === 'Close') this.review = -1
    if (key === 'File evidence') this.complete = true
    if (key === 'Replay' || key === 'Cancel') this.confirming = key === 'Replay'
    if (key === 'Restart') this.restore(new Investigation().save())
  }

  save() {
    return { circuit: this.circuit.save(), log: this.log, recorder: this.recorder, sampled: this.sampled, choice: this.choice, complete: this.complete }
  }

  restore(data: ReturnType<Investigation['save']>): boolean {
    if (!data || typeof data !== 'object') return false
    const { circuit, log, recorder, sampled, choice, complete } = data
    if (![log, recorder, sampled, complete].every(value => typeof value === 'boolean')
      || choice !== null && choice !== 'isolate' && choice !== 'sustain'
      || (log || recorder || sampled) && circuit !== 'powered'
      || choice && !sampled || complete && !choice) return false
    if (!this.circuit.restore(circuit)) return false
    this.log = log
    this.recorder = recorder
    this.sampled = sampled
    this.choice = choice
    this.complete = complete
    this.guide = this.second = null
    this.review = -1
    this.confirming = false
    return true
  }
}
