attribute float seed, kind; // population: 0 bar and bulge, 1 old disk, 2 dust, 3 arms, 4 young
attribute vec3 arrival; // when each kind of ship reaches this patch of stars, as a share of the whole time
uniform vec3 uShip;     // which kind it is
uniform float uHeight, uGain, uLimit, uMyr, uDone, uInfrared;
varying vec3 vLight;
varying float vCloud;

const float TURN = 6.2831853;

vec3 randoms(float s) {
  vec3 p = fract(s * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

void main() {
  // `position` holds radius, starting angle and height
  float r = position.x, young = step(3.5, kind);
  vec3 scatter = randoms(seed * 1787.0 + float(gl_InstanceID) * 47.0);
  float angle = position.y + SPEED / max(r, RISE) * uMyr;
  vec3 at = vec3(r * cos(angle), position.z, -r * sin(angle));
  if (gl_InstanceID > 1) at += (scatter - 0.5) * vec3(mix(0.46, 0.20, young), 0.12, mix(0.46, 0.20, young));

  // The arms are a pattern that stars pass through. They set out from the ends of the bar and trail behind the turn.
  float phase = angle - PATTERN * uMyr + 4.3 * log(max(r, 3.9) / 3.9), lane = kind > 1.5 && kind < 2.5 ? 0.22 : 0.0;
  float two = 0.5 + 0.5 * cos(2.0 * (phase + lane)), four = 0.5 + 0.5 * cos(4.0 * (phase + lane) + 0.6);
  float arm = pow(two, 3.0) + 0.55 * pow(four, 4.0) * smoothstep(4.5, 7.0, r), inner = 1.0 - smoothstep(3.4, 4.6, r);
  float bar = pow(0.5 + 0.5 * cos(2.0 * (angle - PATTERN * uMyr)), 1.0 + 1.6 * r) * inner;
  arm = mix(arm, 1.4 * bar, inner);

  vec4 view = modelViewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * view;
  float scale = length(modelMatrix[0].xyz), depth = -view.z / scale;
  float pixels = 0.5 * uHeight * projectionMatrix[1][1] / max(0.01, depth), clear = smoothstep(0.02, 0.24, depth);

#ifdef DUST
  gl_PointSize = clamp((0.45 + 0.5 * seed) * pixels, 1.0, uLimit);
  vCloud = clear * (0.10 + 0.34 * seed) * smoothstep(0.1, 0.9, arm) * (1.0 - uInfrared);
  vLight = vec3(0.013, 0.0045, 0.0025);
#else
  // Settlers take the stars of a patch one after another.
  float since = uDone - dot(arrival, uShip) - 0.022 * scatter.y, done = uDone > 0.0 ? smoothstep(0.0, 0.010, since) : 0.0;
  float now = uDone > 0.0 ? smoothstep(-0.004, 0.004, since) * exp(-max(since, 0.0) * 55.0) : 0.0;
  float shine = kind < 0.5 ? mix(1.0, 0.45 + 1.5 * bar, smoothstep(0.3, 1.5, r)) : kind < 1.5 ? 0.42 + 0.45 * arm : 0.10 + 1.55 * arm;
  vec3 old = mix(vec3(1.0, 0.44, 0.16), vec3(1.0, 0.80, 0.54), seed), blue = mix(vec3(0.28, 0.56, 1.12), vec3(0.50, 0.66, 1.05), scatter.x);
  vec3 tint = mix(old, blue, (kind < 0.5 ? 0.0 : kind < 1.5 ? 0.30 : 0.92) * smoothstep(0.6, 4.5, r));
  float power = uGain * clear * shine;
  // What is left is a dull glow that hardly shows. A heat camera sees it the other way round.
  float seen = mix(mix(1.0, 0.030, done), mix(0.30, 1.9, done), uInfrared);
  tint = mix(tint, vec3(0.75, 0.16, 0.05), done * (1.0 - uInfrared));
  vCloud = gl_InstanceID == 0 ? 1.0 : 0.0;
  if (gl_InstanceID == 0) {
    gl_PointSize = clamp(pixels * (0.62 + 0.62 * seed), 1.0, uLimit);
    vec3 hydrogen = vec3(1.0, 0.075, 0.22) * (0.010 + 0.045 * seed * seed * seed) * young * arm;
    vLight = (tint * (0.0055 + 0.009 * seed) + hydrogen * (1.0 - done)) * power * seen + vec3(1.0, 0.60, 0.20) * now * 0.020 * uGain * clear;
  } else {
    float bright = fract(dot(scatter, vec3(1.32, 7.61, 4.93))), giant = pow(bright, 12.0), knot = gl_InstanceID == 1 ? young * arm : 0.0;
    float zoom = clamp(sqrt(pixels / 21.0), 0.8, 2.1);
    gl_PointSize = zoom * (2.5 + 1.2 * bright + 2.7 * giant + 2.0 * min(1.0, knot) + 1.6 * now);
    vec3 star = mix(tint, vec3(1.0, 0.92, 0.83), 0.40 * scatter.x * (1.0 - done)), cluster = vec3(0.25, 0.60, 1.45) * knot;
    float covering = min(1.0, pixels / (21.0 * zoom));
    // Mirrors catch the light for a moment as they close around a star.
    vLight = ((star * (0.034 + 0.076 * bright + 0.54 * giant) + cluster * (1.0 - done)) * power * seen
      + vec3(1.5, 0.95, 0.40) * now * (0.10 + 0.30 * bright) * uGain * clear) * covering * covering;
  }
#endif
}
