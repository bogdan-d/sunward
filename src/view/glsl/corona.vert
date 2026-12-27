uniform float uExtent; // half width in solar radii
#ifdef LEAN
#define SHEET 4.5 // beyond this, no more than one step of 255 is left of it
#else
#define SHEET 1e3
#endif
varying vec3 vRay;
uniform vec3 uEye;

void main() {
  // a sheet that turns to face whoever looks at it
  vec3 forward = normalize(uEye), right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  // for someone inside the corona it is all around, so then the sheet goes on almost for ever
  float range = length(uEye), reach = min(uExtent, SHEET), wide = range < reach ? max(reach, range * 40.0) : reach;
  vec3 p = (right * position.x + cross(forward, right) * position.y) * wide;
  vRay = p - uEye;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
