import { Quaternion, Vector3 } from 'three'
import type { Battle, Wave } from './battle.ts'
import { contact, Cover, type Obstacle, type Rock } from './cover.ts'
import { DIFFICULTIES, Fighter, GLOW, intercept, type Difficulty } from './fighter.ts'
import { Shields, shieldSector } from './shields.ts'
import type { Ship } from './ship.ts'
import { Survival, type SurvivalMode } from './survival.ts'
import type { State } from './world.ts'

export const WEAPONS = ['Laser', 'Railgun', 'Missiles'] as const
export type Weapon = typeof WEAPONS[number]
/** The planet-breaking lance shares the trigger, but never takes part in a battle. */
export const LANCE = 'Ship lance'
export type Arm = Weapon | typeof LANCE
/** Kilometres, and kilometres per second on top of the ship's own velocity. */
export const RANGE = 80, SLUG_SPEED = 14
/** The mirrors keep the laser to a point this far out. Beyond, the same light spreads over a growing spot. */
const FOCUS = 25
/** Seconds of steady light on one spot before it burns at full depth. */
const SOAK = 1.2
export const TUBES = 4
/** Cold gas throws a missile clear, then the motor lights. Speeds in km/s, accelerations in km/s². */
export const MISSILE = { eject: 0.35, delay: 0.2, burn: 1.7, thrust: 13, agility: 34, trim: 2, fuze: 0.1, blast: 0.85, life: 9 }
const RELOAD = 2, ROCKET_HULL = 20
const hitDuration = 0.38
type Trigger = 'key' | 'mouse' | 'gamepad' | 'touch' | 'controller' | 'pinch'
export interface Drone {
  at: Vector3
  velocity: Vector3
  radius: number
  shield: number
  hull: number
  flash: number
  /** Direction from the middle to the last hit, in its own axes. */
  struck: Vector3
  reload: number
  lane: number
}
type Enemy = Drone | Fighter
type Target = Enemy | Rock
/** Exhaust hangs where the motor left it, newest point last. */
export interface Wake { points: Vector3[]; hostile: boolean; fade: number; next: number }
export interface Bolt {
  kind: 'Missiles' | 'Railgun' | 'Return fire' | 'Enemy rocket'
  at: Vector3
  velocity: Vector3
  life: number
  age?: number
  guide?: Target
  /** Where the airframe points. A missile coasts sideways until its motor turns the path. */
  heading?: Vector3
  /** Barrel or tube it left from, for the picture. */
  port?: number
  wake?: Wake
  hull?: number
}
const flashes = { Shield: 0.3, Impact: 0.45, Detonation: 1.1, Explosion: 1.4 }
export interface Flash {
  at: Vector3
  kind: keyof typeof flashes
  /** Debris keeps the motion of whatever it came off. */
  velocity: Vector3
  /** The way the ejecta fly, back towards the shooter. */
  spray: Vector3
  age: number
  duration: number
  size: number
}
/** A ship that has come apart. Its pieces drift on, there is no air to stop them. */
export interface Wreckage { at: Vector3; velocity: Vector3; attitude: Quaternion; blow: Vector3; radius: number; slot: number; drone: boolean; age: number }
export const WRECKAGE = 7
const origin = new Vector3(), nose = new Vector3(), aim = new Vector3(), offset = new Vector3()
const centre = new Vector3(), path = new Vector3(), drift = new Vector3(), relative = new Vector3()
const sweep = new Vector3(), inverse = new Quaternion()
const segment = new Vector3(), start = new Vector3(), still = new Vector3(), ahead = new Vector3(0, 0, 1)
const spinning = new Quaternion(), roll = new Quaternion()
const inbound = (b: Bolt) => b.kind === 'Return fire' || b.kind === 'Enemy rocket'

/** A drone keeps its gun on the pilot and turns slowly about it. */
export function droneAttitude(d: Drone, time: number, out: Quaternion) {
  out.setFromUnitVectors(ahead, start.copy(d.at).normalize().negate())
  return out.multiply(roll.setFromAxisAngle(ahead, d.lane + time * 0.36))
}

function battleStats() {
  return {
    seconds: 0, dealt: 0, received: 0,
    // Measure a continuous beam in seconds, the other weapons in individual shots.
    weapons: {
      Laser: { fired: 0, hits: 0 },
      Railgun: { fired: 0, hits: 0 },
      Missiles: { fired: 0, hits: 0 },
    },
  }
}

/** Where to aim a slug. It carries the ship's own motion, so only the motion between the two ships counts. */
function slugAim(t: Enemy, motion: Vector3, out: Vector3) {
  segment.subVectors(t.velocity, motion)
  const time = intercept(out.copy(t.at).negate(), segment, SLUG_SPEED)
  if (time <= RANGE / SLUG_SPEED) return out.copy(t.at).addScaledVector(segment, time)
}

