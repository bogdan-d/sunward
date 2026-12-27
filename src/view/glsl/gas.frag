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
