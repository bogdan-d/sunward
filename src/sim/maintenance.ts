import { Circuit } from './investigation.ts'

type Fault = 'shields' | 'cooling'
type Place = 'Engineering' | 'Rack' | 'Panel'
type Tool = 'Cutter' | 'Welder' | 'Spare'
type Page = ReturnType<Circuit['page']>

function view(title: string, readout: string, tip: string, ...actions: string[]): Page {
  return { title, readout, tip, actions }
}

const steps = {
  jammed: { tool: 'Cutter', action: 'Cut latch', readout: 'Access door jammed' },
  cut: { tool: 'Welder', action: 'Weld fitting', readout: 'Door open · Cracked fitting' },
  welded: { tool: 'Spare', action: 'Fit spare', readout: 'Fitting sealed · Socket empty' },
  fitted: { tool: null, action: 'Test circuit', readout: 'Spare seated · Test required' },
} as const

/** Reconnecting the diagnostic circuit powers the outside panel. Only a load test clears the fault. */
export class Maintenance {
  readonly circuit = new Circuit()
  fault: Fault | null = null
  tool: Tool | null = null
  private stage: keyof typeof steps = 'jammed'

  get cut() { return this.stage !== 'jammed' }
  get welded() { return this.stage === 'welded' || this.fitted }
  get fitted() { return this.stage === 'fitted' }
  get status() { return this.fault === 'shields' ? 'Shields offline' : this.fault ? 'Active cooling offline' : 'No faults' }

  fail(fault: Fault) {
    if (!this.fault) this.fault = fault
  }

  stow() { this.tool = null }

  service() {
    this.fault = null
    this.circuit.restore('idle')
    this.stage = 'jammed'
    this.stow()
  }

  page(place: Place): Page {
    const step = steps[this.stage]
    if (place === 'Engineering') {
      if (!this.fault) return view('Engineering', this.status,
        'A drill takes one system offline until you repair it. Start in a safe orbit.', 'Shield drill', 'Cooling drill')
      if (!this.circuit.powered) return { ...this.circuit.page(), title: this.status }
      return view(this.status, 'Diagnostic bus online · ' + step.readout,
        'Coast above 30 km. Outside, face the hatch. The rack is on your right and the panel on your left. Or dock for repairs.')
    }

    const title = place === 'Rack' ? 'Tool rack' : 'Service panel'
    if (!this.fault) return view(title, this.status, 'Run a repair drill in Engineering.')
    if (!this.circuit.powered) return view(title, this.status, 'Reconnect the diagnostic circuit in Engineering first.')
    if (place === 'Rack') {
      if (!step.tool) return view(title, step.readout, 'Test the circuit at the service panel.')
      if (this.tool) return view(title, this.tool + ' in hand', this.tool === step.tool
        ? 'Carry it across the hatch to the service panel.' : 'Stow it and take the ' + step.tool.toLowerCase() + '.', 'Stow tool')
      return view(title, step.readout, 'Take the ' + step.tool.toLowerCase() + ' to the service panel across the hatch.',
        'Take cutter', 'Take welder', 'Take spare')
    }
    if (!step.tool) return view(this.status, step.readout, 'Check the replacement under load.', step.action)
    if (step.tool === this.tool) return view(this.status, step.readout, this.tool + ' aligned with the panel.', step.action, 'Stow tool')
    return view(this.status, step.readout, 'Bring the ' + step.tool.toLowerCase() + ' from the rack across the hatch.',
      ...(this.tool ? ['Stow tool'] : []))
  }

  use(key: string, place: Place) {
    if (key === 'Stow tool') return this.stow()
    if (!this.page(place).actions.includes(key)) return
    switch (key) {
      case 'Shield drill': this.fail('shields'); break
      case 'Cooling drill': this.fail('cooling'); break
      case 'Take cutter': this.tool = 'Cutter'; break
      case 'Take welder': this.tool = 'Welder'; break
      case 'Take spare': this.tool = 'Spare'; break
      case 'Cut latch': this.stage = 'cut'; break
      case 'Weld fitting': this.stage = 'welded'; break
      case 'Fit spare': this.stage = 'fitted'; this.stow(); break
      case 'Test circuit': this.service(); break
      default: this.circuit.use(key)
    }
  }

  save() {
    if (this.fault) return { fault: this.fault, circuit: this.circuit.save(), stage: this.stage }
  }

  restore(data: NonNullable<ReturnType<Maintenance['save']>>) {
    if (!data || typeof data !== 'object') return false
    const { fault, circuit, stage } = data
    if (fault !== 'shields' && fault !== 'cooling' || typeof stage !== 'string' || !Object.hasOwn(steps, stage)
      || circuit !== 'powered' && stage !== 'jammed' || !this.circuit.restore(circuit)) return false
    this.fault = fault
    this.stage = stage
    this.stow()
    return true
  }
}
