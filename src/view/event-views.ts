import { Scene, type Group } from 'three'
import type { Viewpoint } from '../app.ts'
import type { Moment } from '../data/moments.ts'
import type { World } from '../sim/world.ts'
import type { Study } from '../sim/scenarios.ts'
import { eclipseComparison } from '../sim/eclipse-experiment.ts'
import { DoubleEclipse } from './double-eclipse.ts'
import { LunarViews } from './lunar-views.ts'
import { Parade } from './parade.ts'
import { PhobosTransit } from './phobos-transit.ts'
import { SolarEclipse } from './solar-eclipse.ts'
import { TelescopeSky } from './telescope-sky.ts'
import type { Stage } from './stage.ts'

/** One sky at a time, keeping the headset controls and the spectator's own head tracking. */
export class EventViews {
  private readonly sky = new Scene()
  private active?: Group
  private eclipse?: SolarEclipse
  private double?: DoubleEclipse
  private parade?: Parade
  private lunar?: LunarViews
  private transit?: PhobosTransit
  private telescope?: TelescopeSky

  update(stage: Stage, world: World, moment: Moment | null, view: Viewpoint, study?: Study, trial?: Moment['eclipse'], original = false) {
    let group: Group | undefined
    let fov = 52
    const up = stage.headset.on ? 0 : stage.rig.room.up
    if (view === 'camera' && stage.headset.on && moment?.from) {
      this.telescope ??= new TelescopeSky()
      this.telescope.update(world, moment)
      group = this.telescope.group
    } else if (view === 'ground' && study === 'double' && world.get('earth').exists) {
      if (up > 0.1) fov = 78
      this.double ??= new DoubleEclipse()
      this.double.update(world)
      group = this.double.group
    } else if (view === 'ground' && (moment?.eclipse || trial) && world.get('earth').exists) {
      this.eclipse ??= new SolarEclipse()
      this.eclipse.update(world.ut, trial ?? moment?.eclipse, 'framed', trial && !original ? eclipseComparison(world, trial).changed : undefined)
      group = this.eclipse.group
    } else if (view === 'ground' && (moment?.scene === 'earthrise' || moment?.scene === 'sunsets')) {
      this.lunar ??= new LunarViews()
      this.lunar.update(world, moment.scene)
      group = this.lunar.group
      if (moment.scene === 'earthrise' && up) fov = up > 0.1 ? 78 : 62
    } else if (view === 'ground' && moment?.scene === 'phobos') {
      this.transit ??= new PhobosTransit()
      this.transit.update(world.ut)
      group = this.transit.group
    } else if (moment?.scene === 'parade' && (view === 'chart' || view === 'ground')) {
      this.parade ??= new Parade()
      const aspect = stage.rig.camera.aspect
      // The guide lifts the centre on small screens. Leave space above the northern rim for the compass label.
      const height = up > 0.1 ? 0.22 : up ? 0.32 : 0.425
      const extent = stage.headset.on ? 0.8 : Math.min(height, aspect * 0.51)
      if (view === 'ground') fov = 64
      this.parade.update(world, stage.sky.data, view === 'chart' ? extent : 0)
      group = this.parade.group
    }
    if (this.active !== group) {
      if (this.active) this.sky.remove(this.active)
      if (group) this.sky.add(group)
      this.active = group
    }
    stage.rig.panoramaFov = group ? fov : 0
    stage.panorama = group ? this.sky : null
  }
}
