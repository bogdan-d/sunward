import type { App } from '../app.ts'
import type { Body, BodyId } from '../data/bodies.ts'
import { LOOKS, colorOf } from '../data/looks.ts'
import { DENSITY, EARTH_GM, SOLAR_GM, PRESETS, axialTilt, collapsedSun, direction, guest, horizon, isHole, massLabel, openLongitude, orbitAround, planetOrRock, relativeVelocity, templateOf, type Change } from '../sim/experiment.ts'
import { escapeSpeed, impactAngle, planImpact, type previousImpact, type PlannedImpact } from '../sim/impact-plan.ts'
import { AIM_POINTS, impactChart, predictionText } from './impact-chart.ts'
import { AU } from '../sim/world.ts'
import { GEARS } from '../sim/clock.ts'
import { GRAVITY } from '../sim/relativity.ts'
import { defaults, SCENARIOS, YEAR, type Scenario } from '../sim/scenarios.ts'
import { initialTemperature, starTemperature } from '../sim/thermal.ts'
import { adjustEnvironment, dryPressure, environmentFor } from '../sim/environment.ts'
import { h, number } from './dom.ts'
import { saved } from './saved.ts'
import { ageLabel, phase, trackFor, type StellarTrack } from '../sim/stellar.ts'
import { stellarActions } from './stellar.ts'

const button = (text: string, click: () => void, cls = '') => h('button', { type: 'button', class: cls, on: { click } }, text)
const decimal = (value: number, precision = 10) => Number.isFinite(value) ? String(+value.toPrecision(precision)) : ''
function field(value: number, min: number, max: number) {
  return h('input', { type: 'number', step: 'any', required: true, min: String(min), max: String(max), value: decimal(value) })
}
function choice<T extends string>(labels: readonly (readonly [T, string])[], value?: T) {
  return h('select', {}, ...labels.map(([key, text]) => h('option', { value: key, selected: key === value }, text)))
}
const row = (title: string, input: HTMLInputElement | HTMLSelectElement, unit?: string | HTMLSelectElement) => {
  input.setAttribute('aria-label', title)
  return h('div', { class: 'measure' }, h('span', {}, title), input, typeof unit === 'string' ? h('small', {}, unit) : unit ?? null)
}
const help = (text: string) => h('p', { class: 'explain' }, text)

function disc(id: BodyId) {
  const map = LOOKS[id]?.map
  const style = `--tone:${colorOf(id)}` + (map ? `;--surface:url("${import.meta.env.BASE_URL}textures/lo/${map}.avif")` : '')
  return h('i', { class: LOOKS[id]?.shader ?? '', style })
}

