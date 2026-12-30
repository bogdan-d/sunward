uniform float uFall, uTurn, uLight, uDisk, uOrbit;
varying vec3 vLight;

void main() {
  // Start each grain in the envelope. The inner shells settle first.
  float r = 0.1 + 0.87 * position.x, z = 2.0 * position.z - 1.0;
  float settle = smoothstep(0.12 * r, 0.68 + 0.32 * r, uFall);
  float a = 6.2831853 * position.y - uTurn * (2.4 - 1.4 * r) - uOrbit / (r * sqrt(r));
  float shell = sqrt(r);
  float width = mix(shell * sqrt(1.0 - z * z), uDisk * r, settle);
  float h = mix(z * shell, (0.125 * z + 0.026 * sin(2.0 * a + 5.0 * r)) * uDisk * r, settle);
  vec4 p = modelViewMatrix * vec4(width * cos(a), h, width * sin(a), 1.0);
  float gap = smoothstep(0.01, 0.05, abs(r - 0.4)) * smoothstep(0.02, 0.07, abs(r - 0.69));
  float range = length(p.xyz) / length(modelViewMatrix[0].xyz);
  float light = mix(0.22, gap, settle) * (0.35 + 0.65 * uLight) * smoothstep(0.02, 0.3, range);
  float size = projectionMatrix[1][1] * mix(1.25, 3.2 * uDisk, settle) / max(range, 0.01);
  gl_PointSize = clamp(1.0 + size, 1.0, 9.0);
  vLight = mix(vec3(1.0, 0.47, 0.12), vec3(0.49, 0.69, 1.0), r) * light * min(0.54, 0.1 * size);
  gl_Position = projectionMatrix * p;
}
