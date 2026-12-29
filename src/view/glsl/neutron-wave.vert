attribute float aPhase;
uniform float uTime, uRadius, uContact;

// Two crests per revolution. Each point remembers the phase when it left the binary.
void main() {
  float id = float(gl_InstanceID), k = floor(id * 0.5);
  float s = uv.y, delay = 4.5 * s;
  float angle = aPhase + 3.14159265 * mod(id, 2.0) + 0.038 * (k - 1.0);
  vec3 d = vec3(cos(angle), 0.0, -sin(angle));
  float r = uRadius + 6.4 * s;
  vec3 p = d * r;
  p.y = 0.07 * sin(2.0 * angle) + 0.035 * (k - 1.0);
  float fade = (1.0 - smoothstep(0.0, 0.55, uTime - delay - uContact)) * (1.0 - smoothstep(0.13, 1.0, s));
  float strength = fade / (0.38 + 2.8 * s);
  bool haze = k == 0.0;
  float width = haze ? 0.43 : k == 1.0 ? 0.089 : 0.039;
  vec3 colour = mix(vec3(0.27, 0.79, 1.0), vec3(0.28, 0.18, 1.0), smoothstep(0.0, 0.7, s));
  ribbon(p, vec3(-d.z, 0.0, d.x) + 0.21 * d, 2.0 * uv.x - 1.0, width,
         colour * strength * (haze ? 0.074 : 0.28), haze ? 0.0 : 0.84);
}
