uniform float uPhase, uOffset, uTurn, uLight;
varying vec3 vDust;
varying float vHeight;

void main() {
  vec2 p = vDust.xy;
  float r = max(length(p), 0.001);
  vec2 dir = p / r;
  float a = 6.2831853 * uPhase + uOffset;
  float shadow = smoothstep(0.80, 0.995, dot(dir, vec2(cos(a), -sin(a))));
  // The shadow sweeps independently of the two spiral arms.
  float twist = 5.8 * log(r + 0.13) + uOffset + uTurn;
  vec2 curl = mat2(cos(twist), sin(twist), -sin(twist), cos(twist)) * dir;
  vec3 q = vec3(3.2 * curl, 17.0 * r + 0.35 * vHeight);
  float grit = noise(q) + 0.46 * noise(q * 3.1 + 1.7) + 0.22 * noise(q * 8.5);
  float arms = smoothstep(0.4, 1.0, abs(curl.x + 0.21 * grit));
  float lane = r + 0.009 * grit;
  float gaps = smoothstep(0.009, 0.049, abs(lane - 0.40)) * smoothstep(0.018, 0.067, abs(lane - 0.69));
  float bands = 0.72 + 0.21 * sin(83.0 * lane + 0.9 * curl.y) + 0.36 * grit;
  float skin = smoothstep(0.05, 0.54, abs(vHeight));
  float edge = smoothstep(0.08, 0.12, r) * (1.0 - smoothstep(0.92, 1.0, lane));
  float scatter = (0.085 + 0.91 * gaps) * (0.7 + 0.62 * arms) * max(0.18, bands);
  vec3 colour = mix(vec3(1.0, 0.24, 0.047), vec3(1.0, 0.64, 0.25), smoothstep(0.1, 0.38, r));
  colour = mix(colour, vec3(0.36, 0.61, 1.0), smoothstep(0.5, 1.0, r + 0.09 * grit));
  float light = (0.11 + skin) * (1.0 - 0.84 * shadow) * (0.17 + 0.078 / (r * r + 0.026));
  float opacity = edge * (0.26 + 0.70 * gaps) * clamp(0.85 + 0.3 * grit, 0.55, 1.0);
  if (opacity < 0.01) discard;
  gl_FragColor = vec4(colour * scatter * light * (0.16 + 0.84 * uLight), opacity);
}
