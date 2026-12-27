// A thin sheet of ice and dust. The map holds its sunlit colour (sRGB) and its opacity seen face-on.
uniform sampler2D uRingMap;
uniform vec2 uRingSpan;  // inner and outer edge, planet radii
uniform mat3 uSpin;
uniform vec3 uAxes;
uniform vec3 uEye;
uniform float uIce;      // 1 for bright icy lumps, 0 for dark fine dust
uniform float uMeasured; // 1 when the colours are photographed brightness, which already includes how full the ring is
uniform float uBright;
uniform float uGrain;
uniform vec4 uArcs;      // Neptune: longitudes of the clumps in its outer ring, radians
uniform float uTime;
varying vec3 vPoint;
varying vec2 vPlane;

// Does the planet stand between p and the Sun?
float planetShadow(vec3 p, vec3 sun) {
  mat3 toBody = transpose(uSpin);
  vec3 o = toBody * p / uAxes, d = normalize(toBody * sun / uAxes);
  float along = dot(o, d);
  if (along > 0.0) return 1.0;
  float miss = sqrt(max(0.0, dot(o, o) - along * along));
  return smoothstep(0.995, 1.004, miss);
}

void main() {
  float r = length(vPlane);
  #ifdef DEBRIS
  vec3 axis = uDebrisFrame[1];
  vec4 ring = vec4(mix(vec3(0.54, 0.40, 0.30), vec3(0.86, 0.89, 0.93), uIce), debrisOpacity(vPlane));
  float pixel = fwidth(r);
  if (ring.a <= 0.0) discard;
  #else
  vec3 axis = uSpin[1];
  float x = (r - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
  vec4 ring = texture2D(uRingMap, vec2(x, 0.5));
  float pixel = fwidth(r);
  if (x < 0.0 || x > 1.0) discard;
  ring.rgb = pow(ring.rgb, vec3(2.2));
  #endif
  float opacity = ring.a;

  float angle = atan(vPlane.y, vPlane.x);
  if (uGrain > 0.0) {
    // wakes and clumps too fine for the data, fading in as the camera comes down to the ring plane
    float fine = 1.0 - smoothstep(0.00015, 0.0022, pixel);
    vec3 q = vec3(cos(angle), sin(angle), 0.0) * r;
    float grain = noise(vec3(r * 900.0, 0.0, 3.0)) * 0.5 + noise(vec3(r * 2600.0, 1.0, 7.0)) * 0.35 + noise(q * vec3(420.0, 420.0, 1.0)) * 0.35;
    opacity = clamp(opacity * (1.0 + uGrain * fine * grain), 0.0, 0.997);
  }
  if (uArcs.w > 0.0) {
    float outer = smoothstep(2.5, 2.52, r), clump = 0.0;
    for (int i = 0; i < 3; i++) clump += exp(-square(sin((angle - uArcs[i]) * 0.5) * 2.0 / 0.07));
    opacity *= mix(1.0, 0.35 + 2.6 * clump, outer);
  }

  vec3 view = normalize(uEye - vPoint);
  float up = dot(view, axis), mu = max(abs(up), 0.012);
  float tau = -log(1.0 - min(opacity, 0.9975));
  vec3 light = vec3(0.0);
  for (int i = 0; i < uStarCount; i++) {
    vec3 sun = uDirection[i];
    float sunUp = dot(sun, axis), mu0 = max(abs(sunUp), 0.02);
    // the sunlit face looks as photographed, brighter when the Sun stands higher over it; the dark face only
    // shows light that made it through, so thin rings glow there and the dense B ring turns black
    float scattered;
    if (up * sunUp > 0.0) scattered = mix(1.0 - exp(-tau * (1.0 / mu + 1.0 / mu0)), 1.0, uMeasured) * mix(0.05, 1.0, smoothstep(0.0, 0.13, abs(sunUp))) * clamp(2.2 * mu0 / (mu + mu0), 0.55, 1.15);
    else if (abs(mu - mu0) < 0.004) scattered = 0.8 * tau / mu * exp(-tau / mu);
    else scattered = 0.8 * mu0 / (mu - mu0) * (exp(-tau / mu) - exp(-tau / mu0));

    float cosine = dot(sun, view), phase = acos(clamp(cosine, -1.0, 1.0));
    float lumps = 0.42 * (sin(phase) + (PI - phase) * cosine) * (1.0 + 0.35 * exp(-phase * 9.0));
    float dust = 0.9 * pow(max(1.36 + 1.2 * cosine, 0.05), -1.5);   // fine grains glow when backlit
    float scatter = mix(dust, lumps + 0.10 * dust, uIce);
    #ifdef DEBRIS
    // Fine dust above the orbital plane still catches light at grazing incidence.
    scattered += 0.12 * opacity;
    #endif
    light += sunlight(vPoint, i) * planetShadow(vPoint, sun) * scattered * scatter;
  }
  vec3 color = ring.rgb * (uBright * light + 0.0015 * opacity);
  #ifdef DEBRIS
  color *= 0.56 + 0.85 * opacity;
  #endif
  // pure dust, Jupiter's, is drawn far denser than life to be seen at all: it may glow, but not hide anything
  gl_FragColor = vec4(color, uIce > 0.0 ? 1.0 - exp(-tau / mu) : 0.0);
}
