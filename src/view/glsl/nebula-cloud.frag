varying vec3 vExit, vRay, vTint;
varying vec4 vCloud;
uniform float uPhase;

void main() {
  // One sample along the chord. Only count the part in front of the eye when inside a cloud.
  float range = max(length(vRay), 1e-6);
  vec3 ray = vRay / range;
  float halfPath = min(0.5 * range, max(dot(vExit, ray), 0.0));
  vec3 foot = vExit - ray * halfPath;
  float column = 1.0 - dot(foot, foot);
  if (column < 0.035) discard;
  vec3 at = vCloud.xyz + vCloud.w * foot;
  vec3 p = at * vec3(0.71, 0.94, 0.77);
  #ifdef DUST
    // Keep fine structure even on the smallest clumps at the end of each pillar.
    p += foot * 1.32;
  #endif
  float angle = 6.2831853 * uPhase;
  p.xy += 0.036 * vec2(cos(angle), sin(angle));
  float billow = noise(p);
  vec3 q = 2.45 * p + 1.45 * billow;
  #ifdef LEAN
    vec3 rough = noises(q);
    float folds = rough.x + 0.51 * rough.z;
  #else
    float folds = noise(q) + 0.51 * noise(2.17 * q + 2.6);
  #endif
  float detail = noise(5.4 * q + 1.6 * folds);
  #ifndef LEAN
    detail += 0.54 * noise(13.7 * q + folds) + 0.25 * noise(33.0 * q);
  #endif
  float mist = billow + 0.49 * folds + 0.16 * detail;
  float edge = smoothstep(0.035, 0.32, column) * smoothstep(0.0, 0.34, halfPath);
  float bank = column + 0.59 * mist;
  #ifdef DUST
    // A cold opaque spine, scalloped and caught by light along its star-facing edge.
    float lit = clamp(dot(foot, normalize(vec3(-1.9, 1.9, -7.2) - vCloud.xyz)), 0.0, 1.0);
    bank += .56 * mist + .19 * folds + .09 * detail;
    float face = exp(-8.0 * abs(bank - 0.43)) * (0.06 + 1.5 * lit) * (.8 + .6*folds);
    float ink = smoothstep(0.16, 0.81, bank);
    vec3 coal = vec3(0.003, 0.0015, 0.006) + vTint * (0.074 + 0.18 * lit) * (1.0 - ink);
    gl_FragColor = vec4(coal + face * vTint, edge * smoothstep(0.15, 0.85, bank) * 0.91);
  #else
    float thread = exp(-13.0 * abs(folds + 0.44 * billow + 0.27 * detail));
    float density = max(0.0, bank - 0.16);
    float glow = edge * density * (0.16 + 0.62 * density + 0.32 * thread);
    vec3 tint = mix(vTint, vTint.gbr, 0.23 * smoothstep(-0.2, 0.45, folds));
    gl_FragColor = vec4(tint * glow, 1.0);
  #endif
}