/** Ranges in km in a frame coasting with the pilot. Only practice targets participate in combat. */
export class Weapons {
  selected: Arm | null = null
  /** A gun for fighting with is ready, so the sight and radar are up. */
  get armed() { return !!this.selected && this.selected !== LANCE }
  /** The weapon to enter a battle with. */
  get gun(): Weapon { return this.selected && this.selected !== LANCE ? this.selected : WEAPONS[0] }
  readonly drones: Drone[] = []
  readonly fighters: Fighter[] = []
  fighterCount: 1 | 2 | 3 = 1
  difficulty: Difficulty = 'Standard'
  survivalMode: SurvivalMode = '5 waves'
  survival?: Survival
  custom?: Battle
  onSurvivalEnd?: (run: Survival) => void
  stats = battleStats()
  readonly bolts: Bolt[] = []
  readonly flashes: Flash[] = []
  readonly wreckage: Wreckage[] = []
  readonly wakes: Wake[] = []
  readonly beam = new Vector3()
  beaming = false
  /** The laser is burning down an incoming rocket. */
  intercepting = false
  private dwell = 0
  /** What the laser is cutting into. */
  burning?: Target
  blockedBy = ''
  private readonly cover = new Cover()
  obstruction?: Obstacle
  // A pin follows the same enemy through a turn. A firing solution only exists near the bow.
  pinned?: Enemy
  lock?: Target
  private focus?: Enemy
  private readonly prediction = new Vector3()
  /** The ship's own velocity in the frame every fighter and shot shares. */
  readonly motion = new Vector3()
  lead?: Vector3
  tracking = false
  get enemies(): readonly Enemy[] { return this.fighters.length ? this.fighters : this.drones }
  get enemy() { return this.pinned ?? (this.lock && 'shield' in this.lock ? this.lock : this.focus) }
  get fighter() { return this.enemy instanceof Fighter ? this.enemy : undefined }
  get enemyName() {
    const t = this.enemy
    if (!t) return ''
    if ('lane' in t) return 'Drone 0' + (this.drones.indexOf(t) + 1)
    return this.fighters.length === 1 ? 'Shrike' : 'Shrike 0' + (t.slot + 1)
  }
  get bearing() { return this.enemy?.at }
  get target() { return this.pinned ?? this.lock ?? this.focus }
  get coverHint() {
    const o = this.obstruction
    if (!o) return ''
    return o.rock ? 'Asteroid cover. Fire to break it or strafe for a clear shot.'
      : o.name + ' blocks the shot. Move for a clear line of sight.'
  }
  get screenedBy() {
    const target = this.pinned
    if (!target || !this.lock || this.fighters.length < 2) return
    const range = target.at.length() - target.radius
    path.copy(target.at).normalize()
    for (const f of this.fighters) {
      if (f !== target && f.hull && contact(relative.copy(f.at).negate(), path, f.radius) < range) return f
    }
  }
  get rangeRate() {
    const t = this.enemy
    return t ? (t.at.dot(t.velocity) - t.at.dot(this.motion)) / (t.at.length() || 1) : 0
  }
  get drill() { return this.enemies.length > 0 }
  get ambush() { return !!this.selected && !!this.ship.field?.ambush }
  private get timedStart() { return this.custom ? this.custom.start === 'Countdown' : this.ambush }
  get countdown() { return this.timedStart && this.guard && this.time < 3 - 1e-8 ? 3 - this.time : 0 }
  get waitingForShot() { return this.drill && !this.engaged && !this.timedStart && !this.holdingFire }
  get holdingFire() { return !!(this.result || this.countdown || this.survival?.recovery) }
  get training() {
    if (this.survival) return 'survival'
    if (this.fighters.length) return 'fighter'
    if (this.drones.length) return 'drones'
  }
  get result() {
    if (!this.drill) return ''
    if (!this.guard) return this.shields ? 'Hull destroyed' : 'Shields down'
    if (this.remaining) return ''
    if (this.survival) return this.survival.next ? '' : 'Survived'
    if (this.custom) return 'Battle won'
    if (this.ambush) return 'Ambush cleared'
    return this.fighters.length > 1 ? 'Squadron down' : this.fighters.length ? 'Duel won' : 'Drill complete'
  }
  get remaining() { return this.enemies.reduce((n, d) => n + Number(d.hull > 0), 0) }
  get pace() {
    let limit = this.drill ? 2 : Infinity
    for (const f of this.fighters) if (f.hull) limit = Math.min(limit, f.at.length() - 0.9)
    return Math.max(0.2, limit)
  }
  get vibration() {
    if (!this.selected) return 0
    if (this.hit > 0) return 0.8
    return Math.max(this.beaming ? 0.18 : 0, this.recoil)
  }
  /** Practice hit points. In Tactical mode these are the hull behind the four shields. */
  guard = 100
  shields?: Shields
  get healthLabel() { return this.shields ? 'Hull' : 'Guard' }
  get balanceStatus() {
    if (!this.shields || this.result) return ''
    const wait = this.shields.cooldown(this.time)
    return wait ? wait + ' s' : this.shields.even ? 'Even' : 'Ready'
  }

  balanceShields() {
    if (!this.ship.paused && !this.result) this.shields?.balance(this.time)
  }

  hit = 0
  get hitFlash() { return this.hit / hitDuration }
  get shieldHit() { return this.hit > 0 && !!this.shields && !this.shields.breached }
  rockHit = false
  threat?: Bolt
  timeToImpact = Infinity
  private readonly impact = new Vector3()
  /** Ship-local direction of the last hit or the most imminent incoming shot. */
  readonly warning = new Vector3()
  get warningSource() { return this.hit ? this.hits : this.threat }
  get warningInterval() { return 0.16 + 0.28 * Math.min(this.timeToImpact, 1.4) }
  heat = 0
  hot = false
  /** Missiles in their tubes. Empty tubes reload one at a time. */
  tubes = TUBES
  private loading = 0
  private ripple = 0
  /** Seconds until the capacitors can throw another slug. */
  private capacitor = 0
  /** The kick of the last shot, dying away from 1. */
  recoil = 0
  private pulse = 0
  private engaged = false
  private droneReload = 1
  private readonly held = new Set<Trigger>()
  private tap = false
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly orbitalDrift = new Vector3()
  time = 0
  launches = 0
  slugs = 0
  intercepts = 0
  explosions = 0
  hits = 0

