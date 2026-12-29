import { Quaternion, Vector3 } from 'three'
import type { Battle, Wave } from './battle.ts'
import { contact, Cover, type Obstacle, type Rock } from './cover.ts'
import { DIFFICULTIES, Fighter, intercept, type Difficulty } from './fighter.ts'
import { Shields, shieldSector } from './shields.ts'
import type { Ship } from './ship.ts'
import { Survival, type SurvivalMode } from './survival.ts'
import type { State } from './world.ts'

export const WEAPONS = ['Phasers', 'Photon torpedoes', 'Burst lasers'] as const
export const RANGE = 80, LASER_SPEED = 36
const hitDuration = 0.38
export type Weapon = typeof WEAPONS[number]
type Trigger = 'key' | 'mouse' | 'gamepad' | 'touch' | 'controller' | 'pinch'
export interface Drone {
  at: Vector3
  velocity: Vector3
  radius: number
  shield: number
  hull: number
  flash: number
  reload: number
  lane: number
}
type Enemy = Drone | Fighter
type Target = Enemy | Rock
interface Bolt {
  kind: 'Photon torpedoes' | 'Burst lasers' | 'Return fire' | 'Enemy torpedo'
  at: Vector3
  velocity: Vector3
  guide?: Target
  life: number
}
interface Flash {
  at: Vector3
  kind: 'Shield' | 'Impact' | 'Explosion' | 'Breakup'
  attitude?: Quaternion
  age: number
  duration: number
  size: number
}
const origin = new Vector3(), nose = new Vector3(), aim = new Vector3(), offset = new Vector3()
const centre = new Vector3(), path = new Vector3(), drift = new Vector3(), relative = new Vector3()
const sweep = new Vector3(), inverse = new Quaternion()
const segment = new Vector3(), start = new Vector3()

function battleStats() {
  return {
    seconds: 0, dealt: 0, received: 0,
    // Measure a continuous beam in seconds, the other weapons in individual shots.
    weapons: {
      Phasers: { fired: 0, hits: 0 },
      'Photon torpedoes': { fired: 0, hits: 0 },
      'Burst lasers': { fired: 0, hits: 0 },
    },
  }
}

// Lasers leave at a fixed speed in the practice frame. The pilot's own motion
// affects the range readout, but doesn't carry a bolt sideways after launch.
function laserAim(t: Enemy, out: Vector3) {
  const time = intercept(out.copy(t.at).negate(), t.velocity, LASER_SPEED)
  if (time <= RANGE / LASER_SPEED) return out.copy(t.at).addScaledVector(t.velocity, time)
}

/** Ranges in km in a frame coasting with the pilot. Only practice targets participate in combat. */
export class Weapons {
  selected: Weapon | null = null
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
  readonly beam = new Vector3()
  beaming = false
  blockedBy = ''
  private readonly cover = new Cover()
  obstruction?: Obstacle
  // A pin follows the same enemy through a turn. A firing solution only exists near the bow.
  pinned?: Enemy
  lock?: Target
  private focus?: Enemy
  private readonly prediction = new Vector3()
  private readonly motion = new Vector3()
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
    if (this.torpedo > 1.2) return 0.6
    return this.beaming ? 0.18 : this.rounds ? 0.32 : 0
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
  torpedo = 0
  private burst = 0
  private rounds = 0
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
  lasers = 0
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
    if (this.result || this.countdown) return 'Standby'
    if (this.survival?.recovery) return 'Recovery'
    if (this.blockedBy) return 'Hold fire'
    if (this.obstruction) return 'Covered'
    if (this.hot) return 'Cooling'
    const screen = this.screenedBy
    if (screen) return '0' + (screen.slot + 1) + ' in way'
    if (this.beaming) return 'Firing'
    if (this.selected === 'Photon torpedoes' && this.torpedo > 0) return 'Reload ' + this.torpedo.toFixed(1) + ' s'
    if (this.selected === 'Burst lasers' && this.burst > 0) return this.rounds ? 'Firing' : 'Cycling'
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

  select(weapon: Weapon) {
    if (this.block || this.ship.paused || this.selected === weapon) return
    this.beaming = this.tap = false
    this.pulse = this.rounds = 0
    this.selected = weapon
    this.obstruction = this.lock = this.lead = undefined
  }

  cycle() {
    this.select(WEAPONS[this.selected ? (WEAPONS.indexOf(this.selected) + 1) % WEAPONS.length : 0]!)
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
    this.pulse = this.rounds = 0
  }

