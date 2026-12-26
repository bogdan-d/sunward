// Arches of glowing gas held up by magnetic fields, drawn as ribbons that turn to face the camera.
attribute vec3 aFoot;   // middle of the arch's base, unit vector
attribute vec3 aAcross; // direction between its two feet
attribute vec4 aForm;   // half span, height, half width, seed
uniform float uTime;
uniform vec3 uEye;
uniform mat3 uSpin;
uniform float uCut;
uniform mat3 uCutFrame;
varying vec2 vAt;       // along 0..1, across -1..1
varying float vSeed, vLife, vEdge;

vec3 arch(float t) {
  float a = t * 3.14159265;
  vec3 lean = cross(aFoot, aAcross) * (aForm.y * 0.55 * sin(aForm.w * 40.0));
  vec3 p = aFoot + aAcross * (aForm.x * cos(a) * (1.0 + 0.35 * sin(a))) + lean * sin(a);
  return normalize(p) * (0.997 + aForm.y * pow(max(sin(a), 0.0), 0.8));
}

void main() {
  float t = position.x;
  vec3 p = uSpin * arch(t), q = uSpin * arch(t + 0.01);
  vec3 side = normalize(cross(q - p, uEye - p));
  float life = fract(uTime * 0.016 * (0.6 + 0.8 * fract(aForm.w * 7.3)) + aForm.w);
  vLife = smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.72, 1.0, life));
  // nothing stands where the Sun has been cut open
  if (uCut > 0.0 && dot(p, uCutFrame[1]) > -0.05 && atan(abs(dot(p, uCutFrame[0])), dot(p, uCutFrame[2])) < uCut * 0.9) vLife = 0.0;
  float width = aForm.z * (0.55 + 0.9 * sin(t * 3.14159265));
  vAt = vec2(t, position.y);
  vSeed = aForm.w;
  // against the bright disc the gas all but disappears; beyond the edge it glows against black
  vec3 ray = normalize(p - uEye);
  vEdge = smoothstep(0.80, 1.0, length(cross(ray, uEye)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p + side * position.y * width, 1.0);
}