  constructor(private readonly ship: Ship) {}

  get block() {
    const s = this.ship
    if (s.impact || s.systems.offline || s.systems.lost) return 'Recover the ship first.'
    if (s.walker || s.interior || s.planning || s.planner) return 'Return to the helm.'
    if (s.jumpTime || s.drive.active) return 'Finish the jump or exit warp.'
    if (s.secured || s.docking) return 'Clear the landing site or station first.'
    return ''
  }

  get drillBlock() {
    const height = Math.min(this.ship.ground?.height ?? Infinity, this.ship.bodyClearance)
    return this.block || (height < 8 ? 'Climb to 8 km to start combat training.' : '')
  }

  get status() {
    if (!this.selected) return 'Safe'
    if (this.selected === LANCE) return this.ship.forge.status || this.ship.forge.readiness
    if (this.result || this.countdown) return 'Standby'
    if (this.survival?.recovery) return 'Recovery'
    if (this.blockedBy) return 'Hold fire'
    if (this.obstruction) return 'Covered'
    if (this.hot) return 'Cooling'
    const screen = this.screenedBy
    if (screen) return '0' + (screen.slot + 1) + ' in way'
    if (this.beaming) return this.intercepting ? 'Intercepting' : this.beam.length() > 1.4 * FOCUS && this.lock ? 'Unfocused' : 'Firing'
    if (this.selected === 'Missiles' && !this.tubes) return 'Loading ' + (RELOAD - this.loading).toFixed(1) + ' s'
    if (this.selected === 'Railgun' && this.capacitor > 0) return 'Charging'
    return this.lock ? 'On target' : 'Ready'
  }

  private pin(t?: Enemy) {
    this.ship.arcade.facing = this.tracking = false
    this.pinned = t
    this.obstruction = this.lock = this.lead = undefined
  }

  togglePin() {
    if (!this.ship.paused && this.enemy && !this.result) this.pin(this.pinned ? undefined : this.enemy)
  }

  nextTarget() {
    if (this.ship.paused || this.result || !this.enemy) return
    const live = this.enemies.filter(d => d.hull > 0)
    if (live.length > 1 || !this.pinned) this.pin(live[(live.indexOf(this.enemy) + 1) % live.length])
  }

  toggleTracking() {
    const s = this.ship
    if (!this.enemy || this.result || !s.manualArcade || s.paused || s.autopilot || s.burn) return
    if (!this.pinned) this.pin(this.enemy)
    s.arcade.facing = s.arcade.leveling = false
    this.tracking = !this.tracking
  }

  select(weapon: Arm) {
    if (this.block || this.ship.paused || this.selected === weapon || weapon === LANCE && this.drill) return
    if (this.selected === LANCE) this.douse()
    this.beaming = this.tap = false
    this.pulse = 0
    this.selected = weapon
    this.obstruction = this.lock = this.lead = undefined
  }

  cycle() {
    const arms: readonly Arm[] = this.drill ? WEAPONS : [...WEAPONS, LANCE]
    this.select(arms[this.selected ? (arms.indexOf(this.selected) + 1) % arms.length : 0]!)
  }

  cycleDifficulty() {
    if (this.fighters.length && !this.result) return
    this.difficulty = DIFFICULTIES[(DIFFICULTIES.indexOf(this.difficulty) + 1) % DIFFICULTIES.length]!
  }

  cycleFighters() {
    if (this.fighters.length && !this.result) return
    this.fighterCount = this.fighterCount === 1 ? 2 : this.fighterCount === 2 ? 3 : 1
  }

  fire(down: boolean, source: Trigger = 'key') {
    if (!down) this.held.delete(source)
    else if (this.selected && !this.ship.paused && !this.holdingFire && !this.held.has(source)) {
      this.held.add(source)
      this.tap = true
    }
  }

  release() {
    this.held.clear()
    this.beaming = this.tap = false
    this.pulse = 0
  }

  private ceaseFire() {
    this.release()
    this.engaged = false
    if (this.drill) this.ship.arcade.facing = false
    this.blockedBy = ''
    this.obstruction = this.pinned = this.lock = this.focus = this.lead = undefined
    this.tracking = false
    this.bolts.length = 0
    this.intercepting = false
    this.burning = undefined
    this.threat = undefined
    this.timeToImpact = Infinity
  }

  /** The trigger that lit the ship's lance is about to do something else. */
  private douse() {
    if (this.ship.forge.shot?.source === 'Asteria') this.ship.forge.cease()
  }

  safe() {
    this.douse()
    this.ceaseFire()
    if (this.ambush) this.ship.field = null
    this.selected = null
    this.custom = undefined
    this.shields = undefined
    this.survival = undefined
    this.fighters.length = this.drones.length = this.flashes.length = this.targets.length = this.wakes.length = this.wreckage.length = 0
    this.hit = 0
    this.warning.setScalar(0)
  }

