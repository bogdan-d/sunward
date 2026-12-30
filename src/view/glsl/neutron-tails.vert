uniform float uPhase, uPower, uRadius, uSpread, uRed, uAsymmetry, uCollapse;

// Two tidal arms peel off, shear and coast into the slower equatorial ejecta.
void main() {
  float id = float(gl_InstanceID), k = floor(id * 0.5);
  float s = uv.y;
  vec3 seed = fract(k * vec3(0.75488, 0.61803, 0.43213)) - 0.5;
  float curl = sin(13.0 * s - uSpread * 3.0 + k);
  float clump = 0.62 + 0.23 * curl + 0.15 * sin(36.0 * s + curl * 2.0 + k);
  float arm = mod(id, 2.0);
  float pull = uAsymmetry * (2.0 * arm - 1.0);
  float a = uPhase + 3.14159265 * arm - s * (2.9 + 2.3 * uSpread + 0.46 * seed.x);
  // Wind the roots of the arms into a hot inner disk as the core goes dark.
  float disk = uCollapse * (1.0 - smoothstep(0.0, 0.28, s)) * (1.0 - uSpread);
  a += 6.28 * disk;
  a += 0.21 * seed.y + 0.054 * curl;
  vec3 d = vec3(cos(a), 0.0, -sin(a));
  float r = uRadius + (1.56 + 2.82 * uSpread) * (1.0 + pull) * s + 0.28 * seed.x;
  vec3 p = r * d;
  p.y = (0.30 * seed.z + 0.039 * curl) * r;
  bool cloud = mod(k, 5.0) == 0.0;
  float width = (cloud ? 0.26 : 0.033) * (0.44 + 0.6 * r) * (0.86 + 0.4 * curl);
  float glow = clump * clump * uPower * (1.0 + 2.4 * pull) * (1.0 - smoothstep(0.70, 1.0, s));
  glow *= mix(1.0, smoothstep(0.02, 0.57, s), uSpread);
  vec3 blue = mix(vec3(0.08, 0.32, 1.0), vec3(0.56, 0.91, 1.0), clump);
  vec3 fire = mix(vec3(1.0, 0.025, 0.048), vec3(1.0, 0.47, 0.042), clump * clump);
  vec3 light = mix(blue, fire, uRed) * glow + vec3(1.0, 0.34, 0.06) * disk * clump;
  ribbon(p, vec3(-d.z, 0.0, d.x) + 0.38 * d, 2.0 * uv.x - 1.0, width,
         light * (cloud ? 0.26 : 0.53), cloud ? 0.0 : 0.88);
}
