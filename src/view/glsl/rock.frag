// Airless and thin-aired worlds.
uniform sampler2D uMap;
uniform sampler2D uRelief;
uniform float uReliefDepth;  // height range of the relief map in radii, exaggerated like its normals
uniform vec2 uMapSize;
uniform vec3 uEye;           // camera, in body radii from the centre, scene axes
uniform mat3 uSpin;
uniform vec3 uTint;
uniform float uTime;
uniform float uIceCover;     // change to the polar caps on Mars
uniform float uRough;        // strength of invented detail once the map runs out of pixels
uniform vec3 uShineDir;      // light reflected by the parent planet
uniform vec3 uShine;
#ifdef MINED
uniform float uMined;        // share of the world that has been taken away
#endif
varying vec2 vUv;
#ifdef VEILED
varying vec4 vAir; // colour of the air in front, and how much it blocks
#endif
varying vec3 vLocal, vPoint, vNormal;

// Lunar soil scatters light back towards the Sun, which makes a full disc look flat rather than round.
float regolith(float mu0, float mu, float phase) {
  float ls = 2.0 * mu0 / max(mu0 + mu, 1e-3);
  return max(0.0, mix(mu0, ls, 0.55)) * (1.0 + 0.25 * exp(-phase * 14.0));
}

#ifdef RELIEF
#ifdef LEAN
#define STEPS 9
#else
#define STEPS 18
#endif
// March over the height map towards the Sun: crater rims throw real shadows near the terminator.
float castShadow(vec3 up, vec3 east, vec3 north, vec3 sun) {
  float elevation = dot(up, sun);
  // From far away one pixel covers many texels, so read equally coarse heights and start one such texel away:
  // any closer, the march would only compare a height with itself. The map may still be the small preview.
  vec2 size = vec2(textureSize(uRelief, 0));
  float lod = 1.0 + max(0.0, log2(max(length(dFdx(vUv) * size), length(dFdy(vUv) * size))));
  float texel = 2.0 * PI / size.x * exp2(lod);
  // too coarse to tell from far away, and near the poles, where longitudes crowd together; no need under a high Sun
  float sure = (1.0 - smoothstep(0.015, 0.05, texel)) * (1.0 - smoothstep(0.94, 0.985, abs(vLocal.y)))
    * (1.0 - smoothstep(0.32, 0.42, elevation)) * step(-0.12, elevation);
  float shade = -4.0;                    // positive in shadow, negative in the light
  if (sure > 0.0) {
    vec2 toward = vec2(dot(sun, east), dot(sun, north));
    float flatness = max(length(toward), 1e-3);
    toward /= flatness;
    float rise = elevation / flatness;
    vec2 perRadian = toward * vec2(0.5 / PI / max(sqrt(1.0 - vLocal.y * vLocal.y), 0.05), 1.0 / PI);
    float start = textureLod(uRelief, vUv, lod).b * uReliefDepth;
    for (int i = 1; i <= STEPS; i++) {
      float s = float(i) / float(STEPS), d = texel + 0.16 * s * s;
      float ground = textureLod(uRelief, vUv + perRadian * d, lod + s * 2.16).b * uReliefDepth;
      float ray = start + rise * d + 0.5 * d * d;
      shade = max(shade, (ground - ray) / (d * 0.035 + 0.0004));
    }
    shade = min(shade, 4.0);
  }
  float soft = max(0.5, fwidth(shade) * 0.7); // at least a pixel wide, or edges come out as steps
  return 1.0 - smoothstep(0.5 - soft, 0.5 + soft, shade) * sure;
}
#endif

