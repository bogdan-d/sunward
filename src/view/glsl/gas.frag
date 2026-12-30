// Cloud-covered worlds: the giants, Venus and Titan.
uniform sampler2D uMap;
uniform vec2 uMapSize;
uniform vec3 uEye;
uniform mat3 uSpin;
uniform vec3 uAxes;
uniform float uTime;   // real seconds, so the clouds churn at a visible pace whatever the calendar does
uniform float uFlow;   // how lively the clouds are
uniform vec4 uStorm;   // a rotating storm: centre (uv) and size (uv)
uniform vec3 uTint;
uniform float uStormy; // lightning and aurora on the night side
varying vec2 vUv;
#ifdef VEILED
varying vec4 vAir; // colour of the air in front, and how much it blocks
#endif
varying vec3 vLocal, vPoint, vNormal;

#ifdef RINGS
uniform sampler2D uRingMap;
uniform vec2 uRingSpan;
#endif

vec2 driftAt(vec3 p) {
  vec3 q = p * vec3(5.0, 15.0, 5.0);
  float t = uTime * 0.015;
  vec2 eddy = vec2(noise(q + vec3(0.0, 0.0, t)), noise(q + vec3(31.7, t, 0.0)));
  vec2 curl = vec2(noise(q * 3.1 + vec3(5.0, 0.0, -t)), noise(q * 3.1 + vec3(0.0, 9.0, t)));
  float jet = sin(p.y * 27.0) * exp(-p.y * p.y * 2.0);
  return vec2(jet * 0.010 + eddy.x * 0.0045 + curl.x * 0.0022, eddy.y * 0.0018 + curl.y * 0.0012) * uFlow;
}

vec2 whirl(vec2 uv, float turn) {
  vec2 d = (uv - uStorm.xy) / uStorm.zw;
  float a = turn * exp(-dot(d, d) * 1.6);
  return (vec2(cos(a) * d.x - sin(a) * d.y, sin(a) * d.x + cos(a) * d.y) - d) * uStorm.zw;
}

// Two copies of the map drift with the wind and take turns, so the motion never winds itself up.
vec3 clouds() {
  vec2 drift = driftAt(vLocal);
  float a = fract(uTime / 40.0), b = fract(a + 0.5);
  vec2 ua = vUv + drift * (a - 0.5), ub = vUv + drift * (b - 0.5);
  if (uStorm.z > 0.0) {
    ua += whirl(vUv, (a - 0.5) * 2.2);
    ub += whirl(vUv, (b - 0.5) * 2.2);
  }
  return mix(texture2D(uMap, ua).rgb, texture2D(uMap, ub).rgb, abs(a * 2.0 - 1.0));
}

#ifdef JUPITER
uniform float uSurvey;

// Follow smaller and smaller cloud cells as the orbital map runs out of
// resolution. Keep the eddies fixed to the rotating wind field, and stop
// adding detail when a pixel spans a cell.
float turbulence(vec3 p, float pixel) {
  vec3 q = p * vec3(264.,472.,264.) + vec3(uTime*.023,0.,0.);
  float billow = 0., cells = pixel*360.;
  #ifdef LEAN
    const int LAYERS = 3;
  #else
    const int LAYERS = 4;
  #endif
  for (int j=0; j<LAYERS; j++) {
    float weight = 1.-smoothstep(.16,.59,cells);
    if (weight<=0.) break;
    float curl = noise(q*.63 + uTime*.012);
    float sheet = noise(q*1.72+vec3(curl,.72*curl,.06*uTime));
    billow += weight*(.75-float(j)*.095)*(.18-abs(sheet)+.59*curl);
    q = q*7.7 + vec3(1.7,-3.9,1.3)*sheet;
    cells *= 7.7;
  }
  return billow;
}

// Unwind an ellipse into a turbulent ribbon. Differential rotation is
// bounded so the outer jets never shear the eye into a pinwheel.
vec3 cyclone(vec2 d, vec3 base, float fine) {
  float radius = length(d);
  float phase = uTime * .061;
  float angle = 3.2*exp(-radius*radius*.96)-phase;
  vec2 q = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*d;
  vec3 p = vec3(q*4.,phase*.36);
  vec2 bend = vec2(noise(p),noise(p+7.6));
  float billow = noise(vec3(q*12.+bend,phase*.83));
  float contour = radius + .044*bend.x + .028*billow;
  float jet = 1.-smoothstep(.1,.36,abs(contour-.98));
  float r = contour + (.055+.11*jet)*bend.y;
  vec3 band = vec3(q*5.+bend*1.1,r*27.+.23*phase);
  float curl = noise(band);
  float filament = noise(2.7*band+vec3(2.*curl));
  float vein = .6*curl + .35*filament + .24*billow;
  #ifndef LEAN
    vein += fine*(.21*noise(6.7*band+filament)+.13*noise(14.*band));
  #endif
  vec3 brick = mix(vec3(.24,.042,.016),vec3(.91,.34,.12),smoothstep(.21,.98,r+vein*.42));
  vec3 foam = vec3(.83,.71,.55);
  vec3 pale = mix(foam,vec3(.36,.17,.073),smoothstep(.14,.79,r+vein*.67));
  vec3 red = mix(brick,pale,.61*smoothstep(-.05,.44,vein));
  red = mix(red,foam,smoothstep(.86,1.10,contour+.16*vein));
  red *= .86 + .61*vein + .13*bend.y;
  float storm = 1.-smoothstep(.96,1.31,contour);
  return mix(base*(1.+.32*vein),mix(base,red,.73),storm);
}
#endif