  toggleDrill(opponent: 'drones' | 'fighter' | 'survival' = 'drones') {
    if (this.training === opponent) {
      if (!this.result) return this.safe()
      if (this.custom) return this.ship.flyBattle(this.custom)
      if (this.ambush) return this.ship.flyAmbush(this.survival ? 3 : 1)
    }
    if (this.drillBlock || this.ship.paused) return
    this.prepare(this.gun, opponent === 'survival')
    if (opponent === 'survival') this.survival = new Survival(this.survivalMode, this.stats)
    this.deploy(this.survival?.current ?? (opponent === 'drones'
      ? { opponents: 'Drones', difficulty: 'Standard' }
      : { opponents: this.fighterCount, difficulty: this.difficulty }))
  }

  beginAmbush(weapon: Weapon, waves: 1 | 3) {
    this.prepare(weapon, true)
    if (waves === 3) this.survival = new Survival('Vesta', this.stats)
    this.deploy(this.survival?.current ?? { opponents: 2, difficulty: this.difficulty })
  }

  beginBattle(weapon: Weapon, battle: Battle) {
    this.prepare(weapon, true)
    this.custom = battle
    if (battle.defenses === 'Tactical') this.shields = new Shields()
    if (battle.waves.length > 1) this.survival = new Survival(battle, this.stats)
    this.deploy(battle.waves[0])
  }

  private prepare(weapon: Weapon, resetHeat: boolean) {
    this.safe()
    this.select(weapon)
    this.guard = 100
    this.stats = battleStats()
    this.time = 0
    if (resetHeat) {
      this.heat = this.loading = this.ripple = this.capacitor = 0
      this.tubes = TUBES
      this.hot = false
    }
  }

  private deploy({ opponents, difficulty }: Wave) {
    const { attitude } = this.ship
    const reinforcements = this.ambush && (this.survival?.wave ?? 1) > 1
    if (!reinforcements) this.orbitalDrift.setScalar(0)
    this.motion.setScalar(0)
    this.right.set(1, 0, 0).applyQuaternion(attitude)
    this.up.set(0, 1, 0).applyQuaternion(attitude)
    // Kestrel leaves the aft hatch looking directly at Asteria. Deploy around the silhouette.
    const occupied = this.trafficAhead(nose.set(0, 0, -1).applyQuaternion(attitude), 5)
    this.fighters.length = this.drones.length = 0
    if (opponents !== 'Drones') {
      for (let i = 0; i < opponents; i++) {
        const f = new Fighter(attitude, !!occupied, difficulty, i, this.survival?.reloadScale)
        if (reinforcements) f.conceal(this.cover, this.fighters)
        else if (this.ambush) {
          const field = this.ship.field!, rock = field.rocks[i]!
          f.at.subVectors(field.host.position, this.ship.position).add(rock.at)
          // Bias the forward pair toward the lane so they emerge across the windshield.
          f.at.setLength(f.at.length() + rock.radius + f.radius + 0.6)
          if (i < 2) f.at.addScaledVector(this.right, i ? 0.32 : -0.32)
        }
        this.fighters.push(f)
      }
      this.focus = this.fighters[0]
      if (this.ambush) this.pin(this.focus)
      return
    }
    this.droneReload = difficulty === 'Cadet' ? 1.4 : difficulty === 'Veteran' ? 0.75 : 1
    for (const lane of [0, -1, 1]) {
      const at = occupied ? new Vector3(lane ? -1.86 : 1.36, lane * 0.74 - 0.18, lane ? -4.7 : -3.4)
        : new Vector3(lane * 1.28, lane * 0.3, lane ? -4.7 : -3.4)
      at.applyQuaternion(attitude)
      const reload = (1.8 + this.drones.length * 1.1) * this.droneReload
      this.drones.push({ at, velocity: new Vector3(), radius: 0.18, shield: 60, hull: 100, flash: 0, struck: new Vector3(0, 0, 1), reload, lane })
    }
    this.focus = this.drones[0]
  }

  private readonly targets: Target[] = []
  private trafficAhead(direction: Vector3, limit: number) {
    const s = this.ship
    for (let i = -1; i < s.traffic.length; i++) {
      const craft = i < 0 ? s.mothership : s.traffic[i]
      if (!craft || craft.lost || craft.range(s) > limit + craft.clearance) continue
      const at = centre.subVectors(craft.position, s.position)
      if (at.dot(direction) > 0 && contact(relative.copy(at).negate(), direction, craft.clearance * 0.5) <= limit) return craft.name
    }
    return ''
  }

  private location(t: Target) {
    return 'shield' in t ? t.at : centre.addVectors(t.at, offset)
  }

