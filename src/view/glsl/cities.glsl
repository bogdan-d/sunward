// Towns that grow into one another. uCity goes from 0, today, to 1, when they cover a world.
uniform float uCity;
uniform sampler2D uNight; // city lights of today

// Today's towns from space, laid over any place at all. Three regions of the map, shifted and mirrored, leave no bare patch and no
// pattern that repeats.
float towns(vec2 uv) {
  float sum = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = float(i), side = i == 1 ? -1.0 : 1.0;
    // The inhabited belt of the map, up and down again
    float lat = 0.52 + 0.27 * abs(fract((uv.y + 0.19 * k) / 0.54) * 2.0 - 1.0);
    sum += texture2D(uNight, vec2(side * uv.x + 0.13 + 0.37 * k, lat)).r;
  }
  return sum;
}

// `reach` says how early a place is settled, from 0 to 1 and beyond, and px how wide a pixel is. Returns the light by night.
vec3 cities(vec2 uv, vec3 p, float reach, float px) {
  float grown = sqrt(uCity), front = 1.05 - 1.15 * grown, zone = smoothstep(front, front + 0.28, reach + 0.13 * noise(p * 9.0) + 0.07 * noise(p * 31.0));
  if (zone <= 0.0) return vec3(0.0);
  float lamps = towns(uv);
  // Closer than the map can show, streets
  float near = 1.0 - smoothstep(0.0012, 0.006, px);
  if (near > 0.0) {
    float n = abs(noise(p * 260.0)), m = abs(noise(p * 90.0 + 5.0));
    lamps *= mix(1.0, 0.75 + 0.6 * (1.0 - smoothstep(0.02, 0.07 + 260.0 * px, n)) + 0.3 * (1.0 - smoothstep(0.02, 0.06 + 90.0 * px, m)), near);
  }
  vec3 tint = mix(vec3(1.0, 0.68, 0.36), vec3(0.80, 0.93, 1.12), smoothstep(-0.2, 0.5, noise(p * 5.0 + 3.0)) * grown);
  return tint * (pow(lamps, 1.2) * (1.5 + 1.6 * uCity) + 0.03 * zone) * zone;
}
