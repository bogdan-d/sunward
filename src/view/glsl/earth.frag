uniform sampler2D uMap;     // land and sea, cloudless
uniform sampler2D uClouds;
uniform vec3 uLamp;       // colour of what shines at night
uniform sampler2D uRelief;  // slopes in red and green, open water in blue
uniform vec2 uMapSize;
uniform vec3 uEye;
uniform mat3 uSpin;
uniform float uTime;
uniform float uCloudTurn;   // clouds drift over the ground
uniform float uCloudCover;  // 0 lifts the clouds away
uniform float uIceCover, uDry, uSteam, uMoisture;
varying vec2 vUv;
#ifdef VEILED
varying vec4 vAir; // colour of the air in front, and how much it blocks
#endif
varying vec3 vLocal, vPoint, vNormal;

const float CLOUD_TOP = 0.0021; // about twice the real height

void surface() {
  vec3 up = normalize(vNormal);
  vec3 east = normalize(cross(uSpin[1], up));
  vec3 north = cross(up, east);
  vec3 view = normalize(uEye - vPoint);
  vec2 perRadius = vec2(0.5 / PI / max(sqrt(1.0 - vLocal.y * vLocal.y), 0.05), 1.0 / PI);
  #define ALONG(v) (vec2(dot(v, east), dot(v, north)) * perRadius)

  float mu = max(dot(up, view), 0.0);
  // clouds, seen slightly displaced because they float above the map
  vec2 cloudUv = vUv + vec2(uCloudTurn, 0.0) + ALONG(view) * CLOUD_TOP / max(mu, 0.15);
  float stretch = max(length(dFdx(vUv) * uMapSize), length(dFdy(vUv) * uMapSize));
  float close = (1.0 - smoothstep(0.2, 0.9, stretch));
  // so close that the squares of the map would show, look a little beside the point
  vec2 squares = vec2(textureSize(uClouds, 0));
  float torn = 1.0 - smoothstep(0.1, 0.35, max(length(dFdx(vUv) * squares), length(dFdy(vUv) * squares)));
  if (torn > 0.0) cloudUv += torn * vec2(noise(vLocal * 1300.0), noise(vLocal * 1300.0 + 31.0)) * 0.9 / squares;
  float cloud = textureGrad(uClouds, cloudUv, dFdx(vUv), dFdy(vUv)).r;
  if (close > 0.01) cloud = clamp(cloud + close * 0.55 * wisps(vLocal * 950.0, stretch * 0.73) * smoothstep(0.02, 0.35, cloud), 0.0, 1.0);
  float cover = uCloudCover * uMoisture;
  cloud *= cover;

  // ground
  vec3 relief = texture2D(uRelief, vUv).rgb;
  float water = smoothstep(0.35, 0.65, relief.b);
  vec2 slope = (relief.rg * 2.0 - 1.0) * (1.0 - water);
  vec3 n = normalize(east * slope.x + north * slope.y + up * sqrt(max(0.1, 1.0 - dot(slope, slope))));
  vec3 albedo = texture2D(uMap, vUv).rgb;
  albedo = mix(albedo * 1.25, albedo * 1.4 + vec3(0.004, 0.018, 0.045), water);

  float ice = 0.0;
  if (uIceCover > 0.0) {
    float grain = fbm(vLocal * 18.0, 4);
    float latitude = abs(vLocal.y) + 0.15 * noise(vLocal * 7.0) + 0.16 * grain;
    float edge = 1.08 - 1.32 * uIceCover;
    ice = smoothstep(edge - 0.05, edge + 0.04, latitude) * smoothstep(0.0, 0.08, uIceCover);
    vec3 snow = mix(vec3(0.74, 0.83, 0.88), vec3(0.26, 0.55, 0.74), water);
    float ridge = noise(vLocal * 135.0);
    float lead = abs(noise(vLocal * 30.0) + 0.17 * ridge);
    snow *= 0.93 + 0.56 * grain + 0.14 * ridge;
    snow *= 1.0 - 0.22 * water * (1.0 - smoothstep(0.0, 0.045, lead));
    albedo = mix(albedo, snow + albedo * 0.12, ice);
    water *= 1.0 - ice;
  } else if (uIceCover < 0.0) {
    // Reveal darker terrain where permanent ice is baked into the polar map.
    float cap = smoothstep(0.75, 0.92, abs(vLocal.y)) * smoothstep(0.1, 0.55, albedo.b);
    albedo = mix(albedo, mix(vec3(0.19, 0.15, 0.11), vec3(0.01, 0.04, 0.08), water), -uIceCover * cap);
  }
  if (uDry > 0.0) {
    float grain = fbm(vLocal * 12.0, 4);
    float level = uDry + 0.24 * grain - 0.22 * abs(vLocal.y);
    float bare = smoothstep(0.05, 0.63, level) * smoothstep(0.0, 0.14, uDry);
    vec3 salt = mix(vec3(0.13, 0.055, 0.028), vec3(0.52, 0.32, 0.16), smoothstep(-0.3, 0.32, grain));
    vec3 land = vec3(0.12, 0.051, 0.018) + albedo.r * vec3(0.73, 0.34, 0.16);
    albedo = mix(albedo, mix(land, salt, water), mix(uDry, bare, water));
    water *= 1.0 - bare;
  }

  vec3 color = vec3(0.0), white = vec3(0.0);
  float dusk = 1.0;
  for (int i = 0; i < uStarCount; i++) {
    vec3 dir = uDirection[i];
    float geo = dot(up, dir);
    vec3 sun = sunlight(vPoint, i) * 1.35;
    vec3 ground = sun * sunThroughAir(0.0, geo) * 1.1;
    vec3 aloft = sun * sunThroughAir(CLOUD_TOP, geo + 0.02) * 1.1;

    vec2 sunward = ALONG(dir);
    float overhead = max(geo, 0.12);
    float blocked = texture2D(uClouds, vUv + vec2(uCloudTurn, 0.0) + sunward * CLOUD_TOP / overhead).r * cover;
    float thicker = texture2D(uClouds, cloudUv + sunward * 0.0016 / overhead).r * cover;

    vec3 lit = albedo * ground * max(dot(n, dir), 0.0) * smoothstep(-0.02, 0.06, geo);

    // sunlight glinting off the sea, broken up by wind
    vec3 h = normalize(dir + view);
    float nh = max(dot(up, h), 0.0);
    if (water > 0.0 && geo > -0.05 && nh > 0.75) {
      float gust = fbm(vLocal * 38.0 + uTime * 0.004, 4);
      float a = mix(0.17, 0.27, 0.5 + 0.8 * gust), d = nh * nh * (a * a - 1.0) + 1.0;
      float shine = a * a / (PI * d * d) * (0.02 + 0.98 * pow(1.0 - max(dot(h, view), 0.0), 5.0));
      lit += water * ground * shine * max(geo, 0.0) * 1.6 / (4.0 * max(geo, 0.08) * max(mu, 0.08)) * max(geo, 0.0);
    }
    color += lit * (1.0 - 0.72 * blocked);

    // cloud tops, shaded by the thicker cloud between them and the Sun
    float relit = clamp(1.0 - (thicker - cloud) * 1.15, 0.25, 1.25);
    white += aloft * smoothstep(-0.06, 0.5, geo + 0.02) * relit * 0.92;
    dusk *= 1.0 - smoothstep(-0.14, 0.02, geo) * clamp(max(sun.r, max(sun.g, sun.b)), 0.0, 1.0);
  }

  // towns and cities
  float lamps = texture2D(uNight, vUv).r;
  float habitable = (1.0 - ice) * (1.0 - smoothstep(0.04, 0.48, uDry)) * smoothstep(0.1, 0.7, uAirScale) * (1.0 - uSteam);
  color += habitable * dusk * pow(lamps, 1.6) * uLamp * (1.0 - 0.85 * cloud);
  if (uCity > 0.0) {
    // They spread from where people live now, and only then out to sea.
    float wide = log2(float(textureSize(uNight, 0).x) / 128.0), px = length(fwidth(vLocal));
    float peopled = pow(textureLod(uNight, vUv, wide).r, 0.45) * 0.75 + pow(textureLod(uNight, vUv, wide - 2.5).r, 0.5) * 0.45;
    float reach = peopled + 0.22 - 0.35 * smoothstep(0.80, 0.97, abs(vLocal.y));
    vec3 towns = cities(vUv, vLocal, mix(reach, 0.35 * peopled + 0.06, water), px) * (1.0 - 0.5 * water);
    // Where the lifts come down
    float step_ = PI / 6.0, away = length(vec2(vLocal.y, mod(atan(-vLocal.z, vLocal.x) + 0.5 * step_, step_) - 0.5 * step_));
    towns += vec3(1.1, 1.15, 1.3) * smoothstep(0.3, 0.5, uCity) * (exp(-away * 95.0) + 0.35 * exp(-away * 28.0));
    color += habitable * dusk * towns * (1.0 - 0.8 * cloud);
  }
  // Lift the dark-adapted view just enough to follow the ice after the last star disappears.
  if (uStarCount == 0) color += albedo * vec3(0.083, 0.125, 0.19) * (0.46 + 0.54 * mu);
  color = mix(color, white * vec3(1.0, 0.88, 0.74), uSteam * (0.16 + 0.36 * (1.0 - mu)) * uCloudCover);

  white += vec3(0.010, 0.013, 0.020) * 0.35;               // moonlight
  color = mix(color + vec3(0.0004, 0.0006, 0.0012), white, cloud * 0.94);

  // thunderstorms at night
  if (dusk > 0.0 && cloud > 0.35) {
    vec3 cell = vLocal * 70.0;
    float strike = step(0.9990, random1(floor(cell) + floor(uTime * 6.0) * 13.0)) * (1.0 - smoothstep(0.2, 0.75, abs(vLocal.y)));
    vec3 c = fract(cell) - 0.5;
    color += dusk * strike * exp(-dot(c, c) * 14.0) * cloud * vec3(0.7, 0.8, 1.0) * 0.8;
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