  private acquire() {
    if (this.pinned && !this.pinned.hull) this.pin()
    this.focus = this.lock = undefined
    this.intercepting = false
    if (this.selected === LANCE) {
      this.obstruction = this.lead = undefined
      this.blockedBy = ''
      return
    }
    const slugs = this.selected === 'Railgun'
    const cone = this.selected === 'Missiles' ? 0.21 : this.selected === 'Laser' ? 0.062 : 0.03
    let best = Infinity, closest = -Infinity
    for (const t of this.targets) {
      if (!t.radius || t.hull <= 0) continue
      const at = this.location(t)
      const range = at.length()
      let alignment = nose.dot(at) / (range || 1)
      if ('shield' in t && alignment > closest) {
        this.focus = t
        closest = alignment
      }
      if (this.pinned && this.pinned !== t || range > RANGE || alignment <= 0) continue
      const point = slugs && 'shield' in t ? slugAim(t, this.motion, path) : at
      if (!point) continue
      if (point !== at) alignment = nose.dot(point) / (point.length() || 1)
      if (alignment <= 0) continue
      const miss = Math.sqrt(Math.max(0, 1 - alignment * alignment)) - t.radius / range
      // Prefer a direct hit on the nearest surface to any assisted shot.
      const score = Math.max(0, miss) + range * 0.00001
      if (miss <= cone && score < best) {
        best = score
        this.lock = t
        aim.copy(point)
      }
    }
    const enemy = this.enemy
    this.obstruction = undefined
    this.lead = slugs && enemy ? slugAim(enemy, this.motion, this.prediction) : undefined
    if (enemy && this.cover.nearby.length) {
      const point = this.lead ?? enemy.at
      const obstacle = this.cover.first(origin, point)
      if (obstacle && (1 - this.cover.fraction) * point.length() > enemy.radius &&
          (!this.lock || this.lock === enemy || this.lock === obstacle.rock)) {
        this.obstruction = obstacle
        this.lock = this.lead = undefined
      }
    }
    if (!this.lock) aim.copy(nose)
    // A rocket on its way in, close to the bow, matters more than the ship that fired it.
    const { threat } = this
    if (this.selected === 'Laser' && threat?.kind === 'Enemy rocket' && nose.dot(threat.at) > 0.998 * threat.at.length()) {
      this.intercepting = true
      aim.copy(threat.at)
    }
    const limit = this.lock || this.intercepting ? aim.length() : RANGE
    aim.normalize()
    this.blockedBy = this.trafficAhead(this.selected === 'Missiles' ? nose : aim, limit)
    if (this.blockedBy) this.lock = undefined
    if (this.target !== enemy) this.lead = undefined
  }

  private fraction = 1
  private trace(from: Vector3, travel: Vector3, elapsed = 0, dt = 0, fuze = 0) {
    let hit: Target | State | undefined = this.cover.first(from, travel, elapsed, -dt)?.source
    this.fraction = this.cover.fraction
    for (const t of this.enemies) {
      if (t.hull <= 0 || !t.radius) continue
      relative.subVectors(from, t.at).addScaledVector(t.velocity, dt)
      sweep.copy(travel).addScaledVector(t.velocity, -elapsed)
      const fraction = contact(relative, sweep, t.radius + fuze)
      if (fraction < this.fraction || !hit && fraction === 1) {
        this.fraction = fraction
        hit = t
      }
    }
    return hit
  }

  private flash(at: Vector3, kind: Flash['kind'], size: number, velocity = still, spray = still) {
    if (this.flashes.length >= 24) this.flashes.shift()
    this.flashes.push({ at: at.clone(), kind, size, velocity: velocity.clone(), spray: spray.clone(), age: 0, duration: flashes[kind] })
  }

  /** Rocks move with their field, everything else carries its own velocity. */
  private motionOf(t: Target) {
    return 'shield' in t ? t.velocity : this.cover.nearby.find(o => o.source === t)?.velocity ?? still
  }

  /** `pierce` is the share of a hit on the hull that a shield cannot stop. */
  private damage(target: Target, point: Vector3, shields: number, hull: number, pierce = 0, blow = still) {
    const shielded = 'shield' in target && target.shield > 0, velocity = this.motionOf(target)
    if ('shield' in target) {
      if ('lane' in target) target.flash = GLOW
      else target.hit()
      // Kept in the target's own axes, so the mark turns with the hull.
      const attitude = 'lane' in target ? droneAttitude(target, this.time, spinning) : target.attitude
      target.struck.subVectors(point, target.at).normalize().applyQuaternion(inverse.copy(attitude).invert())
      const stopped = Math.min(shields, target.shield)
      target.shield -= stopped
      if (stopped) hull *= pierce + (1 - pierce) * (1 - stopped / shields)
      if (hull > 0 && target instanceof Fighter) target.leak.copy(target.struck)
      this.stats.dealt += stopped + Math.min(hull, target.hull)
    }
    target.hull = Math.max(0, target.hull - hull)
    if (!target.hull) {
      this.explosions++
      this.flash(this.location(target), 'Explosion', target.radius, velocity)
      if ('shield' in target) {
        this.survival?.kill()
        const drone = 'lane' in target
        if (this.wreckage.length >= 6) this.wreckage.shift()
        this.wreckage.push({
          at: target.at.clone(), velocity: target.velocity.clone(), radius: target.radius, drone, slot: drone ? 0 : target.slot, age: 0,
          attitude: drone ? droneAttitude(target, this.time, new Quaternion()) : target.attitude.clone(),
          blow: blow.clone().setLength(blow.lengthSq() ? 0.12 : 0),
        })
      } else target.radius = 0
      if (this.burning === target) this.burning = undefined
    } else if (!this.beaming) {
      // Ejecta leave a hull along its surface normal, whichever way the shot came in.
      segment.subVectors(point, this.location(target)).normalize()
      this.flash(point, shielded ? 'Shield' : 'Impact', shielded ? 0.11 : 0.085 + 0.0009 * hull, velocity, segment)
    }
  }

