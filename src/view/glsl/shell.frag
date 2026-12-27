// The visible atmosphere, on a shell around the world.
uniform vec3 uEye;
uniform float uCut;             // the wedge cut out of the world below; see cut.glsl
uniform mat3 uCutFrame;
uniform float uGap;             // how far the ground's faces fall short of a sphere; see ball.ts
varying vec3 vPoint;

void main() {
  // squash space until the planet is a unit sphere, and set off from where the ray enters the air: the eye may be so
  // far away that the arithmetic would lose the planet
  mat3 toBody = transpose(uSpin);
  vec3 o = toBody * vPoint / uAxes, d = normalize(toBody * (vPoint - uEye) / uAxes);
  float b = dot(o, d), oo = dot(o, o);
  float outer = b * b - oo + uTop * uTop, inner = b * b - oo + 1.0, pixel = fwidth(inner);
  if (outer <= 0.0) discard;
  float t0 = max(-b - sqrt(outer), 0.0), t1 = -b + sqrt(outer);
#ifdef VEILED
  // the ground wears it already, see body.vert; but its straight edges cut a little off the rim
  if (inner > uGap + 0.6 * pixel && b < 0.0) discard;
  const bool ground = false;
#else
  bool ground = inner > 0.0 && b < 0.0;
#endif
  if (ground) t1 = -b - sqrt(inner);
  if (t1 <= t0) discard;

  vec4 seen = scatter(o, d, t0, t1, ground, STEPS);
  float veil = 1.0;
  behind = 0.0; // see paint.ts
  if (ground) for (int i = 0; i < uStarCount; i++) {
    vec3 sun = normalize(toBody * uDirection[i] / uAxes);
    behind += 0.3 * max(dot(o + d * t1, sun), 0.0) * dot(uIntensity[i], vec3(0.3333));
  }
  if (ground && uCut > 0.0) {
    vec3 at = uSpin * ((o + d * t1) * uAxes);
    if (dot(at, uCutFrame[1]) > 0.0 && atan(abs(dot(at, uCutFrame[0])), dot(at, uCutFrame[2])) < uCut * 0.82) veil = 0.0;
  }
  gl_FragColor = seen * veil;
}
