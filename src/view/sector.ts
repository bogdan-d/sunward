import { DoubleSide, Mesh, PlaneGeometry } from 'three'
import { sector, type Sector } from '../sim/alignment.ts'
import type { World } from '../sim/world.ts'
import { additive, paint } from './paint.ts'
import type { Stage } from './stage.ts'

/** In the ecliptic plane, draw both bounding rays, a translucent sector and 5° graduations. */
export class SectorView {
  private half = { value: 0 }
  readonly mesh = new Mesh(new PlaneGeometry(2.1, 2.1).rotateX(-Math.PI / 2), paint({
    ...additive, side: DoubleSide, forceSinglePass: true, uniforms: { halfWidth: this.half, original: { value: false } },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = vec2(position.x, -position.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float halfWidth;
      uniform bool original;
      void main() {
        float r = length(p);
        float px = max(fwidth(r), 0.0001);
        float a = abs(atan(p.y, p.x));
        float d = (a - halfWidth) * r;
        float edge = 1. - smoothstep(0., 1.6*px, abs(d));
        float inside = 1. - smoothstep(-px, px, d);
        float tick = abs(fract((a - halfWidth) * 11.459156 + .5) - .5) * .087266;
        float rim = 1. - smoothstep(0., px * 1.4, abs(r - .98));
        float marks = (1. - smoothstep(0., px, tick)) * smoothstep(.948, .958, r);
        float strength = (inside * (.028 + .06*r + .37*rim + .21*marks) + .65*edge)
          * (1. - smoothstep(1., 1.+px, r)) * smoothstep(.025,.16,r);
        gl_FragColor = vec4((original ? vec3(.63,.27,1.) : vec3(.29,.83,1.)) * strength, 1.);
      }`,
  }))

  arc: Sector | null = null
  constructor(original = false) {
    this.mesh.visible = false
    this.mesh.material.uniforms.original!.value = original
  }

  update(stage: Stage, world: World, active: boolean) {
    const arc = this.arc = active ? sector(world) : null
    this.mesh.visible = !!arc
    if (!arc) return
    const sun = stage.get('sun')
    this.mesh.position.copy(sun.rel)
    this.mesh.scale.setScalar(stage.get('neptune').at.distanceTo(sun.at) * 1.09)
    this.mesh.rotation.y = arc.start + arc.width / 2
    this.half.value = arc.width / 2
  }
}
