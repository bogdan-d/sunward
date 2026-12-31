const crew = {
  engineer: 'Jo · Engineering', fuel: 'Ren · Fuel depot', stores: 'Val · Crew quarters',
  science: 'Sam · Research lab', watch: 'Nia · Lounge',
}
type Post = keyof typeof crew

const dock = ['fire', 'breaker', 'isolated', 'coolant', 'three', 'four', 'five', 'vented', 'start'] as const
const wheel = ['leak', 'patch', 'course', 'mirror', 'vector', 'reverse', 'armed', 'safe', 'evac'] as const
type Phase = typeof dock[number] | typeof wheel[number]

function view(readout: string, tip: string, choices: Record<string, () => void> = {}) {
  return { readout, tip, choices }
}

/** The ship owns the deadline. Only a deliberate action advances the story. */
export class LastWatch {
  private phase: Phase = 'fire'
  private lamp = false
  private readonly away = new Set<Post>()

  get power() { return !dock.some(step => step === this.phase) }
  get patched() { return this.lamp }
  get burning() { return this.phase === 'fire' || this.phase === 'breaker' || this.phase === 'isolated' }
  get leaking() { return this.phase === 'leak' || this.phase === 'patch' }
  get safe() { return this.phase === 'safe' }
  get evacuating() { return this.phase === 'evac' }
  get saved() { return this.away.size }
  get evacuated() { return this.saved === 5 }
  departed(id: Post) { return this.away.has(id) }

  get objective() {
    switch (this.phase) {
      case 'fire':
      case 'breaker':
      case 'isolated': return 'Docks · Jo on right · Stop fire'
      case 'coolant':
      case 'three':
      case 'four':
      case 'five':
      case 'vented': return 'Docks · Ren on left · Prime coolant'
      case 'start': return 'Docks · Jo · Start auxiliary power'
      case 'leak': return 'Lift to habitat · Quarters left · Seal leak'
      case 'patch': return 'Quarters · Val · Fit patch'
      case 'course':
      case 'mirror': return 'Lab for orbit fix or lounge to evacuate'
      case 'vector':
      case 'reverse':
      case 'armed': return 'Lounge · Nia · Burn or evacuate'
      case 'safe': return 'Faraday safe · All five accounted for'
      case 'evac': {
        if (this.evacuated) return 'All 5 aboard · Return to helm and undock'
        const next = !this.departed('stores') ? 'Quarters · Val' : !this.departed('science') ? 'Lab · Sam'
          : !this.departed('watch') ? 'Lounge · Nia' : !this.departed('fuel') ? 'Docks · Ren' : 'Docks · Jo'
        return `${this.saved}/5 aboard · ${next}`
      }
    }
  }

  private evacuation(id: Post) {
    if (this.evacuated) return view('All five aboard Asteria', 'Head through the docking spine to Asteria. Cycle in, return to the helm and undock.')
    if (this.departed(id)) return view('Post clear', this.objective)
    const count = `${this.saved}/5 aboard Asteria`
    const send = () => { this.away.add(id) }
    switch (id) {
      case 'stores': return view(count, this.lamp
        ? 'Val blinks the lamp five times. “She’ll know we made it out. I taught her a code for changing ships.”'
        : 'Val folds a star chart into a pocket. Five little handprints mark the edge. “We’ll need your radio.”', { 'Send Val aboard': send })
      case 'science': return view(count, 'Sam turns the telescope on its side. “One last look.” The entire eyepiece is a single curl of white cloud.', { 'Send Sam aboard': send })
      case 'watch': return this.departed('stores') && this.departed('science')
        ? view(count, this.lamp
          ? 'Callisto answers with six flashes. “Val’s girl can count. That last one’s for you.” Nia holds the lift for you.'
          : '“Wheel clear.” Nia slips the brass plate off the rail. “Faraday. Laid down in orbit.” She holds the lift for you.', { 'Send Nia aboard': send })
        : view(count, '“I’ll sweep the wheel. Come back for me when it’s clear.” ' + this.objective)
      case 'fuel': return view(count, 'Ren closes the propellant valves one by one. On the last one he hangs a little red tag. “Back in five.”', { 'Send Ren aboard': send })
      case 'engineer': return view(count, 'Jo clips the lift onto its own battery. She holds out a hand to show you. It’s stopped shaking.', { 'Send Jo aboard': send })
    }
  }

