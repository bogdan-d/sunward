uniform float uExtent; // half width in solar radii
varying vec3 vRay;
uniform vec3 uEye;

void main() {
  // a sheet that turns to face whoever looks at it
  vec3 forward = normalize(uEye), right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 p = (right * position.x + cross(forward, right) * position.y) * uExtent;
  vRay = p - uEye;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