  private ceaseFire() {
    this.release()
    this.engaged = false
    if (this.drill) this.ship.arcade.facing = false
    this.blockedBy = ''
    this.obstruction = this.pinned = this.lock = this.focus = this.lead = undefined
    this.tracking = false
    this.bolts.length = 0
    this.threat = undefined
    this.timeToImpact = Infinity
  }

  safe() {
    this.ceaseFire()
    if (this.ambush) this.ship.field = null
    this.selected = null
    this.custom = undefined
    this.shields = undefined
    this.survival = undefined
    this.fighters.length = this.drones.length = this.flashes.length = this.targets.length = 0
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
    this.prepare(this.selected ?? WEAPONS[0], opponent === 'survival')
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
      this.heat = this.torpedo = this.burst = 0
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
      this.drones.push({ at, velocity: new Vector3(), radius: 0.18, shield: 60, hull: 100, flash: 0, reload, lane })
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
    const lasers = this.selected === 'Burst lasers'
    const cone = this.selected === 'Photon torpedoes' ? 0.21 : this.selected === 'Phasers' ? 0.062 : 0.025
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
      const point = lasers && 'shield' in t ? laserAim(t, path) : at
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
    this.lead = lasers && enemy ? laserAim(enemy, this.prediction) : undefined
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
    const limit = this.lock ? aim.length() : RANGE
    aim.normalize()
    this.blockedBy = this.trafficAhead(this.selected === 'Photon torpedoes' ? nose : aim, limit)
    if (this.blockedBy) this.lock = undefined
    if (this.target !== enemy) this.lead = undefined
  }

  private fraction = 1
  private trace(from: Vector3, travel: Vector3, elapsed = 0, dt = 0) {
    let hit: Target | State | undefined = this.cover.first(from, travel, elapsed, -dt)?.source
    this.fraction = this.cover.fraction
    for (const t of this.enemies) {
      if (t.hull <= 0 || !t.radius) continue
      relative.subVectors(from, t.at).addScaledVector(t.velocity, dt)
      sweep.copy(travel).addScaledVector(t.velocity, -elapsed)
      const fraction = contact(relative, sweep, t.radius)
      if (fraction < this.fraction || !hit && fraction === 1) {
        this.fraction = fraction
        hit = t
      }
    }
    return hit
  }

  private flash(at: Vector3, kind: Flash['kind'], size: number, attitude?: Quaternion) {
    if (this.flashes.length >= 24) this.flashes.shift()
    const duration = kind === 'Breakup' ? 1.5 : kind === 'Explosion' ? 0.72 : 0.24
    this.flashes.push({ at: at.clone(), kind, size, attitude, age: 0, duration })
  }