void surface() {
  vec3 up = normalize(vNormal);
  vec3 east = normalize(cross(uSpin[1], up));
  vec3 north = cross(up, east);
  vec3 view = normalize(uEye - vPoint);
  vec3 albedo = texture2D(uMap, vUv).rgb * uTint;
  if (uIceCover > 0.0) {
    float frost = fbm(vLocal * 14.0, 3);
    float edge = 1.03 - 1.22 * uIceCover;
    float ice = smoothstep(edge - 0.04, edge + 0.04, abs(vLocal.y) + 0.19 * frost);
    albedo = mix(albedo, vec3(0.6, 0.68, 0.78) * (1.0 + 0.45 * frost) + 0.16 * albedo, ice);
  } else if (uIceCover < 0.0) {
    float cap = smoothstep(0.91, 0.98, abs(vLocal.y)) * smoothstep(0.05, 0.27, albedo.b);
    albedo = mix(albedo, vec3(0.31, 0.11, 0.043) * (1.0 + 0.3 * noise(vLocal * 36.0)), -uIceCover * cap);
  }
  float stretch = max(length(dFdx(vUv) * uMapSize), length(dFdy(vUv) * uMapSize));
  vec3 n = up;
#ifdef RELIEF
  vec2 slope = texture2D(uRelief, vUv).rg * 2.0 - 1.0;
  n = normalize(east * slope.x + north * slope.y + up * sqrt(max(0.05, 1.0 - dot(slope, slope))));
#endif

  // past the map's resolution, carry on with invented grain and small craters
  float close = uRough * (1.0 - smoothstep(0.12, 0.75, stretch));
  if (close > 0.01) {
    float scale = uMapSize.x * 0.16;
    vec4 hill = hills(vLocal * scale, 0.35, stretch);
    n = normalize(n - (uSpin * hill.yzw) * 0.9 * close);
    albedo *= 1.0 + hill.x * 0.5 * close;
  }

#ifdef MINED
  // Mercury is dug away from pits that widen, deepen and in the end meet.
  float heatBelow = 0.0;
  if (uMined > 0.0) {
    float px = length(fwidth(vLocal)), wide = 0.5 + 0.55 * noise(vLocal * 3.1) + 0.28 * noise(vLocal * 8.3 + 4.0);
    float depth = wide - (1.0 - 1.15 * sqrt(uMined)), pit = smoothstep(0.0, 0.03 + px * 3.0, depth);
    float bench = abs(fract(depth * 34.0) - 0.5) * 2.0, crisp = 1.0 - smoothstep(0.3, 1.0, px * 34.0 * 3.0);
    vec3 ore = mix(vec3(0.16, 0.13, 0.12), vec3(0.34, 0.25, 0.19), 0.5 + 0.5 * noise(vLocal * 21.0));
    albedo = mix(albedo, ore * (1.0 - 0.45 * crisp * smoothstep(0.55, 0.9, bench)), pit);
    // Smelters along the benches, and towards the end the hot iron of the core
    float broad = noise(vLocal * 5.0 + 2.0), seams = (1.0 - smoothstep(0.0, 0.05 + 60.0 * px, abs(noise(vLocal * 44.0) + 0.5 * noise(vLocal * 113.0)))) * smoothstep(-0.25, 0.45, broad);
    heatBelow = pit * (0.10 * smoothstep(0.7, 1.0, bench) * crisp + 0.45 * seams * smoothstep(0.0, 0.5, depth) + pow(uMined, 4.0) * (0.10 + 0.22 * max(broad + 0.3, 0.0)));
  }
#endif
  vec3 light = uShine * max(dot(n, uShineDir), 0.0) + 0.0022;
  float mu = max(dot(n, view), 0.0);
  if (uStarCount == 0) light += max(uIceCover, 0.0) * vec3(0.083, 0.125, 0.19) * (0.46 + 0.54 * mu);
#ifdef CITY
  float night = 1.0;
#endif
  for (int i = 0; i < uStarCount; i++) {
    vec3 sun = uDirection[i];
    float phase = acos(clamp(dot(sun, view), -1.0, 1.0));
    float day = smoothstep(-0.03, 0.04, dot(up, sun));
    vec3 direct = sunlight(vPoint, i) * regolith(max(dot(n, sun), 0.0), mu, phase) * day * 1.35;
#ifdef RELIEF
    direct *= mix(1.0, castShadow(up, east, north, sun), smoothstep(0.06, 0.30, dot(up, view)));
#endif
#ifdef AIR
    if (uAirScale > 0.0) direct *= mix(vec3(1.0), sunThroughAir(0.0, max(dot(up, sun), -0.02)) * 1.12, 0.85);
#endif
    light += direct;
#ifdef CITY
    night *= 1.0 - smoothstep(-0.10, 0.05, dot(up, sun)) * clamp(uIntensity[i].r, 0.0, 1.0);
#endif
  }
  gl_FragColor = vec4(albedo * light, 1.0);
#ifdef CITY
  if (uCity > 0.0 && night > 0.0) {
    // First at the south pole, where there is ice, then at the dark plains, which are easy to build on.
    float plains = smoothstep(0.16, 0.05, dot(texture2D(uMap, vUv).rgb, vec3(0.33)));
    float reach = 0.85 * smoothstep(0.80, 0.99, -vLocal.y) + 0.55 * smoothstep(0.88, 0.99, vLocal.y) + 0.34 * plains + 0.16;
    gl_FragColor.rgb += night * cities(vec2(vUv.x * 2.0, vUv.y), vLocal, reach, length(fwidth(vLocal))) * vec3(0.72, 0.80, 0.92) * 0.8;
  }
#endif
#ifdef MINED
  gl_FragColor.rgb += vec3(2.4, 0.62, 0.11) * max(heatBelow, 0.0);
#endif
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
