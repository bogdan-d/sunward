uniform float uTop;
uniform vec3 uAxes;
uniform mat3 uSpin;
varying vec3 vPoint;

void main() {
  vPoint = uSpin * (position * uTop * uAxes);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position * uTop, 1.0);
}