  private dronesStep(dt: number) {
    for (const d of this.drones) {
      if (!d.hull) continue
      d.flash = Math.max(0, d.flash - dt)
      // Launch at the beginning of the step, before sweeping both the ship and the bolt.
      if (this.engaged && !this.result && (d.reload -= dt) <= 0) {
        this.bolts.push({ kind: 'Return fire', at: d.at.clone(), velocity: d.at.clone().setLength(-3.1), life: 4 })
        d.reload += 3.8 * this.droneReload
      }
      d.velocity.setScalar(0)
      if (this.engaged && !this.result) {
        // Strafe across the original approach, pursuing the pilot if they leave the formation.
        const phase = this.time + d.lane * 2.4
        d.velocity.addScaledVector(this.right, Math.cos(phase) * (d.lane ? 0.34 : 0.11))
          .addScaledVector(this.up, Math.sin(phase * 1.4) * 0.12)
        path.subVectors(d.at, drift).addScaledVector(d.velocity, dt)
        const r = path.length()
        if (r > 5 || r < 2) d.velocity.addScaledVector(path.normalize(), ((r > 5 ? 5 : 2) - r) * (1 - Math.exp(-dt * 2)) / dt)
      }
      this.cover.slide(d.at, d.radius, d.velocity, dt)
      d.at.addScaledVector(d.velocity, dt).sub(drift)
    }
  }

  /** Turn the speed relative to the target onto the line towards it, as fast as the thrusters allow, and burn along it. */
  private steer(b: Bolt, elapsed: number) {
    const { velocity, guide, heading } = b, age = b.age ?? 0
    const burning = age >= MISSILE.delay && age < MISSILE.delay + MISSILE.burn
    if (!heading) return
    if (guide?.hull && guide.radius) {
      const moving = this.motionOf(guide)
      velocity.sub(moving)
      path.subVectors(this.location(guide), b.at).normalize()
      heading.lerp(path, 1 - Math.exp(-elapsed * 9)).normalize()
      path.multiplyScalar(Math.max(velocity.length(), 0.6)).sub(velocity)
      velocity.add(path.clampLength(0, (burning ? MISSILE.agility : MISSILE.trim) * elapsed)).add(moving)
    }
    if (burning) velocity.addScaledVector(heading, MISSILE.thrust * elapsed)
  }

  /** Leave exhaust behind a burning motor, and let it hang where it was in the frame the ships share. */
  private trail(b: Bolt, elapsed: number) {
    const age = b.age ?? 0, hostile = b.kind === 'Enemy rocket'
    if (!hostile && (b.kind !== 'Missiles' || age < MISSILE.delay || age > MISSILE.delay + MISSILE.burn)) return
    if (!b.wake) this.wakes.push(b.wake = { points: [], hostile, fade: 1, next: 0 })
    const { wake } = b
    wake.fade = 1
    if ((wake.next -= elapsed) > 0) return
    wake.next = 0.035
    const old = wake.points.length > 13 ? wake.points.shift()! : new Vector3()
    old.copy(b.at)
    // Incoming shots still have this frame's share of the pilot's motion to take off.
    if (hostile) old.sub(drift)
    wake.points.push(old)
  }

  private fadeWakes(dt: number) {
    for (let i = this.wakes.length - 1; i >= 0; i--) {
      const wake = this.wakes[i]!
      wake.fade -= dt * 1.8
      if (wake.fade <= 0) this.wakes.splice(i, 1)
      else for (const p of wake.points) p.sub(drift)
    }
  }

  /** Fragments and the flash fall off with distance, and anything solid in between stops them. */
  private detonate(at: Vector3, struck: Target | State | undefined, late: number, blow: Vector3) {
    this.flash(at, 'Detonation', 0.3, struck && !('body' in struck) ? this.motionOf(struck) : still)
    for (const other of this.targets) {
      if (other === struck || !other.hull || !other.radius) continue
      start.copy(this.location(other))
      const scale = 1 - Math.max(0, start.distanceTo(at) - other.radius) / MISSILE.blast
      if (scale <= 0) continue
      const shield = this.cover.first(start, segment.subVectors(at, start), 0, late, 'shield' in other ? undefined : other)
      if (!shield || this.cover.fraction >= 1 - 1e-6) this.damage(other, at, 34 * scale, 70 * scale)
    }
    for (const b of this.bolts) if (b.kind === 'Enemy rocket' && b.life > 0 && b.at.distanceTo(at) < MISSILE.blast) this.intercept(b)
    if (struck && !('body' in struck)) this.damage(struck, at, 45, 120, 0, blow)
  }

  private intercept(b: Bolt) {
    b.life = 0
    this.intercepts++
    if (this.threat === b) this.threat = undefined
    this.flash(b.at, 'Impact', 0.16, b.velocity)
  }

