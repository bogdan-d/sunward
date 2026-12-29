uniform vec3 uTint, uFoot;
uniform float uHeat, uLight;
uniform bool uMagnetar;
varying vec3 vLocal, vNormal, vRay;

void main() {
  vec3 p = normalize(vLocal);
  float mu = abs(dot(normalize(vNormal), normalize(vRay)));
  float pixel = length(fwidth(p));

  // Coloured as through a filter. The faults stay in the rotating crust, including at the seam and poles.
  float continent = noise(p * 3.6);
  vec3 q = p * 8.0 + 1.45 * continent + 0.35 * sin(11.0 * p.yzx);
  float cells = noise(q), seams = noise(q * 2.45 + cells);
  float grain = noise(6.7 * q + 1.3 * seams) * (1.0 - smoothstep(0.35, 0.95, 54.0 * pixel));
  float fault = cells + 0.26 * seams + 0.08 * grain;
  float width = 0.018 + 0.48 * fwidth(fault);
  float crack = (1.0 - smoothstep(0.0, width, abs(fault))) * 0.018 / width;
  float hot = smoothstep(-0.4, 0.55, continent + 0.54 * cells + 0.17 * grain);
  float thread = exp(-12.0 * abs(fault)) + 2.5 * crack;

  vec3 base = uMagnetar ? vec3(0.036, 0.008, 0.065) : vec3(0.014, 0.027, 0.105);
  vec3 fire = uMagnetar ? vec3(1.7, 0.43, 0.056) : vec3(0.28, 0.88, 1.4);
  vec3 crust = base + uTint * (0.095 + 0.47 * hot + 0.057 * grain);
  crust += fire * thread * (0.025 + 0.36 * hot * hot) * (uMagnetar ? 1.7 : 0.65);
  crust *= 0.42 + 0.66 * mu;

  // The two ends of the same bundle of field lines heat matching patches on the star.
  float d = length(vec3(p.x, abs(p.y), p.z) - uFoot);
  float spot = exp(-25.0 * d * d) + 0.42 * exp(-5.0 * d * d);
  float cap = uMagnetar ? 0.0 : 0.8;
  crust += (fire + vec3(0.7)) * spot * (cap + 2.4 * uHeat) * (0.85 + 0.35 * seams);
  float limb = 1.0 - mu;
  crust += (uTint + 0.20) * (0.13 * pow(limb, 3.0) + 0.94 * pow(limb, 10.0));
  gl_FragColor = vec4(crust * uLight * (gl_FrontFacing ? 1.0 : 0.25), 1.0);
}
