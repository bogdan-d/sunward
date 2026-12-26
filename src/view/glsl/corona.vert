uniform float uExtent; // half width in solar radii
varying vec3 vRay;
uniform vec3 uEye;
uniform mat3 uFacing;

void main() {
  vec3 p = uFacing * (position * uExtent);
  vRay = p - uEye;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