  private advanceBolts(dt: number) {
    this.threat = undefined
    this.timeToImpact = Infinity
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]!
      const { at, velocity, kind } = b
      const elapsed = Math.min(dt, b.life)
      const incoming = inbound(b)
      b.life -= elapsed
      b.age = (b.age ?? 0) + elapsed
      // Translate outgoing shots to the same frame as the moving targets before guidance.
      if (!incoming) at.sub(drift)
      this.steer(b, elapsed)
      this.trail(b, elapsed)
      path.copy(velocity).multiplyScalar(elapsed)
      if (incoming) path.addScaledVector(drift, -elapsed / dt)
      if (incoming) {
        const pilot = contact(at, path, 0.25)
        const eta = (pilot - 1) * elapsed
        // Extend the same sweep to the predicted impact. Cover that will cross the shot
        // suppresses the warning, but only a real impact consumes the projectile.
        const span = eta > 0 && eta <= b.life ? elapsed + eta : elapsed
        start.subVectors(at, drift)
        const obstacle = this.cover.first(start, segment.copy(velocity).multiplyScalar(span), span, -dt)
        const time = this.cover.fraction * span
        if (obstacle && time <= Math.min(1, pilot) * elapsed) {
          start.addScaledVector(velocity, time)
          if (obstacle.rock) this.damage(obstacle.rock, start, 0, kind === 'Enemy rocket' ? 36 : 12)
          else this.flash(start, 'Impact', 0.18)
          b.life = 0
        } else if (pilot <= 1) {
          this.impact.copy(at).addScaledVector(path, pilot)
          if (!this.impact.lengthSq()) this.impact.copy(path).negate()
          this.takeHit(kind === 'Enemy rocket' ? 20 : 12)
          b.life = 0
        } else if (!obstacle && eta <= b.life && eta < this.timeToImpact) {
          this.threat = b
          this.timeToImpact = eta
        }
        at.add(path)
      } else {
        const target = this.trace(at, path, elapsed, dt, kind === 'Missiles' ? MISSILE.fuze : 0)
        at.addScaledVector(path, this.fraction)
        if (target) {
          b.life = 0
          const before = this.stats.dealt
          if (kind === 'Missiles') this.detonate(at, target, this.fraction * elapsed - dt, velocity)
          else if ('body' in target) this.flash(at, 'Impact', 0.12, still, segment.copy(velocity).negate().normalize())
          else this.damage(target, at, 34, 62, 0.3, velocity)
          // A single missile can hit several enemies, even when it strikes a rock first.
          if (this.stats.dealt > before && !inbound(b)) this.stats.weapons[kind as Weapon].hits++
        }
      }
      if (b.life <= 0) this.bolts.splice(i, 1)
    }
  }

  private takeHit(points: number, rock = false) {
    if (!this.guard) return
    const shields = this.shields
    // Keep a Tactical hit in ship coordinates even if the pilot turns during the flash.
    if (shields) this.impact.normalize().applyQuaternion(inverse.copy(this.ship.attitude).invert())
    const side = shields && shieldSector(this.impact)
    const stopped = shields && side ? shields.absorb(side, points, this.time) : 0
    const damage = Math.min(this.guard, points - stopped)
    this.guard -= damage
    this.stats.received += stopped + damage
    this.survival?.hit(rock, this.guard)
    this.hits++
    if (shields) {
      // Resolve every impact, but let a hull breach win simultaneous cockpit warnings.
      if (!damage && this.hit === hitDuration && shields.breached) return
      shields.struck = side
      shields.breached = damage > 0
      this.warning.copy(this.impact)
    }
    this.rockHit = rock
    this.hit = hitDuration
  }

  private shoot(dt: number) {
    const pressed = this.tap || this.held.size > 0, tapped = this.tap, { selected } = this
    if (tapped && selected === 'Laser') this.pulse = 0.13
    this.tap = false
    this.beaming = false
    if (!selected) return
    if (selected === LANCE) {
      if (tapped) this.ship.forge.trigger()
      return
    }
    if (this.hot || this.result || this.blockedBy) {
      this.pulse = 0
      return
    }
    if (selected === 'Laser' && (pressed || this.pulse > 0)) {
      this.pulse -= dt
      this.heat += dt * 0.51
      this.burn(dt)
    } else if (selected === 'Missiles' && pressed && this.tubes && !this.ripple) {
      const port = TUBES - this.tubes--
      this.bolts.push({
        kind: selected, at: new Vector3(), velocity: nose.clone().multiplyScalar(MISSILE.eject).add(this.motion),
        heading: nose.clone(), guide: this.lock, port, life: MISSILE.life,
      })
      this.launches++
      this.ripple = 0.45
      this.recoil = 0.6
      this.heat += 0.04
    } else if (selected === 'Railgun' && pressed && !this.capacitor) {
      this.bolts.push({
        kind: selected, at: new Vector3(), velocity: aim.clone().multiplyScalar(SLUG_SPEED).add(this.motion),
        port: this.slugs % 2, life: RANGE / SLUG_SPEED,
      })
      this.slugs++
      this.capacitor = 0.5
      this.recoil = 0.9
      this.heat += 0.16
    } else return
    if (this.drill) this.stats.weapons[selected].fired += selected === 'Laser' ? dt : 1
    this.engaged = true
    if (this.heat >= 1) {
      this.heat = 1
      this.hot = true
      this.pulse = 0
    }
  }

  /** Heat builds in bare metal while the spot stays on it. */
  private soak(before: Target | undefined, dt: number) {
    const target = this.burning
    this.dwell = target && target === before && !('shield' in target && target.shield) ? this.dwell + dt : 0
  }

  /** Light arrives at once. It cuts deeper the longer it stays on one hull, and weakens with distance once out of focus. */
  private burn(dt: number) {
    this.beaming = true
    this.beam.copy(aim).multiplyScalar(RANGE)
    let target = this.trace(origin, this.beam), rocket: Bolt | undefined
    for (const b of this.bolts) {
      if (b.kind !== 'Enemy rocket') continue
      const fraction = contact(start.copy(b.at).negate(), this.beam, 0.09)
      if (fraction >= this.fraction) continue
      this.fraction = fraction
      rocket = b
      target = undefined
    }
    this.beam.multiplyScalar(this.fraction)
    this.burning = target && !('body' in target) ? target : undefined
    const focus = Math.min(1, (FOCUS / this.beam.length()) ** 2)
    if (rocket) {
      rocket.hull = (rocket.hull ?? ROCKET_HULL) - 61 * focus * dt
      if (rocket.hull <= 0) this.intercept(rocket)
    }
    if (this.burning) this.damage(this.burning, this.beam, 135 * focus * dt, 61 * focus * (0.6 + 0.9 * Math.min(1, this.dwell / SOAK)) * dt)
    if (rocket || target && 'shield' in target) this.stats.weapons.Laser.hits += dt
  }

  step(dt: number, impulse: Vector3, previous: ReadonlyMap<State, Vector3>) {
    if (this.selected && (this.block || this.drill && this.drillBlock)) this.safe()
    if (!this.selected && !this.heat && !this.capacitor && !this.ripple && this.tubes === TUBES) return
    this.heat = Math.max(0, this.heat - dt * (this.hot ? 0.39 : 0.21))
    if (this.heat < 0.26) this.hot = false
    this.ripple = Math.max(0, this.ripple - dt)
    this.capacitor = Math.max(0, this.capacitor - dt)
    this.recoil *= Math.exp(-dt * 9)
    if (this.tubes < TUBES && (this.loading += dt) >= RELOAD) {
      this.loading = 0
      this.tubes++
    }
    if (!this.selected) return
    this.time += dt
    this.hit = Math.max(0, this.hit - dt)
    if (this.shields && !this.result) this.shields.recharge(this.time)
    const run = this.survival
    const recovering = !!run?.recovery
    if (run?.recovery) {
      this.guard = Math.min(100, this.guard + run.recover(dt))
      if (!run.recovery) {
        this.deploy(run.current)
        this.engaged = true
      }
    }
    const s = this.ship
    nose.set(0, 0, -1).applyQuaternion(s.attitude)
    this.targets.length = 0
    this.targets.push(...this.enemies)
    // Ships free-fall together. Only thrust and drag change the pilot's speed
    // in combat, even when orbital gravity turns the flight path at 100×.
    if (this.drill && !s.arcadeMode) drift.copy(this.orbitalDrift.add(impulse))
    else {
      this.orbitalDrift.setScalar(0)
      drift.copy(s.arcade.velocity)
    }
    drift.multiplyScalar(dt)
    if (s.field?.ambush) {
      const host = s.field.host
      const strike = s.field.sweep(previous.get(host)!, offset.subVectors(s.position, host.position), s.world.ut, drift, dt)
      if (strike && !this.result) {
        this.impact.copy(s.field.impact)
        this.takeHit(15, true)
      }
    }
    if (s.field?.visible) {
      offset.subVectors(s.field.host.position, s.position)
      this.targets.push(...s.field.rocks)
    }
    this.cover.update(s, previous, drift, dt, RANGE)
    this.motion.copy(drift).divideScalar(dt)
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!
      f.at.addScaledVector(f.velocity, dt).sub(drift)
      f.age += dt
      if (f.age > f.duration) this.flashes.splice(i, 1)
    }
    for (let i = this.wreckage.length - 1; i >= 0; i--) {
      const w = this.wreckage[i]!
      w.at.addScaledVector(w.velocity, dt).sub(drift)
      if ((w.age += dt) > WRECKAGE) this.wreckage.splice(i, 1)
    }
    this.fadeWakes(dt)
    if (run?.recovery) return this.updateWarning()
    if (!this.engaged && this.timedStart && !this.countdown && !this.result) this.engaged = true
    if (this.fighters.length) {
      // Separation and covering use the same positions throughout the wing, even on a fast pass.
      const active = this.engaged && !this.result
      for (const fighter of this.fighters) {
        if (!fighter.hull) continue
        const threat = this.bolts.some(b => b.guide === fighter && b.at.distanceToSquared(fighter.at) < 6 ** 2)
        const shot = fighter.command(dt, drift, nose, active, threat, this.fighters, this.cover)
        if (shot) this.bolts.push(shot)
      }
      for (const f of this.fighters) if (f.hull) f.at.addScaledVector(f.velocity, dt).sub(drift)
    } else this.dronesStep(dt)
    this.beaming = false // the last frame's beam has nothing to do with what the shots hit
    this.advanceBolts(dt)
    this.acquire()
    const { burning } = this
    this.burning = undefined
    if (!this.countdown && (!this.drill || this.remaining)) this.shoot(dt)
    this.soak(burning, dt)
    if (this.drill && this.engaged && !recovering) this.stats.seconds += dt
    if (this.target && !this.target.hull || this.obstruction?.radius === 0) this.acquire()
    if (this.drill && (!this.guard || !this.remaining)) {
      if (run && (this.engaged || recovering && !this.guard)) {
        if (this.guard) run.clear(this.guard)
        if (run.recovery) this.hit = 0
        else if (run.mode !== 'Custom') this.onSurvivalEnd?.(run)
      }
      this.ceaseFire()
    }
    this.updateWarning()
  }

  private updateWarning() {
    if (this.hit && this.shields) return
    const source = this.hit ? this.impact : this.threat?.at
    if (source) this.warning.copy(source).normalize().applyQuaternion(inverse.copy(this.ship.attitude).invert())
    else this.warning.setScalar(0)
  }
}
