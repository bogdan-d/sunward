varying vec3 vAt;
varying vec4 vState;

void main() {
  float age = vState.x, power = vState.y;
  float limb = smoothstep(0.055, 0.16, vState.w);
  if (limb <= 0.0 || dot(vAt.xy, vAt.xy) > 4.0) discard;
  float old = smoothstep(7200.0, 259200.0, age);
  float veins = noise(vAt * vec3(3.0, 4.8, 1.0)) + 0.48 * noise(vAt * 12.0);
  float r = max(0.0, length(vAt.xy) + (0.10 + 0.18 * old) * veins);
  // Hubble's G site: 2,500 km core, 7,500 km inner ring and a heavy southern crescent from 12,000 km.
  float core = 1.12 * exp(-square(r / 0.24));
  float ring = 0.44 * exp(-square((r - 0.625) / 0.066)) * (1.0 - old);
  float south = smoothstep(-0.45, 0.64, -vAt.y + 0.28 * vAt.x + 0.32 * veins);
  float arc = (0.14 + 0.85 * south) * exp(-square((r - 1.13) / (0.23 + 0.14 * old)));
  float haze = (0.43 + 0.23 * old) * exp(-square(r / 0.86)) * (1.0 + 0.52 * veins);
  float soot = min(0.97, core + haze + (ring + arc) * smoothstep(0.16, 0.65, power));
  soot *= smoothstep(260.0, 810.0, age) * (1.0 - smoothstep(7.0, 35.0, age / 86400.0));
  soot *= smoothstep(-0.055, 0.085, vState.z) * (1.0 - smoothstep(1.58, 2.0, length(vAt.xy)));

  // The initial flash lights the clouds. A smaller pulse follows as the plume falls back.
  float heat = exp(-age / 38.0) + 0.13 * exp(-square((age - 550.0) / 155.0));
  float glow = (0.17 + 0.83 * power) * heat * exp(-2.2 * r * r);
  vec3 ash = vec3(0.023, 0.012, 0.009) * max(0.0, vState.z);
  vec3 light = vec3(1.0, 0.30, 0.065) * (0.95 + 6.0 * glow);
  float lit = min(1.0, 3.2 * glow);
  gl_FragColor = vec4(mix(ash, light, lit), limb * max(lit, soot));
}
