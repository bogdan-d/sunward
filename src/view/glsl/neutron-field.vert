attribute vec4 aArc; // along, across, strand, eruption (-1 for quiet field)
uniform float uTime, uActive, uAge, uHeat;

void main() {
  float s = aArc.x, k = aArc.z;
  bool quiet = aArc.w < 0.0;
  if (!quiet && (aArc.w != uActive || uHeat == 0.0)) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  vec3 n = normalize(position);
  vec3 tangent = 3.0 * n.y * n - vec3(0.0, 1.0, 0.0);
  float bend = sin(3.14159265 * s);
  if (quiet) {
    float wave = cos(13.0 * s + 2.40 * k - 1.57079633 * uTime);
    float bead = pow(0.5 + 0.5 * wave, 6.0);
    float glow = (0.10 + 0.24 * bead) * (0.72 + 0.28 * cos(5.0 * s + k));
    vec3 tint = mix(vec3(0.61, 0.23, 1.0), vec3(0.10, 0.85, 1.0), bend);
    ribbon(position, tangent, aArc.y, 0.045 + 0.014 * bend, tint * glow, 0.95);
    return;
  }

  // A front runs from one foot to the other. The strands it lights lift and twist, staying pinned at both ends.
  float travel = (uActive == 0.0 ? s : 1.0 - s);
  float delay = uAge - 1.65 - 5.2 * travel;
  float rise = smoothstep(-0.55, 0.6, delay);
  float shock = exp(-3.8 * delay * delay);
  float phase = 13.0 * s + 2.40 * k - 1.55 * uAge;
  float flutter = sin(phase + 0.43 * sin(31.0 * s + k));
  float lift = uHeat * bend * bend * rise;
  vec3 at = position + lift * (n * (0.27 + 0.11 * flutter) + vec3(n.z, 0.0, -n.x) * (0.12 * cos(phase)));
  bool veil = k == 0.0;
  float width = (veil ? 0.28 : 0.04 + 0.024 * fract(k * 0.382)) * (0.7 + 0.64 * bend + 0.60 * shock);
  float glow = uHeat * (0.024 + 0.35 * rise + 1.35 * shock) * (0.77 + 0.23 * flutter);
  vec3 fire = mix(vec3(1.0, 0.088, 0.029), vec3(1.0, 0.56, 0.14), 0.5 + 0.5 * flutter);
  ribbon(at, tangent, aArc.y, width, mix(fire, vec3(1.0, 0.81, 0.52), shock) * glow, veil ? 0.0 : 0.87);
}
