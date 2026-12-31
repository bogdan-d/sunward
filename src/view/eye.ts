import type { Object3D, Vector3 } from 'three'

/**
 * Keep `eye` where the camera is, seen from `group` and in its own size. This happens just before each part is drawn,
 * because a headset has everything drawn twice, for two eyes.
 */
export function trackEye(group: Object3D, eye: Vector3) {
  group.traverse((o) => {
    o.onBeforeRender = (_renderer, _scene, camera) => void eye.setFromMatrixPosition(camera.matrixWorld).sub(group.position).divideScalar(group.scale.x)
  })
}