  private panel(id: Post) {
    const go = (phase: Phase) => () => { this.phase = phase }
    const phase = this.phase
    if (this.safe) return view('Five safe · Channel open', this.lamp
      ? 'Five flashes go out. Six come back from Callisto. Val laughs into the open mic. “She counted your ship.”'
      : 'The roar fades. Val is already unwinding a wire from the bunk lights. “Pass me that switch. I owe someone a signal.”')
    if (this.evacuating) return this.evacuation(id)
    if (id === 'engineer') {
      switch (phase) {
        case 'fire':
        case 'breaker': return view(phase === 'fire' ? 'Cable fire · Cabinet still live' : 'Trip blocked · Fire still live',
          phase === 'fire' ? 'Soot streaks Jo’s sleeve. “I stopped both pumps. One pump line is still drawing current. Cut it before we flood the cabinet.”'
            : '“Zero amps means it’s already dead. Cut the pump line that’s drawing power. Keep the air fans running.”',
          { 'Pump A · 0 A': go('breaker'), 'Fans · 8 A': go('breaker'), 'Pump B · 8 A': go('isolated') })
        case 'isolated': return view('Cabinet dead · Fire spreading', 'Jo seals the cover. “My hands are shaking. You pull the foam ring.”', { 'Flood with foam': go('coolant') })
        case 'start': return view('Fire out · Coolant circulating', 'A relay clicks under your palm. “Bring the lights up. I need to see who’s still on the wheel.”', { 'Start auxiliary': go('leak') })
      }
      return this.power ? view('Auxiliary online · Lift running', this.leaking
        ? '“Three voices on the wheel. Val’s losing air in crew quarters. Take the lift past the docks.”' : this.objective)
        : view('Fire out · Backup pump dry', '“Ren has a hand primer across the docks. Get coolant through it and come back.”')
    }
    if (id === 'fuel') {
      switch (phase) {
        case 'coolant':
        case 'vented': return view(phase === 'coolant' ? 'Backup loop · 0 of 7 litres' : 'Overfill · Relief valve drained loop',
          '“Seven litres exactly. Each bottle empties in one go. Pick two.” Ren braces both boots against the tank.',
          { 'Pour 3 L': go('three'), 'Pour 5 L': go('five'), 'Pour 4 L': go('four') })
        case 'three': return view('Backup loop · 3 of 7 litres', '“Four more and I can start the pump.”', { 'Pour 5 L': go('vented'), 'Pour 4 L': go('start') })
        case 'four': return view('Backup loop · 4 of 7 litres', '“Three more and I can start the pump.”', { 'Pour 3 L': go('start'), 'Pour 5 L': go('vented') })
        case 'five': return view('Backup loop · 5 of 7 litres', '“No two-litre bottle. Drain it back to the tank and try the other pair.”', { 'Drain loop': go('coolant') })
        case 'start': return view('7 L · Coolant circulating', 'Jo gives you a thumbs-up across the docks. Start auxiliary power there.')
      }
      return this.power ? view('Backup loop holding', this.objective)
        : view('Smoke in the ducts', '“Jo’s still in there. Engineering, across the docks. Get that cabinet cold before we move any fuel.”')
    }
    if (!this.power) return view('Emergency lighting only', this.objective)
    if (this.leaking) {
      if (id === 'stores') return phase === 'patch'
        ? view('Bunk pressure falling · Patch ready', 'The hiss rises to a scream. Val pins the lamp cable flat so you can seal the split around it.', { 'Seal with patch': () => { this.lamp = true; this.phase = 'course' } })
        : view('Bunks losing air · Compartment empty', '“The shutter cuts our lamp cable. My girl on Callisto counts five flashes every night. One per crew. Sam has a patch in the lab.”',
          { 'Drop shutter now': go('course') })
      if (id === 'science') return phase === 'leak'
        ? view('Pressure kit · One patch', '“This saves the lamp by the bunks. Val flashes it five times for her daughter on Callisto every night. Once for each of us.”', { 'Take patch': go('patch') })
        : view('Patch in hand', 'Cross the lounge to Val in crew quarters. The adhesive sets on contact.')
      return view('Decompression · Crew quarters', '“We can still climb or get everyone to Asteria. First, seal the bunks. Val’s to the left as you come out of the lift.”')
    }
    if (id === 'stores') return view('Pressure steady · Five alive', this.lamp
      ? '“Five flashes means everyone’s safe. I’ve got my finger on the key.” ' + this.objective
      : 'The shutter bites through the copper. Val listens until the whistling stops. “I can explain it to her later. Let’s make sure I get to.”')
    if (id === 'science') {
      if (phase === 'course' || phase === 'mirror') return view('Star tracker · Pan right 4 marks',
        phase === 'course' ? '“The impact cracked our lens. One dot is a scratch, one a reflection. A real star shifts left as far as we pan right.”'
          : '“A scratch stays still. A reflection moves with the lens. Track the dot that moved four marks left.”',
        { 'Lock · 6 to 6': go('mirror'), 'Lock · 6 to 2': go('vector'), 'Lock · 6 to 10': go('mirror') })
      return view('Star lock · Nose toward Jupiter', 'Sam turns the plot upside down. “We’re diving nose first. Make sure Nia sees this before she fires.”')
    }
    const abandon = go('evac')
    switch (phase) {
      case 'course':
      case 'mirror': return view('Pressure steady · No star lock', '“The lab can get us a fix for a burn. Or give the order and I’ll cut engine power for evacuation. No going back.”', { 'Abandon Faraday': abandon })
      case 'vector':
      case 'reverse': return view('Nose toward Jupiter · Arrest dive', phase === 'vector'
        ? '“Pick a nozzle. We need a push away from Jupiter. Thrust acts opposite the exhaust. Evacuation rules out a burn.”'
        : '“Exhaust out the tail drives us deeper. We need a push toward the tail. Or we abandon ship for good.”',
        { 'Exhaust from tail': go('reverse'), 'Exhaust from nose': go('armed'), 'Abandon Faraday': abandon })
      case 'armed': return view('Burn armed · Predicted orbit clear', '“Last call.” The cloud tops turn the room the colour of tea. “I can still send everyone to your ship. Once we light it, we ride it.”',
        { 'Fire engines': go('safe'), 'Abandon Faraday': abandon })
      default: return view('Standing by', this.objective)
    }
  }

  page(id: Post) {
    const { readout, tip, choices } = this.panel(id)
    return { title: crew[id], readout, tip, actions: Object.keys(choices) }
  }

  use(id: Post, key: string) {
    if (!Object.hasOwn(crew, id)) return
    const { choices } = this.panel(id)
    if (Object.hasOwn(choices, key)) choices[key]!()
  }

  save() { return { phase: this.phase, lamp: this.lamp, away: [...this.away] } }

  restore(raw: unknown) {
    if (!raw || typeof raw !== 'object') return false
    const { phase, lamp, away } = raw as ReturnType<LastWatch['save']>
    if (![...dock, ...wheel].includes(phase) || typeof lamp !== 'boolean' || !Array.isArray(away) || away.length > 5 ||
      [...away].some(id => typeof id !== 'string' || !Object.hasOwn(crew, id)) || new Set(away).size !== away.length ||
      (away.length && phase !== 'evac') || (away.includes('watch') && (!away.includes('science') || !away.includes('stores'))) ||
      (lamp && (dock.some(step => step === phase) || phase === 'leak' || phase === 'patch'))) return false
    this.phase = phase
    this.lamp = lamp
    this.away.clear()
    for (const id of away) this.away.add(id)
    return true
  }
}
