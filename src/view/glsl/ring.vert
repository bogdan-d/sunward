uniform mat3 uSpin;
#ifdef DEBRIS
uniform vec4 uDebris;
uniform mat3 uDebrisFrame;
#endif
varying vec3 vPoint;
varying vec2 vPlane;

void main() {
  #ifdef DEBRIS
  // Stretch the two rims of the unit annulus without rebuilding its geometry each frame.
  vPlane = position.xz * (length(position.xz) < 1.5 ? uDebris.x : 0.5 * uDebris.y);
  vPoint = uDebrisFrame * vec3(vPlane.x, 0.0, vPlane.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint, 1.0);
  #else
  vPlane = position.xz;
  vPoint = uSpin * position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #endif
}
