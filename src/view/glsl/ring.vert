uniform mat3 uSpin;
varying vec3 vPoint;
varying vec2 vPlane;

void main() {
  vPlane = position.xz;
  vPoint = uSpin * position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
