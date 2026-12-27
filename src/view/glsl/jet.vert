// A single camera-facing ribbon along both poles. Project its width separately for each eye.
varying vec3 vJet;
void main() {
  float z = 2.0 * uv.y - 1.0, x = 2.0 * uv.x - 1.0;
  vec3 axis = modelViewMatrix[2].xyz;
  vec3 base = modelViewMatrix[3].xyz;
  vec3 side = cross(axis, -base);
  side /= max(length(side), 1e-8);
  vec3 p = base + 2.25 * z * axis;
  float width = 0.045 + 0.11 * abs(z);
  p += side * x * width * length(axis);
  vJet = vec3(x, z, dot(normalize(axis), normalize(-base)));
  gl_Position = projectionMatrix * vec4(p, 1.0);
}