/** The catalogue stays a single press away from a throw. Only precise work needs a form. */
export function experiment(app: App) {
  const { world } = app
  const sheet = h('div', { class: 'sheet experiment', attr: { popover: 'auto', id: 'experiment', 'aria-label': 'Experiment' } })
  const close = () => sheet.hidePopover()
  const run = (change: Change) => { close(); app.apply(change) }
  const aim = (object: Body, tool: App['tool'] = 'add') => { close(); void app.aim(object, tool) }
  const worlds = (except?: BodyId) => world.states.filter((s) => s.exists && s.body.id !== except).map(({ body: b }) => [b.id, b.name] as const)
  let target: BodyId

  function tabs(change: boolean | 'saved' | 'scenarios') {
    const add = button('Add an object', catalogue)
    const alter = button('Change a world', () => edit(target))
    const presets = button('Scenarios', scenarios)
    const library = button('Saved', () => show(tabs('saved'), saved(app, close)))
    ;(change === 'saved' ? library : change === 'scenarios' ? presets : change ? alter : add).setAttribute('aria-current', 'true')
    alter.disabled = worlds().length === 0
    return h('div', { class: 'modes' }, add, alter, presets, library, button('×', close, 'close'))
  }

  function show(...items: HTMLElement[]) {
    if (app.history && !app.history.live && !items.some((item) => item.matches('.saved, .scenarios')))
      items.push(help('Editing this moment starts a new run. The original stays available in Timeline.'))
    sheet.replaceChildren(...items)
    sheet.scrollTop = 0
    sheet.querySelector('.close')?.setAttribute('aria-label', 'Close experiment')
  }

  function scenarios() {
    const list = h('ul', { class: 'scenarios' })
    for (const preset of SCENARIOS) {
      const open = button('', () => setup(preset))
      open.setAttribute('aria-label', preset.name)
      open.append(disc(preset.icon), h('span', {}, preset.name), h('small', {}, GEARS[preset.gear]!.name.toLowerCase()))
      list.append(h('li', {}, open))
    }
    show(tabs('scenarios'), help('Choose a starting point, then adjust the setup. The suggested speeds are optional.'), list)
  }

  function setup(preset: Scenario, reset = false) {
    const current = app.scenario
    const values = !reset && current?.preset === preset && YEAR.options.includes(current.values[0]!) ? current.values : defaults(preset)
    const parameters = [YEAR, ...preset.parameters]
    const inputs = parameters.map((p, i) => choice(p.options.map((x) => [String(x), String(x)] as const), String(values[i])))
    const launch = () => {
      close()
      void app.startScenario(preset, inputs.map((input) => Number(input.value)))
    }
    const warning = help('')
    const controls = form('Start scenario', launch,
      ...inputs.map((input, i) => row(parameters[i]!.label, input, parameters[i]!.unit)),
      help(`Starts on 1 January at 12:00 UTC. Try ${GEARS[preset.gear]!.name.toLowerCase()}. Your current speed and pause setting stay in place.`),
      warning)
    if (app.history) {
      const update = () => {
        const keep = app.canCompare(Number(inputs[0]!.value))
        controls.querySelector('button')!.textContent = keep ? 'Start as a new run' : 'Replace experiment and start'
        warning.textContent = keep ? 'Same start date. All previous runs stay available in Timeline.'
          : 'A different start date replaces all open runs. Save first to keep them.'
      }
      inputs[0]!.onchange = update
      update()
    } else warning.hidden = true
    controls.className = 'scenarios'
    show(h('div', { class: 'subject' }, button('‹ Scenarios', scenarios), disc(preset.icon), h('strong', {}, preset.name)),
      help(preset.description), controls, button('Reset to defaults', () => setup(preset, true), 'hand'))
  }

  function catalogue() {
    const list = h('ul', { class: 'catalogue' })
    let full = false
    for (const preset of PRESETS) {
      const object = guest(world, preset)
      if (!object) { full = true; continue }
      const setup = button('', () => properties(object, true), 'object')
      setup.append(disc(preset.template), h('span', {}, preset.name))
      setup.title = 'Set up ' + preset.name.toLowerCase()
      const quick = preset.name === 'Custom object' ? button('Set up', () => properties(object, true)) : button('Throw', () => aim(object))
      quick.setAttribute('aria-label', `${quick.textContent} ${preset.name.toLowerCase()}`)
      list.append(h('li', {}, setup, quick))
    }
    const model = choice(GRAVITY.map(g => [g, g] as const), world.sandbox?.gravity)
    model.onchange = () => run({ kind: 'gravity', model: GRAVITY[model.selectedIndex]! })
    const last = app.impactRetry
    const options = h('div', { class: 'launch-options' },
      !full && world.states.some(s => s.exists && planetOrRock(s.body)) && button('Plan impact', () => planner(), 'hand'),
      !!last && button('Repeat impact', () => planner(last.object, last), 'hand'))
    show(tabs(false), options, help(full ? 'Remove an added object to make room for more.' : 'Pick a name to set its properties and orbit, or throw it by hand.'), list,
      row('Gravity', model), help('Relativistic adds orbital precession. Fine Newtonian uses the same smaller steps for comparison. Both take more processing time.'))
  }

  function planner(custom?: Body, retry?: ReturnType<typeof previousImpact>, back = catalogue) {
    const bodies = retry ? [retry.target] : world.states.filter(s => s.exists && planetOrRock(s.body)).map(s => s.body)
    const options = custom ? [custom] : PRESETS.map(p => guest(world, p)).filter((b): b is Body => !!b && planetOrRock(b))
    if (!options.length || !bodies.length) return catalogue()
    const selected = bodies.find(b => b.id === target) ?? bodies.find(b => b.id === 'earth') ?? bodies[0]!
    const host = choice(bodies.map(b => [b.id, b.name] as const), selected.id)
    const source = choice(options.map((b, i) => [String(i), b.name] as const), String(options.findIndex(b => templateOf(b) === 'moon')))
    const projectile = () => options[source.selectedIndex]!, goal = () => bodies[host.selectedIndex]!
    const contact = () => projectile().radius + goal().radius
    const speed = field(0, .001, 1000), angle = field(0, -89.9, 89.9), offset = field(0, -1, 1)
    const slider = h('input', { type: 'range', min: '-150', max: '150', step: '.1', attr: { 'aria-label': 'Adjust offset' } })
    const chart = h('canvas', { width: 656, height: 276, attr: { 'aria-hidden': 'true' } })
    const report = h('output', { attr: { 'aria-live': 'polite' } }), details = help('')
    let shot: PlannedImpact | undefined
    const submit = h('button', { type: 'submit', class: 'commit' }, retry ? 'Launch as a new run' : 'Launch')
    const refresh = () => {
      const a = goal(), b = projectile(), r = contact(), d = offset.valueAsNumber
      if (Number.isFinite(d)) slider.value = String(100 * d / r)
      const miss = Math.abs(d) > r
      angle.disabled = miss
      angle.required = !miss
      angle.placeholder = miss ? 'Flyby' : ''
      if (miss) angle.value = ''
      slider.setAttribute('aria-valuetext', Number.isFinite(d) ? number(d) + ' km' : 'Set an offset')
      shot = speed.validity.valid && offset.validity.valid && angle.validity.valid
        ? planImpact(a, b, speed.valueAsNumber, d, app.throwDirection) : undefined
      submit.disabled = !shot
      const ink = chart.getContext('2d')!
      ink.clearRect(0, 0, chart.width, chart.height)
      if (shot) impactChart(ink, chart.width, chart.height, a, b, shot)
      report.textContent = shot ? predictionText(shot) : !speed.validity.valid ? 'Choose a speed from 0.001 to 1,000 km/s.'
        : !offset.validity.valid ? 'Set the offset within three contact distances.'
        : !angle.validity.valid || Math.abs(Math.abs(d) - r) < 1e-8 * r ? 'Aim below 90° or leave a small gap.'
        : 'Increase the speed for an inbound approach at this angle.'
      details.textContent = 'Mutual escape speed ' + number(escapeSpeed(a, b)) + ' km/s. Offset past ±' + number(r) + ' km for a miss. Other bodies can change this estimate.'
    }
    const setOffset = (km: number) => {
      offset.value = decimal(km)
      angle.value = decimal(impactAngle(km, contact()), 6)
      refresh()
    }
    const reset = () => {
      offset.min = String(-3 * contact())
      offset.max = String(3 * contact())
      speed.value = decimal(retry?.plan.speed ?? Math.max(.1, +(1.35 * escapeSpeed(goal(), projectile())).toPrecision(4)))
      setOffset(retry?.plan.offset ?? 0)
    }
    host.onchange = source.onchange = reset
    speed.oninput = refresh
    angle.oninput = () => {
      offset.value = decimal(contact() * Math.sin(angle.valueAsNumber * Math.PI / 180))
      refresh()
    }
    offset.oninput = () => { angle.value = decimal(impactAngle(offset.valueAsNumber, contact()), 6); refresh() }
    slider.oninput = () => setOffset(slider.valueAsNumber * contact() / 100)
    const quick = h('div', { class: 'impact-presets' }, ...AIM_POINTS.map(([label, f]) => button(label, () => setOffset(f * contact()))))
    const controls = h('form', { class: 'impact-plan' },
      custom ? null : row('Projectile', source), retry ? null : row('Target', host),
      chart, report, quick, slider, row('Relative speed', speed, 'km/s'), row('Impact angle', angle, '°'), row('Offset', offset, 'km'),
      details, !!retry && help('Start again from the same instant. Compare both runs in Timeline.'), submit)
    controls.onsubmit = e => {
      e.preventDefault()
      if (shot && app.launchImpact(projectile(), shot, retry)) close()
    }
    reset()
    const title = retry ? custom!.name + ' → ' + retry.target.name : custom ? 'Aim ' + custom.name : 'Plan impact'
    show(h('div', { class: 'subject' }, button('‹ Back', back), h('strong', {}, title), button('×', close, 'close')), controls)
  }

  function edit(id: BodyId) {
    target = id
    const here = world.get(id).body, selected = choice(worlds(), id)
    selected.onchange = () => edit(selected.value as BodyId)
    const copy = guest(world, here)
    const hole = id === 'sun' && collapsedSun(world)
    const star = trackFor(here)
    const motion = relativeVelocity(world, here)
    const stop = button('Stop orbital motion', () => {
      app.holdSample()
      run({ kind: 'push', id, delta: relativeVelocity(world, here).negate() })
    })
    stop.disabled = !motion.lengthSq()
    const actions = h('div', { class: 'tools' },
      button('Edit properties', () => properties(here, false)),
      star ? button('Stellar evolution', () => evolution(here, star)) : null,
      button('Move', () => position(here, false)),
      button('Push', () => push(here)), stop,
      copy && button('Duplicate', () => properties(copy, true)),
      hole && button('Make a black hole', () => show(tabs(true), title(here, () => edit(id)), help('Replace the Sun with a black hole of the same mass, position and velocity. Sunlight will disappear.'),
        button('Replace the Sun', () => run({ kind: 'collapse', id: 'sun', object: hole }), 'commit'))),
      button('Remove', () => show(tabs(true), title(here, () => edit(id)), help('Remove this body and let everything else keep moving under gravity?'),
        button(`Remove ${here.name}`, () => run({ kind: 'remove', id }), 'commit'))),
    )
    show(tabs(true), row('World', selected), help(`${massLabel(here.gm ?? 0)}  ·  ${number(motion.length())} km/s relative to ${origin(here)}`), actions)
  }

  function origin(b: Body) {
    const centre = world.get(b.parent ?? world.sandbox?.centreId ?? 'sun')
    return centre.exists ? centre.body.name : 'the original frame'
  }

  function evolution(b: Body, star: StellarTrack) {
    const actions = stellarActions(b, star, run)
    const tools = (rates: boolean) => h('div', { class: 'tools stellar' }, ...actions.filter((a) => (a.on !== undefined) === rates).map((a) => {
      const option = button(a.text, a.press)
      if (a.on) option.setAttribute('aria-current', 'true')
      return option
    }))
    const header = title(b, () => edit(b.id))
    const info = help(`${phase(star)} · ${ageLabel(star)}. Estimated main-sequence lifetime of ${ageLabel({ ...star, age: 1 })}.`)
    if (!actions.length) return show(header, info, help('This star has reached the end of the current model. Rewind to return to an earlier stage.'))
    show(header, info,
      help('Choose how fast this star ages while the simulation runs. Orbital speed stays unchanged.'), tools(true),
      help(`Each 10% step advances the star by about ${ageLabel({ ...star, age: 0.1 })}. Expansion can engulf nearby worlds.`), tools(false),
      help('Ages, stages and mass loss are estimates. Rewind to return to an earlier stage.'))
  }

  function title(b: Body, back: () => void) {
    return h('div', { class: 'subject' }, button('‹ Back', back), disc(templateOf(b)), h('strong', {}, b.name))
  }

  function form(text: string, apply: () => void, ...fields: HTMLElement[]) {
    const element = h('form', {}, ...fields, h('button', { class: 'commit', type: 'submit' }, text))
    element.onsubmit = (e) => { e.preventDefault(); apply() }
    return element
  }

  function properties(b: Body, adding: boolean) {
    const name = h('input', { type: 'text', value: b.name, maxLength: 24, required: true, pattern: '.*\\S.*' })
    const checkName = () => {
      const taken = worlds().some(([, other]) => other.toLowerCase() === name.value.trim().toLowerCase())
      name.setCustomValidity(taken ? 'Choose a name that is not already in use.' : '')
    }
    if (adding) { name.oninput = checkName; checkName() }
    const units = choice([['earth', 'Earths'], ['sun', 'Suns'], ['kg', 'kg']], (b.gm ?? 0) > SOLAR_GM / 100 ? 'sun' : (b.gm ?? 0) < 1 ? 'kg' : 'earth')
    units.setAttribute('aria-label', 'Mass unit')
    const unit = () => units.value === 'earth' ? EARTH_GM : units.value === 'sun' ? SOLAR_GM : 6.6743e-20
    let multiplier = unit()
    const mass = field((b.gm ?? 0) / multiplier, 0, SOLAR_GM * 1000 / multiplier)
    const radius = field(b.radius, 0.001, 1e9)
    const density = field(+(DENSITY * (b.gm ?? 0) / b.radius ** 3).toPrecision(5), 0, 1e36)
    // Keep the original value through unit changes and edits to unrelated fields.
    let massChanged = false
    const gm = () => massChanged ? mass.valueAsNumber * multiplier : b.gm ?? 0
    const hole = isHole(b)
    const recalculate = () => {
      if (hole) radius.value = decimal(horizon(gm()))
      density.value = decimal(DENSITY * gm() / radius.valueAsNumber ** 3, 5)
    }
    mass.oninput = () => { massChanged = true; recalculate() }
    radius.oninput = recalculate
    density.oninput = () => {
      massChanged = true
      mass.value = decimal(density.valueAsNumber * radius.valueAsNumber ** 3 / DENSITY / multiplier)
    }
    units.onchange = () => {
      const value = gm()
      multiplier = unit()
      mass.max = String(SOLAR_GM * 1000 / multiplier)
      if (hole) mass.min = String(0.001 / horizon(multiplier))
      mass.value = decimal(value / multiplier)
    }
    if (hole) {
      mass.min = String(0.001 / horizon(multiplier))
      radius.readOnly = true
      recalculate()
    }
    const period = world.orbit(b.id)?.period
    const spin = field((b.day ?? (period && Number.isFinite(period) ? period : 1)) * 24, -1e8, 1e8)
    const tilt = field(axialTilt(world, b), 0, 180)
    const start = initialTemperature(b)
    const heat = field(start ?? 0, 0, 1e9)
    if (start == null) { heat.value = ''; heat.placeholder = 'Automatic'; heat.required = false }
    else heat.value = decimal(start, 6)
    heat.defaultValue = heat.value
    const env = environmentFor(b)
    const pressure = env ? dryPressure(b, env) : 0
    const air = field(pressure, 0, Math.max(1000, pressure * 1.01))
    const carbon = field((env?.co2 ?? 0) * 100, 0, 100)
    const water = field((env?.water ?? 0) / 1000, 0, Math.max(100000, (env?.water ?? 0) / 990))
    for (const input of [air, carbon, water]) input.defaultValue = input.value
    const edited = (input: HTMLInputElement) => input.value === input.defaultValue ? undefined : input.valueAsNumber
    const material = h('input', { type: 'text', value: b.material ?? '', placeholder: 'Unchanged', maxLength: 32 })
    const save = () => {
      const changedSpin = spin.value !== spin.defaultValue || tilt.value !== tilt.defaultValue
      const values = {
        radius: hole ? horizon(gm()) : radius.valueAsNumber, gm: gm(),
        day: changedSpin ? spin.valueAsNumber / 24 : b.day, tilt: changedSpin ? tilt.valueAsNumber : b.tilt,
        material: material.value.trim() || b.material,
        ...(heat.value && heat.value !== heat.defaultValue ? { temperature: heat.valueAsNumber } : {}),
      }
      const changed = [air, carbon, water].some((input) => edited(input) != null)
      const environment = adjustEnvironment(b, values, { pressure: edited(air), co2: edited(carbon), water: edited(water) })
      if (adding) position({ ...b, ...values, environment, name: name.value.trim() }, true)
      else run({ kind: 'edit', id: b.id, values: changed ? { ...values, environment } : values })
    }
    spin.defaultValue = spin.value
    tilt.defaultValue = tilt.value
    const fields: HTMLElement[] = [row('Mass', mass, units), row('Radius', radius, 'km')]
    if (adding) fields.unshift(row('Name', name))
    if (hole) fields.push(help('The event horizon grows with mass. Orbits use Newtonian gravity.'))
    else fields.push(row('Density', density, 'g/cm³'), row('Rotation', spin, 'hours'), row('Axial tilt', tilt, '°'),
      help('Density changes mass at fixed radius. Use negative hours to reverse spin or zero to stop it.'),
      h('details', {}, h('summary', {}, 'Composition and temperature'), row('Composition', material), row('Temperature', heat, 'K'),
        help(starTemperature(b) != null ? 'Radius and temperature set the light and heat this star gives off.'
          : 'Temperature evolves with starlight. Ice, rock and iron affect how easily small bodies break apart.')))
    if (env) fields.push(h('details', {}, h('summary', {}, 'Atmosphere and water'),
      row('Dry pressure', air, 'bar'), row('CO₂ in dry air', carbon, '%'), row('Total water', water, 'm'),
      help('Water depth includes ice, oceans and vapour spread over the whole surface. Vapour adds to the dry pressure. Set both pressure and water to zero for a bare world.')))
    show(title(b, adding ? catalogue : () => edit(b.id)), form(adding ? 'Choose how to launch' : 'Apply changes', save, ...fields))
  }

  function position(b: Body, adding: boolean) {
    const other = worlds(b.id)
    const centre = world.sandbox?.centreId ?? 'sun'
    const ref = !app.wide && app.focus !== b.id ? app.focus : b.parent ?? centre
    const host = choice(other, ref)
    const modes = [['orbit', 'Circular orbit'], ['rest', 'At rest'], ['velocity', 'Set velocity']] as const
    const mode = choice(adding ? modes : [['keep', 'Keep velocity'], ...modes], adding ? 'orbit' : 'keep')
    const units = choice([['au', 'AU'], ['km', 'km']])
    units.setAttribute('aria-label', 'Distance unit')
    const range = field(1, 0, 1e12), angle = field(0, -360, 360), tilt = field(0, -180, 180)
    const latitude = field(0, -90, 90), speed = field(0, 0, 300000), heading = field(90, -360, 360), pitch = field(0, -90, 90)
    const hostId = () => host.value as BodyId
    const km = () => range.valueAsNumber * (units.value === 'au' ? AU : 1)
    const orbit = row('Inclination', tilt, '°'), lat = row('Latitude', latitude, '°')
    const vector = h('fieldset', {}, row('Speed', speed, 'km/s'), row('Heading', heading, '°'), row('Elevation', pitch, '°'))
    const summary = help('')
    function preview() {
      const circular = mode.value === 'orbit'
      orbit.hidden = tilt.disabled = !circular
      lat.hidden = latitude.disabled = circular
      vector.hidden = vector.disabled = mode.value !== 'velocity'
      const around = world.get(hostId()).body
      const clear = km() > b.radius + around.radius
      const massive = !circular || !!around.gm
      const at = direction(angle.valueAsNumber, circular ? 0 : latitude.valueAsNumber).multiplyScalar(km()).add(world.get(hostId()).position)
      const overlap = world.states.find((s) => s.exists && s.body.id !== b.id && s.position.distanceTo(at) <= s.body.radius + b.radius)
      range.setCustomValidity(!clear ? 'Choose a distance beyond both surfaces.' : !massive ? 'Choose a host with mass.' : '')
      summary.textContent = !clear ? 'The surfaces overlap. Increase the centre-to-centre distance.' : !massive ? 'Choose a host with mass.'
        : overlap ? `Immediate collision with ${overlap.body.name}. Change the longitude to avoid it.` : circular
        ? `${number(Math.sqrt(((around.gm ?? 0) + (b.gm ?? 0)) / km()))} km/s relative to ${around.name}. Other bodies can perturb this orbit.`
        : mode.value === 'keep' ? 'Only this body moves. Its current velocity stays the same.' : `Velocity relative to ${around.name}. Angles use the ecliptic plane.`
    }
    function chooseHost() {
      const around = world.get(hostId()).body
      units.value = around.id === 'sun' ? 'au' : 'km'
      range.value = units.value === 'au' ? '1.5' : decimal(Math.max(8 * around.radius, 3 * (b.radius + around.radius)))
      angle.value = String(openLongitude(world, around.id, b, km()))
      preview()
    }
    units.onchange = () => {
      range.value = decimal(range.valueAsNumber * (units.value === 'au' ? 1 / AU : AU))
      preview()
    }
    const go = () => {
      app.holdSample()
      const id = hostId()
      let at = direction(angle.valueAsNumber, latitude.valueAsNumber).multiplyScalar(km()).add(world.get(id).position)
      let velocity = world.velocity(id)
      if (mode.value === 'orbit') ({ at, velocity } = orbitAround(world, id, b, km(), angle.valueAsNumber, tilt.valueAsNumber))
      if (mode.value === 'velocity') velocity.addScaledVector(direction(heading.valueAsNumber, pitch.valueAsNumber), speed.valueAsNumber)
      if (adding) run({ kind: 'add', object: b, at, velocity })
      else run({ kind: 'move', id: b.id, at, velocity: mode.value === 'keep' ? undefined : velocity })
    }
    const hand = button(adding ? 'Throw by hand' : 'Move by hand', () => aim(b, adding ? 'add' : 'move'), 'hand')
    const headingRow = title(b, adding ? () => properties(b, true) : () => edit(b.id))
    if (!other.length) return show(headingRow, hand)
    const panel = form(adding ? 'Add to experiment' : 'Move world', go, row('Relative to', host), row('Motion', mode), row('Distance', range, units), row('Longitude', angle, '°'), lat, orbit, vector, summary)
    panel.oninput = preview
    host.onchange = chooseHost
    chooseHost()
    const plan = adding && planetOrRock(b) && world.states.some(s => s.exists && planetOrRock(s.body))
    show(headingRow, h('div', { class: 'launch-options' }, hand, plan && button('Plan impact', () => planner(b, undefined, () => position(b, true)), 'hand')), panel)
  }

  function push(b: Body) {
    const axis = choice([['along', 'Along motion'], ['against', 'Against motion'], ['out', 'Radially out'], ['in', 'Radially in'], ['custom', 'Set direction']])
    const speed = field(1, 0.0000001, 300000), heading = field(0, -360, 360), pitch = field(0, -90, 90)
    const vector = h('fieldset', {}, row('Heading', heading, '°'), row('Elevation', pitch, '°'))
    const summary = help('')
    const delta = () => {
      const way = relativeVelocity(world, b)
      if (axis.value === 'out' || axis.value === 'in') way.subVectors(world.get(b.id).position, world.get(b.parent ?? world.sandbox?.centreId ?? 'sun').position)
      if (axis.value === 'custom') way.copy(direction(heading.valueAsNumber, pitch.valueAsNumber))
      return way.setLength(speed.valueAsNumber * (axis.value === 'against' || axis.value === 'in' ? -1 : 1))
    }
    if (!relativeVelocity(world, b).lengthSq()) axis.value = 'custom'
    const panel = form('Apply push', () => {
      app.holdSample()
      run({ kind: 'push', id: b.id, delta: delta() })
    }, row('Direction', axis), row('Change in speed', speed, 'km/s'), vector, summary)
    function preview() {
      vector.disabled = vector.hidden = axis.value !== 'custom'
      const change = delta()
      axis.setCustomValidity(change.lengthSq() ? '' : 'Choose a direction.')
      const v = relativeVelocity(world, b)
      summary.textContent = b.id === (world.sandbox?.centreId ?? 'sun') ? 'This moves the reference body. Other worlds keep their momentum.' : `Speed relative to ${origin(b)} changes from ${number(v.length())} to ${number(v.add(change).length())} km/s.`
    }
    panel.oninput = preview
    preview()
    show(title(b, () => edit(b.id)), button('Push by hand', () => aim(b, 'push'), 'hand'), panel)
  }

  sheet.addEventListener('beforetoggle', (e) => {
    app.editing = e.newState === 'open'
    if (!app.editing) return
    if (!world.sandbox) world.update(world.ut, true)
    target = (!app.wide && world.get(app.focus).exists ? app.focus : world.get('earth').exists ? 'earth' : worlds()[0]?.[0]) ?? 'sun'
    catalogue()
  })
  return {
    sheet, configure: (preset: Scenario) => { sheet.showPopover(); setup(preset) },
    precision: (object: Body) => { sheet.showPopover(); planner(object, undefined, () => aim(object)) },
    repeat: () => {
      const last = app.impactRetry
      if (last) { sheet.showPopover(); planner(last.object, last) }
    },
    change: () => { sheet.showPopover(); edit(app.trial?.eclipse && world.get('moon').exists ? 'moon' : target) },
  }
}