void surface() {
  vec3 up = normalize(vNormal);
  vec3 view = normalize(uEye - vPoint);
  vec3 color = clouds() * uTint;

  float stretch = max(length(dFdx(vUv) * uMapSize), length(dFdy(vUv) * uMapSize));
  float close = (1.0 - smoothstep(0.15, 0.8, stretch)) * min(uFlow, 1.0);
  if (close > 0.01) {
    vec3 q = vLocal * vec3(90.0, 260.0, 90.0);
    q += 1.6 * vec3(noise(q * 0.31 + uTime * 0.02), noise(q * 0.27 + 7.0), noise(q * 0.29 - 3.0));
    color *= 1.0 + 0.16 * close * fbm(q, 4);
  }

  float mu = max(dot(up, view), 0.0);
  float disc = mix(1.0, pow(mu + 0.02, 0.42), 0.72);
  vec3 total = vec3(0.0010);
  float night = uStormy;
  for (int i = 0; i < uStarCount; i++) {
    vec3 dir = uDirection[i];
    float geo = dot(up, dir);
    vec3 light = sunlight(vPoint, i) * pow(max(geo, 0.0), 0.88) * disc * 1.4;

#ifdef RINGS
    vec3 axis = uSpin[1];
    float tilt = dot(dir, axis);
    float t = -dot(vPoint, axis) / tilt;
    float x = (length(vPoint + dir * max(t, 0.0)) - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
    float tau = -log(max(1.0 - texture2D(uRingMap, vec2(x, 0.5)).a, 0.004));
    // near equinox the shadow shrinks to a line thinner than a pixel, which would only flicker
    if (t > 0.0 && x > 0.0 && x < 1.0) light *= mix(1.0, exp(-tau / max(abs(tilt), 0.03)), smoothstep(0.003, 0.02, abs(tilt)));
    // the lit face of the rings brightens the night side of the hemisphere it looks at
    light += uIntensity[i] * vec3(1.0, 0.92, 0.78) * 0.012 * smoothstep(-0.1, 0.5, dot(up, axis) * sign(tilt)) * smoothstep(0.0, 0.3, abs(tilt));
#endif
    total += light;
    night *= 1.0 - smoothstep(-0.16, 0.04, geo) * clamp(dot(uIntensity[i], vec3(0.3333)), 0.0, 1.0);
  }
  #ifdef JUPITER
    float pixel = max(length(dFdx(vLocal)),length(dFdy(vLocal)));
    if (uSurvey > 0.) {
      vec2 d = (vUv-uStorm.xy)/uStorm.zw;
      if (dot(d,d)<3.24)
        color = mix(color,cyclone(d,color,close),uSurvey*(1.-smoothstep(1.43,1.8,length(d))));
      float zoom = 1.-smoothstep(.017,.065,distance(uEye,vPoint));
      if (zoom>.001) {
        float grain = turbulence(vLocal,pixel);
        color *= 1.+uSurvey*zoom*clamp(grain*1.03,-.74,.81);
      }
      // False-colour fill in the ship's near-field survey. Keep the
      // actual terminator and eclipses in ordinary planet views.
      total += uSurvey * disc * vec3(.43,.39,.39) * (1.-smoothstep(.0,.68,total.g));
    }
  #endif
  color *= total;

  if (night > 0.0) {
    vec3 cell = vLocal * vec3(26.0, 40.0, 26.0);
    float beat = floor(uTime * 5.0);
    float strike = step(0.9988, random1(floor(cell) + beat * 17.0));
    vec3 c = fract(cell) - 0.5;
    color += night * strike * exp(-dot(c, c) * 16.0) * vec3(0.65, 0.75, 1.0) * 0.55;
    float colat = acos(abs(vLocal.y)) * 57.3;
    float ring = exp(-square((colat - 15.0 - 2.0 * noise(vLocal * 5.0)) / 1.3));
    color += night * ring * (0.55 + 0.45 * noise(vLocal * 22.0 + uTime * 0.12)) * vec3(0.26, 0.20, 0.75) * 0.22;
  }
  gl_FragColor = vec4(color, 1.0);
#ifdef VEILED
  gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - vAir.a) + vAir.rgb;
#endif
  // last, because after leaving early a shader may no longer look at neighbouring pixels, which textures need
  if (inWedge(vPoint)) {
    vec4 seen = inside(uEye, vPoint, uTime);
    if (seen.a < 0.5) discard;
    gl_FragColor = seen;
  }
}
