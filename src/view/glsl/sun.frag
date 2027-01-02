// The Sun's face, somewhere between what a filtered telescope and an ultraviolet observatory would show.
#define REGIONS 7
uniform float uTime;
uniform vec3 uStar; // colour of the star
uniform float uWhite; // 1 for a star so hot that its orange shades turn white

uniform vec3 uEye;
uniform vec4 uRegions[REGIONS]; // active regions: direction and size
uniform float uDim;             // 1 far away and blinding, towards 0 up close
uniform vec4 uTide;
uniform float uCore;
uniform float uCompact;
uniform vec4 uFace; // how fine its pattern is, how many spots it has, how strong the pattern is, and where in the noise it lies
varying vec3 vLocal, vPoint, vNormal;

vec3 plasma(float t) {
  vec3 c = mix(vec3(0.10, 0.006, 0.0), vec3(0.62, 0.075, 0.004), smoothstep(0.0, 0.34, t));
  c = mix(c, vec3(1.0, 0.27, 0.025), smoothstep(0.26, 0.56, t));
  c = mix(c, vec3(1.25, 0.60, 0.13), smoothstep(0.50, 0.82, t));
  return mix(c, vec3(1.6, 1.25, 0.72), smoothstep(0.78, 1.35, t));
}

vec3 tint(vec3 c) { return mix(c, vec3(dot(c, vec3(0.48, 0.38, 0.14))) * 1.25, uWhite) * uStar; }

// thin bright lines where cells meet
float ridge(vec3 p) { float n = 1.0 - abs(noise(p)) * 1.9; return n * n; }

void main() {
  if (inWedge(vPoint)) {
    vec4 seen = inside(uEye, vPoint, uTime);
    if (seen.a < 0.5) discard;
    gl_FragColor = seen;
    return;
  }
  vec3 p = normalize(vLocal), view = normalize(uEye - vPoint);
  float mu = max(dot(normalize(vNormal), view), 0.0);
  vec3 g = p * uFace.x + uFace.w * vec3(7.3, 3.1, 5.7);
  float t = uTime * 0.03 + 0.19 * uTide.w + 0.10 * (1.0 - uCore);
  // A compact photosphere has a smooth, hot continuum with a dim limb.
  if (uCompact > 0.99 && uTide.w < 0.05) {
    float cells = noise(p * 18.0 + t) * 0.12 + noise(p * 82.0 - t) * 0.07;
    float light = (0.25 + 0.95 * mu + cells) * (1.0 + 1.7 * uDim);
    gl_FragColor = vec4(uStar * light * mix(vec3(0.55, 0.75, 1.0), vec3(1.0), mu), 1.0);
    return;
  }
#ifdef LEAN
  const int FEW = 2, MANY = 3;
  vec3 warp = noises(g * 5.0 + t), curl = noises(g * 17.0 + warp * 1.5 - t);
#else
  const int FEW = 3, MANY = 4;
  vec3 warp = vec3(noise(g * 5.0 + t), noise(g * 5.0 + 13.0 - t), noise(g * 5.0 + 29.0 + t));
  vec3 curl = vec3(noise(g * 17.0 + warp * 1.5 - t), noise(g * 17.0 + 7.0 + t), noise(g * 17.0 + 19.0 - t));
#endif

  float broad = fbm(g * 2.2 + warp * 0.3, FEW);
  float mottle = fbm(g * 9.0 + warp * 1.4 + t * 0.6, MANY);
  float web = ridge(g * 21.0 + warp * 2.0 + curl * 0.8 + t) * 0.6 + ridge(g * 47.0 + curl * 2.2 - t * 2.0) * 0.4;
  float grain = noise(g * 105.0 + curl * 3.0 + vec3(0.0, t * 12.0, 0.0)) * 0.55 + noise(g * 230.0 + curl * 4.0 - vec3(t * 20.0)) * 0.45;

  float heat = 0.40 + broad * 0.24 + mottle * 0.42 + (web - 0.45) * 0.30 + grain * 0.13;

  // filaments: long cool threads of gas hanging above the surface
  float along = noise(g * vec3(3.0, 5.5, 3.0) + warp * 0.9 + 40.0);
  float thread = (1.0 - smoothstep(0.008, 0.050, abs(along + curl.x * 0.035))) * smoothstep(0.10, 0.42, noise(g * 3.6 + 71.0));
  heat -= thread * 0.30 * uFace.y;
  heat = mix(0.62, heat, uFace.z);

  float umbra = 0.0;
  if (uFace.y > 0.0) for (int i = 0; i < REGIONS; i++) {
    vec3 c = uRegions[i].xyz;
    float size = uRegions[i].w, away = length(p - c) / size;
    if (away > 3.4) continue;
    float ragged = away + 0.55 * warp.x + 0.40 * curl.y;
    float strands = ridge(p * 38.0 + curl * 4.5 + vec3(0.0, 0.0, t * 5.0));
    heat += uFace.y * exp(-ragged * ragged * 1.0) * (0.16 + 0.75 * strands);
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), c));
    float a = length(p - c - side * size * 0.42) / (size * 0.20), b = length(p - c + side * size * 0.38 + vec3(0.0, size * 0.06, 0.0)) / (size * 0.13);
    float edge = 0.30 * noise(p * 7.0 / size) + 0.16 * noise(p * 19.0 / size);
    umbra = max(umbra, max((1.0 - smoothstep(0.55, 1.35, a + edge)), (1.0 - smoothstep(0.5, 1.35, b + edge))));
  }
  heat = mix(heat, 0.05 + 0.10 * web + 0.05 * grain, umbra * 0.95 * uFace.y);

  // The pointed end frays first. Cooler, less dense patches go with the stream before the hot knots.
  if (uTide.w > 0.0) {
    float end = dot(vPoint, uTide.xyz);
    float strip = 1.0 - uCore + 0.68 * uTide.w * smoothstep(-1.65, 0.95, end);
    float gas = 0.53 + 0.26 * broad + 0.23 * mottle + 0.20 * heat;
    if (gas < strip) discard;
    heat += 0.6 * strip * (1.05 - gas);
  }
  float limb = pow(1.0 - mu, 2.6);
  vec3 near = plasma(heat + limb * 0.30) * (0.92 + 0.50 * limb);
  near *= mix(1.0, 0.22 + 0.62 * mu, uWhite); // a hot star dims towards its edge
  // from far off the detail burns out into a hot, slightly mottled disc
  vec3 far = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.80, 0.46), pow(mu, 0.45)) * (1.9 + 4.2 * heat * mu);
  gl_FragColor = vec4(tint(mix(near, far, uDim)), 1.0);
}