  private damage(target: Target, point: Vector3, shields: number, hull: number) {
    const shielded = 'shield' in target && target.shield > 0
    if ('shield' in target) {
      if ('lane' in target) target.flash = 0.16
      else target.hit()
      const stopped = Math.min(shields, target.shield)
      target.shield -= stopped
      hull *= 1 - stopped / shields
      this.stats.dealt += stopped + Math.min(hull, target.hull)
    }
    target.hull = Math.max(0, target.hull - hull)
    if (!target.hull) {
      this.explosions++
      if ('shield' in target) this.survival?.kill()
      if (target instanceof Fighter) {
        this.flash(target.at, 'Breakup', target.radius, target.attitude)
      } else this.flash(this.location(target), 'Explosion', target.radius)
      if (!('shield' in target)) target.radius = 0
    } else if (!this.beaming || !this.flashes.some(f => f.age < 0.075)) {
      this.flash(point, shielded ? 'Shield' : 'Impact', 0.085)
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

  private advanceBolts(dt: number) {
    this.threat = undefined
    this.timeToImpact = Infinity
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]!
      const { at, velocity, guide, kind } = b
      const elapsed = Math.min(dt, b.life)
      const incoming = kind === 'Return fire' || kind === 'Enemy torpedo'
      b.life -= elapsed
      // Translate outgoing shots to the same frame as the moving targets before guidance.
      if (!incoming) at.sub(drift)
      if (guide?.hull && guide.radius) {
        path.subVectors(this.location(guide), at).setLength(velocity.length())
        velocity.lerp(path, 1 - Math.exp(-elapsed * 10)).setLength(8)
      }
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
          if (obstacle.rock) this.damage(obstacle.rock, start, 0, kind === 'Enemy torpedo' ? 36 : 12)
          else this.flash(start, 'Impact', 0.18)
          b.life = 0
        } else if (pilot <= 1) {
          this.impact.copy(at).addScaledVector(path, pilot)
          if (!this.impact.lengthSq()) this.impact.copy(path).negate()
          this.takeHit(kind === 'Enemy torpedo' ? 20 : 12)
          b.life = 0
        } else if (!obstacle && eta <= b.life && eta < this.timeToImpact) {
          this.threat = b
          this.timeToImpact = eta
        }
        at.add(path)
      } else {
        const target = this.trace(at, path, elapsed, dt)
        at.addScaledVector(path, this.fraction)
        if (target) {
          b.life = 0
          const before = this.stats.dealt
          if (kind === 'Photon torpedoes') {
            this.flash(at, 'Impact', 0.32)
            // Check the blast before removing the rock that stopped the torpedo.
            for (const other of this.targets) {
              if (other === target || !other.hull || !other.radius) continue
              start.copy(this.location(other))
              const scale = 1 - Math.max(0, start.distanceTo(at) - other.radius) / 0.85
              if (scale <= 0) continue
              const shield = this.cover.first(start, segment.subVectors(at, start), 0, this.fraction * elapsed - dt, 'shield' in other ? undefined : other)
              if (!shield || this.cover.fraction >= 1 - 1e-6) this.damage(other, at, 38 * scale, 80 * scale)
            }
            if (!('body' in target)) this.damage(target, at, 48, 150)
          } else if ('body' in target) this.flash(at, 'Impact', 0.085)
          else this.damage(target, at, 18, 30)
          // A single torpedo can hit several enemies, even when it strikes a rock first.
          if (this.stats.dealt > before) this.stats.weapons[kind].hits++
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
    const pressed = this.tap || this.held.size > 0
    if (this.tap && this.selected === 'Phasers') this.pulse = 0.13
    this.tap = false
    this.beaming = false
    if (this.hot || this.result || this.blockedBy) {
      this.pulse = this.rounds = 0
      return
    }
    if (this.selected === 'Phasers' && (pressed || this.pulse > 0)) {
      this.beaming = true
      this.pulse -= dt
      this.heat += dt * 0.51
      this.beam.copy(aim).multiplyScalar(RANGE)
      const target = this.trace(origin, this.beam)
      this.beam.multiplyScalar(this.fraction)
      if (target && !('body' in target)) this.damage(target, this.beam, 135 * dt, 61 * dt)
      if (target && 'shield' in target) this.stats.weapons.Phasers.hits += dt
    } else if (this.selected === 'Photon torpedoes' && pressed && !this.torpedo) {
      this.bolts.push({ kind: this.selected, at: new Vector3(), velocity: nose.clone().multiplyScalar(8), guide: this.lock, life: RANGE / 8 })
      this.launches++
      this.torpedo = 1.35
      this.heat += 0.25
    } else if (this.selected === 'Burst lasers' && (pressed || this.rounds) && !this.burst) {
      if (!this.rounds) this.rounds = 3
      this.bolts.push({ kind: this.selected, at: new Vector3(), velocity: aim.clone().multiplyScalar(LASER_SPEED), life: RANGE / LASER_SPEED })
      this.lasers++
      this.burst = --this.rounds ? 0.085 : 0.43
      this.heat += 0.063
    } else return
    if (this.drill) this.stats.weapons[this.selected].fired += this.selected === 'Phasers' ? dt : 1
    this.engaged = true
    if (this.heat >= 1) {
      this.heat = 1
      this.hot = true
      this.pulse = this.rounds = 0
    }
  }

  step(dt: number, impulse: Vector3, previous: ReadonlyMap<State, Vector3>) {
    if (this.selected && (this.block || this.drill && this.drillBlock)) this.safe()
    if (!this.selected && !this.heat && !this.torpedo && !this.burst) return
    this.heat = Math.max(0, this.heat - dt * (this.hot ? 0.39 : 0.21))
    if (this.heat < 0.26) this.hot = false
    this.torpedo = Math.max(0, this.torpedo - dt)
    this.burst = Math.max(0, this.burst - dt)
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
      f.at.sub(drift)
      f.age += dt
      if (f.age > f.duration) this.flashes.splice(i, 1)
    }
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
    this.advanceBolts(dt)
    this.acquire()
    if (!this.countdown && (!this.drill || this.remaining)) this.shoot(dt)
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
