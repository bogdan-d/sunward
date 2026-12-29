attribute vec4 aKnot;
varying vec4 vTrail;

void main() {
  // Cometary knots have bright inward-facing heads. The tails all point away from the dwarf.
  vec3 base = modelViewMatrix[3].xyz;
  vec3 radial = mat3(modelViewMatrix) * aKnot.xyz;
  float scale = length(modelViewMatrix[0].xyz);
  vec3 sight = base + radial;
  sight /= max(length(sight), 1e-8);
  vec3 side = cross(sight, normalize(radial));
  float angle = length(side);
  // Keep the heads visible when looking straight down the tails from near the dwarf.
  if (angle < 1e-5) side = cross(sight, abs(sight.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0));
  side /= max(length(side), 1e-8);
  float x = 2.0 * uv.x - 1.0, t = 1.18 * uv.y - 0.18;
  float size = aKnot.w, width = size * (0.88 + 0.75 * t);
  vec3 seen = base + radial * (1.0 + t * (0.14 + 25.0 * size));
  seen += scale * (side * x * width + cross(side, sight) * size * 4.0 * t * (1.0 - smoothstep(0.0, 0.45, angle)));
  vTrail = vec4(x, t, size, smoothstep(0.0, 4.0 * size, length(seen) / scale));
  gl_Position = projectionMatrix * vec4(seen, 1.0);
}
