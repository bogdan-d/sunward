// The visible atmosphere: single scattering marched along the view ray, plus a cheap stand-in for light
// that has bounced more than once. Outputs premultiplied colour and how much of the view it blocks.
uniform float uTop;
uniform vec3 uAxes;
uniform mat3 uSpin;
uniform vec3 uEye;
uniform float uForward;  // how strongly haze throws light forwards
uniform float uBounce;
uniform float uCut;             // the wedge cut out of the world below; see cut.glsl
uniform mat3 uCutFrame;
varying vec3 vPoint;

void main() {
  // squash space until the planet is a unit sphere, and set off from where the ray enters the air: the eye may be so
  // far away that the arithmetic would lose the planet
  mat3 toBody = transpose(uSpin);
  vec3 o = toBody * vPoint / uAxes, d = normalize(toBody * (vPoint - uEye) / uAxes), sun = normalize(toBody * uSunDir / uAxes);
  float b = dot(o, d), oo = dot(o, o);
  float outer = b * b - oo + uTop * uTop;
  if (outer <= 0.0) discard;
  float t0 = max(-b - sqrt(outer), 0.0), t1 = -b + sqrt(outer);
  float inner = b * b - oo + 1.0;
  bool ground = inner > 0.0 && b < 0.0;
  if (ground) t1 = -b - sqrt(inner);
  if (t1 <= t0) discard;

  vec3 depth = vec3(0.0), single = vec3(0.0), singleMie = vec3(0.0), many = vec3(0.0);
  float last = t0;
  for (int i = 1; i <= STEPS; i++) {
    // put the samples where the air is densest: by the ground, or at the ray's lowest point
    float s = float(i) / float(STEPS), x = 2.0 * s - 1.0;
    s = ground ? 1.0 - (1.0 - s) * (1.0 - s) : 0.5 + 0.5 * sign(x) * pow(abs(x), 1.6);
    float t = t0 + (t1 - t0) * s, dt = t - last;
    vec3 p = o + d * (last + 0.5 * dt);
    last = t;
    float r = length(p), h = max(r - 1.0, 0.0), c = dot(p, sun) / r;
    float gas = exp(-h / uRayleighHeight) * dt / uRayleighHeight;
    float haze = exp(-h / uMieHeight) * dt / uMieHeight;
    float ozone = h > 0.0024 && h < 0.0055 ? dt / 0.0031 : 0.0;
    vec3 slab = uRayleigh * gas + (uMie + uMieAbsorb) * haze + uOzone * ozone;
    vec3 here = exp(-(depth + 0.5 * slab));
    float horizon = -sqrt(max(0.0, 1.0 - 1.0 / (r * r)));
    vec3 lit = here * exp(-min(airDepth(h, max(c, horizon)), 50.0)) * smoothstep(horizon - 0.012, horizon + 0.012, c);
    single += lit * gas;
    singleMie += lit * haze;
    many += here * (uRayleigh * gas + uMie * haze) * smoothstep(-0.28, 0.35, c) * exp(-0.25 * airDepth(h, max(c, 0.05)));
    depth += slab;
  }
  float cosine = dot(d, sun), g = uForward;
  float rayleigh = 0.0596831 * (1.0 + cosine * cosine);
  float mie = 0.1193662 * (1.0 - g * g) * (1.0 + cosine * cosine) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * cosine, 1e-4), 1.5));
  vec3 middle = uSpin * ((o + d * mix(t0, t1, ground ? 1.0 : 0.5)) * uAxes);
  vec3 color = (single * uRayleigh * rayleigh + singleMie * uMie * mie + many * uBounce * 0.0795775) * 4.24 * sunlight(middle);
  float veil = 1.0;
  behind = ground ? 0.3 * max(dot(o + d * t1, sun), 0.0) : 0.0; // see paint.ts
  if (ground && uCut > 0.0) {
    vec3 at = uSpin * ((o + d * t1) * uAxes);
    if (dot(at, uCutFrame[1]) > 0.0 && atan(abs(dot(at, uCutFrame[0])), dot(at, uCutFrame[2])) < uCut * 0.82) veil = 0.0;
  }
  gl_FragColor = vec4(color, 1.0 - dot(exp(-depth), vec3(0.3333))) * veil;
}
